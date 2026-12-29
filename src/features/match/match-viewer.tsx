"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { SceneStatus } from "@/features/arena/scene-ui";
import { useScene } from "@/features/arena/use-scene";
import { MuteButton } from "@/features/gameplay/hud/mute-button";
import { useCharacter } from "@/features/player/character-store";
import { AWAY_KIT, HOME_KIT } from "@/features/player/look";
import { recordMatch, useAccount } from "@/features/progress/account";
import { AccountStrip } from "@/features/progress/account-strip";
import type { Reward } from "@/features/progress/match-reward";
import { getMatchXp, toSetScores, type MatchReport } from "@/features/progress/match-xp";
import { seededRandom } from "@/lib/random";
import { CAMERA_MODES, getPanelInset, type CameraModeId } from "./camera-modes";
import { isEliteLevel } from "./bot-levels";
import type { Kits, Match, MatchStart, MatchView } from "./create-match";
import { buildLineup, type Member } from "./lineup";
import { MatchHud } from "./match-hud";
import { MatchMenu } from "./match-menu";
import { MatchResult } from "./match-result";
import { FORMATS } from "./match-rules";
import { DEFAULT_SETTINGS, TEAM_NAMES, type MatchSettings } from "./match-settings";
import { MatchSetup, type SetupSection } from "./match-setup";
import type { Begin, Room } from "./net/room";
import { OnlineLobby } from "./online-lobby";
import { getOpponent } from "./sides";
import { useRoom } from "./use-room";

const TOOL_BUTTON = "rounded-md px-3 py-1.5 whitespace-nowrap outline-offset-2 hover:bg-white/15 focus-visible:outline-2";
/** Luật bóng chuyền cho 8 giây để phát; đấu qua mạng thì phải áp dụng để không ai bắt người kia chờ mãi. */
const SERVE_SECONDS = 8;
/** Đường dẫn mời có dạng /match?room=MÃ. */
const getInvitedCode = () => new URLSearchParams(window.location.search).get("room")?.toUpperCase() ?? "";
const getSeed = () => Math.floor(Math.random() * 2 ** 31);
/**
 * Trận xong được chừng này mới ghi điểm kinh nghiệm: đấu qua mạng, tỉ số còn có thể được khớp lại với chủ phòng
 * ngay sau điểm cuối và trận chạy tiếp.
 */
const SETTLE_MS = 2500;
/** Phần của bản ghi trận đã biết từ lúc bắt đầu. */
type Ranked = Pick<MatchReport, "id" | "mode" | "level" | "format" | "size">;

type Lineups = readonly [Member[], Member[]];
/** Trận máy đấu máy chạy phía sau màn hình thiết lập, với đúng đội hình đang chọn: người chơi cũng do máy đánh thay. */
const getDemo = (lineups: Lineups, kits: Kits): MatchStart => ({
  format: FORMATS.bestOf5, seed: 7, levels: ["hard", "hard"], netHeight: "men", kits, isDemo: true,
  lineups: [lineups[0].map((member) => ({ ...member, isHuman: false })), lineups[1]],
});
const INITIAL_VIEW: MatchView = { isPaused: false, camera: "broadcast" };

export function MatchViewer() {
  const [settings, setSettings] = useState<MatchSettings>(DEFAULT_SETTINGS);
  const [seed, setSeed] = useState(1);
  const [screen, setScreen] = useState<"setup" | "playing" | "finished">("setup");
  const [{ isPaused, camera }, setView] = useState(INITIAL_VIEW);
  /** Bảng điều khiển mở trong lúc đấu qua mạng, vì trận đó không tạm dừng được. */
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [chosenSection, setSection] = useState<SetupSection>("match");
  const { account, refresh: refreshAccount } = useAccount();
  /** Trận đang đấu nếu nó được tính điểm kinh nghiệm: có người chơi và không phải trận đấu thử phía sau bảng thiết lập. */
  const ranked = useRef<Ranked | null>(null);
  const [reward, setReward] = useState<Reward | null>(null);

  const { mode, size, role, attributes, format } = settings;
  // Cấp tinh nhuệ có cách tuyển người riêng, nên đổi sang hoặc rời cấp đó thì phải dựng lại đội hình.
  const [isHomeElite, isAwayElite] = [isEliteLevel(mode === "watch" ? settings.homeLevel : settings.level), isEliteLevel(settings.level)];
  // Chỉ xem máy đấu thì không có người chơi để chỉnh.
  const section = mode === "watch" ? "match" : chosenSection;
  const { look, kit, number } = useCharacter();
  // Cả hai đội cùng là nam hoặc nữ như nhân vật của người chơi.
  const lineups = useMemo((): Lineups => {
    const random = seededRandom(seed);
    const human = mode === "watch" ? null : { number, role, attributes, look };
    return [buildLineup(size, random, human, look.body, isHomeElite), buildLineup(size, random, null, look.body, isAwayElite)];
  }, [seed, size, role, attributes, mode, look, number, isHomeElite, isAwayElite]);
  // Xem máy đấu thì hai đội mặc đúng màu trong tên đội; còn lại đội nhà mặc đồng phục người chơi chọn.
  const kits = useMemo((): Kits => [mode === "watch" ? HOME_KIT : kit, AWAY_KIT], [mode, kit]);
  const demo = useMemo(() => getDemo(lineups, kits), [lineups, kits]);
  const setupRef = useRef<HTMLElement>(null);
  /** Phần bề ngang vùng 3D bị bảng thiết lập che ở mép trái; null khi bảng phủ kín bề ngang. */
  const [inset, setInset] = useState<number | null>(null);
  /** Đang chỉnh nhân vật thì camera tới gần chính người đó trong trận đấu thử, nếu bên cạnh bảng còn chỗ để thấy. */
  const featured = section === "player" && inset !== null ? lineups[0].findIndex(({ isHuman }) => isHuman) : -1;

  const loadMatch = () =>
    import("./create-match").then(({ createMatch }) => (container: HTMLElement, options: { fontFamily: string }) => createMatch(container, { ...options, start: demo }));
  const { containerRef, scene, hasFailed } = useScene<Match>(loadMatch, (created) => {
    created.applyGraphics({ quality: "high", shake: !window.matchMedia("(prefers-reduced-motion: reduce)").matches, motionTrails: true });
    // Cảnh dựng lại từ đầu thì trận cũ đã mất, quay về màn hình thiết lập.
    setScreen("setup");
    setView(INITIAL_VIEW);
    if (getInvitedCode()) setSettings((current) => ({ ...current, mode: "online" }));
  });
  useEffect(() => scene?.onViewChange(setView), [scene]);
  // Bảng thiết lập chỉ có mặt ở màn hình thiết lập; cửa sổ hay bảng đổi cỡ thì đo lại.
  useEffect(() => {
    const [panel, area] = [setupRef.current, containerRef.current];
    if (!panel || !area) return;
    const observer = new ResizeObserver(() => setInset(getPanelInset(panel.getBoundingClientRect(), area.getBoundingClientRect())));
    observer.observe(panel);
    observer.observe(area);
    return () => observer.disconnect();
  }, [containerRef, scene, screen]);
  // Đấu qua mạng, trận tưởng đã xong vẫn có thể chạy tiếp sau khi khớp lại tỉ số với chủ phòng.
  useEffect(() => scene?.subscribe(() => {
    const next = scene.getHud().phase === "finished" ? "finished" : "playing";
    setScreen((current) => (current === "setup" ? current : next));
  }), [scene]);

  // Màn hình thiết lập: đổi sĩ số hoặc vừa rời một trận thì dựng lại trận đấu thử; còn đổi nhân vật,
  // số áo hay xếp lại đội thì chỉ thay hình những người có thay đổi, trận phía sau vẫn chạy tiếp.
  useEffect(() => {
    if (!scene || screen !== "setup") return;
    if (!scene.isDemo || scene.world.size !== demo.lineups[0].length) scene.start(demo);
    else scene.dress(demo.lineups, kits);
    scene.feature(featured < 0 ? null : featured, inset ?? 0);
  }, [scene, screen, demo, kits, featured, inset]);

  /** Gửi trận vừa xong lên máy chủ để nhận điểm kinh nghiệm. Gửi lại cùng một trận thì chỉ được cộng một lần. */
  const claimReward = async () => {
    const current = ranked.current;
    if (!scene || !current) return;
    const { score } = scene.world.scoreboard;
    if (score.winner === null) return;
    const stats = { ...scene.world.stats };
    const report: MatchReport = { ...current, sets: toSetScores(score.history, scene.getHud().home), stats };
    setReward({ id: report.id, breakdown: getMatchXp(report), level: report.level, stats, outcome: "saving" });
    const outcome = await recordMatch(report);
    // Người chơi có thể đã sang trận khác trong lúc chờ máy chủ.
    if (ranked.current?.id !== report.id) return;
    setReward((shown) => (shown?.id === report.id ? { ...shown, outcome } : shown));
    if (outcome.status === "saved") refreshAccount();
  };
  const claimRef = useRef(claimReward);
  useEffect(() => {
    claimRef.current = claimReward;
  });
  useEffect(() => {
    if (screen !== "finished") return;
    const timer = window.setTimeout(() => void claimRef.current(), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [screen]);

  const enter = (camera: CameraModeId) => {
    scene?.setCamera(camera);
    setReward(null);
    setScreen("playing");
    setIsMenuOpen(false);
    containerRef.current?.focus({ preventScroll: true });
  };
  const { state: roomState, open, close, requestRematch } = useRoom({
    // Khách theo sĩ số của chủ phòng, nên vai đã chọn có thể không có trong đội hình đó.
    getSquad: (rules) => ({ lineup: buildLineup(rules.size, seededRandom(seed), { number, role, attributes, look }, look.body, isEliteLevel(rules.level)), kit }),
    // Hai máy dựng cùng một trận: chủ phòng là đội 0, khách là đội 1, nên bóng, người và màu áo ở cùng một chỗ
    // trên cả hai màn hình. Chủ phòng mặc bộ mình chọn; khách trùng hoặc gần màu thì cả hai máy đổi cho khách bộ khác.
    onBegin(room: Room, { rules, team, lineups, kits, firstServer }: Begin) {
      if (!scene) return;
      ranked.current = { id: crypto.randomUUID(), mode: "online", level: null, format: rules.format, size: rules.size };
      setSettings((current) => ({ ...current, ...rules }));
      scene.start({
        format: FORMATS[rules.format], lineups, kits, seed: getSeed(), netHeight: rules.netHeight,
        levels: [rules.level, rules.level], firstServer, serveSeconds: SERVE_SECONDS, remote: getOpponent(team),
      });
      room.attach(scene.connect(room));
      enter("baseline");
    },
  });
  const link = roomState?.phase === "playing" ? roomState.link : null;
  const isCutOff = roomState?.phase === "closed";
  const isHeld = screen === "playing" && (isCutOff || (link !== null && link !== "good"));
  useEffect(() => {
    // Đã có đội thắng thì không chờ ai nữa, cứ chạy nốt vài giây cuối để hiện bảng kết quả.
    scene?.hold(isHeld && scene.world.scoreboard.score.winner === null);
  }, [scene, isHeld]);

  const play = () => {
    if (!scene) return;
    // Bỏ tin báo của lần vào phòng không thành, kẻo trận với máy bị coi là đối thủ đã rời.
    close();
    ranked.current = mode === "solo" ? { id: crypto.randomUUID(), mode, level: settings.level, format, size } : null;
    scene.start({
      format: FORMATS[format], lineups, kits, seed: getSeed(), netHeight: settings.netHeight,
      levels: [mode === "watch" ? settings.homeLevel : settings.level, settings.level],
      firstServer: Math.random() < 0.5 ? 0 : 1,
    });
    enter(mode === "watch" ? "broadcast" : "baseline");
  };

  const leave = () => {
    if (!scene) return;
    ranked.current = null;
    setReward(null);
    close();
    scene.start(demo);
    scene.setCamera("broadcast");
    setScreen("setup");
  };

  // Bấm chuột xong thì trả tiêu điểm về sân, để phím cách không bấm lại nút cũ.
  const focusCourt = () => {
    if (screen === "setup" || !(document.activeElement instanceof HTMLElement)) return;
    if (!document.activeElement.matches(":focus-visible")) containerRef.current?.focus({ preventScroll: true });
  };
  const names = TEAM_NAMES[mode];

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#3b3a3a] text-white scheme-dark">
      <div ref={containerRef} tabIndex={-1} role="img" aria-label="Trận bóng chuyền trên sân 3D" className="absolute inset-0 touch-none outline-none" />
      {!scene && <SceneStatus hasFailed={hasFailed} loading="Đang dựng sân đấu…" />}

      {scene && (
        <div onClick={focusCourt} className="pointer-events-none absolute inset-0 flex flex-col gap-3 p-3">
          {screen === "setup" && (
            <MatchSetup
              ref={setupRef}
              section={section}
              onSection={setSection}
              settings={settings}
              lineups={lineups}
              onChange={(change) => setSettings((current) => ({ ...current, ...change }))}
              onShuffle={() => setSeed(getSeed())}
              onStart={play}
              isLocked={roomState !== null && roomState.phase !== "closed"}
              account={<AccountStrip account={account} />}
              lobby={
                <OnlineLobby
                  room={roomState}
                  invitedCode={getInvitedCode()}
                  onCreate={() => open({ size, format, netHeight: settings.netHeight, level: settings.level })}
                  onJoin={(code) => open(null, code)}
                  onCancel={close}
                />
              }
            />
          )}
          {screen !== "setup" && (
            <MatchHud
              match={scene}
              names={names}
              hasSets={FORMATS[format].setsToWin > 1}
              canPause={mode !== "online"}
              toolbar={screen === "playing" && (
                <div role="group" aria-label="Trận đấu" className="pointer-events-auto flex flex-wrap justify-center gap-1 rounded-lg bg-slate-900/80 p-1 text-sm xl:justify-self-end">
                  <button type="button" onClick={scene.showNextCamera} className={TOOL_BUTTON}>
                    <span className="sr-only">Đổi góc nhìn, đang xem: </span>
                    <span aria-hidden>Góc: </span>
                    {CAMERA_MODES[camera].label}
                  </button>
                  {mode === "online"
                    ? <button type="button" aria-expanded={isMenuOpen} onClick={() => setIsMenuOpen(!isMenuOpen)} className={TOOL_BUTTON}>Điều khiển</button>
                    : <button type="button" onClick={() => scene.setPaused(!isPaused)} className={TOOL_BUTTON}>{isPaused ? "Chạy tiếp" : "Tạm dừng"}</button>}
                  <MuteButton className={TOOL_BUTTON} />
                  <button type="button" onClick={leave} className={TOOL_BUTTON}>Rời trận</button>
                </div>
              )}
            />
          )}
          {screen === "playing" && mode === "solo" && isPaused && <MatchMenu title="Đang tạm dừng" closeLabel="Chạy tiếp" onClose={() => scene.setPaused(false)} />}
          {screen === "playing" && mode === "online" && isMenuOpen && <MatchMenu title="Điều khiển" closeLabel="Đóng" canPause={false} onClose={() => setIsMenuOpen(false)} />}
          {isHeld && (
            <div className="absolute inset-0 grid place-items-center p-4">
              <div role="alert" className="pointer-events-auto flex max-w-sm flex-col items-center gap-3 rounded-lg bg-slate-900 p-5 text-center">
                <p>{isCutOff ? "Đối thủ đã rời trận." : link === "away" ? "Đối thủ đang ở tab khác, trận đấu tạm dừng." : "Mất kết nối với đối thủ, đang chờ nối lại…"}</p>
                {link !== "away" && <button type="button" onClick={leave} className="rounded-md bg-amber-300 px-4 py-2 font-semibold text-slate-900 outline-offset-2 hover:bg-amber-200 focus-visible:outline-2">Chọn trận khác</button>}
              </div>
            </div>
          )}
          {screen === "finished" && (
            <div className="absolute inset-0 flex p-4">
              <MatchResult
                match={scene}
                names={names}
                hasHuman={mode !== "watch"}
                rematch={mode !== "online" ? "ready" : roomState?.phase !== "playing" ? "gone" : roomState.wantsRematch.own ? "asked" : roomState.wantsRematch.peer ? "invited" : "ready"}
                onRematch={mode === "online" ? requestRematch : play}
                onLeave={leave}
                reward={reward}
                onRetryReward={() => void claimReward()}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
