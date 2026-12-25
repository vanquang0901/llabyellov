import { useSyncExternalStore, type ReactNode } from "react";
import { Captions } from "@/features/gameplay/hud/captions";
import { getMouseSide, SIDE_LABELS } from "@/features/gameplay/hud/mouse-icon";
import { PlayHud } from "@/features/gameplay/hud/play-hud";
import type { ActionId, ControlSettings } from "@/features/gameplay/input/bindings";
import { getKeyLabel, useControlSettings } from "@/features/gameplay/input/settings-store";
import type { Match, MatchHud as Hud } from "./create-match";
import { isFault, REASON_LABELS } from "./match-settings";

type TeamNames = readonly [string, string];

/** Nhắc các phím cần nhất trong lúc chờ quả phát đầu tiên. Trận không tạm dừng được thì không nhắc phím tạm dừng. */
function getStartHint({ bindings }: ControlSettings, canPause: boolean) {
  const getKeys = (...actions: ActionId[]) => actions.map((action) => getKeyLabel(bindings[action][0])).join(" ");
  return [
    `${getKeys("forward", "left", "back", "right")} di chuyển`, `${getKeys("sprint")} chạy nhanh`, `${getKeys("jump")} nhảy`,
    `${getKeys("switchPlayer")} đổi người`, ...(canPause ? [`${getKeys("pause")} tạm dừng`] : []),
  ].join(" · ");
}

/** `clock` là đồng hồ phát bóng, tách riêng vì nó đổi từng giây còn `text` chỉ đổi khi có chuyện mới. */
type Status = { text: string; clock?: string; isUrgent?: boolean };

function getStatus(hud: Hud, names: TeamNames, settings: ControlSettings, canPause: boolean): Status | null {
  const { phase, human, lastPoint, server, serveRemaining, score } = hud;
  if ((phase === "point" || phase === "finished") && lastPoint) {
    const { winner, reason, scorer } = lastPoint;
    const detail = isFault(reason) ? `${names[winner === 0 ? 1 : 0]}: ${REASON_LABELS[reason].toLowerCase()}` : REASON_LABELS[reason];
    return { text: `Điểm cho ${names[winner].toLowerCase()} · ${detail}${scorer === null ? "" : ` (số ${scorer})`}` };
  }
  if (phase === "setBreak") return { text: `Hết set ${score.history.length}: ${score.history.at(-1)?.join("–")}` };
  if (phase === "serving") {
    const clock = serveRemaining === null ? undefined : `· còn ${Math.ceil(serveRemaining)} giây`;
    if (!human?.isServer) return { text: `${names[server.team]} phát bóng, số ${server.number}`, clock };
    if (human.play.isServing) return null;
    const side = SIDE_LABELS[getMouseSide("primary", settings.isMouseSwapped)].toLowerCase();
    return { text: `Bạn phát bóng: giữ ${side} lấy lực, thả ra để tung`, clock, isUrgent: true };
  }
  if (phase === "setup" && human && score.history.length === 0 && score.points.every((points) => points === 0)) {
    return { text: getStartHint(settings, canPause) };
  }
  if (phase === "rally" && human?.isCalled) return { text: "Bóng của bạn!", isUrgent: true };
  return null;
}

type TeamScoreProps = {
  name: string;
  /** Màu áo đội này đang mặc trên sân. */
  jersey: string;
  points: number;
  sets: number | null;
  isServing: boolean;
  isAway?: boolean;
};

function TeamScore({ name, jersey, points, sets, isServing, isAway }: TeamScoreProps) {
  return (
    <div className={`flex items-center gap-2 sm:gap-3 ${isAway ? "flex-row-reverse" : ""}`}>
      <span className={`flex items-center gap-1.5 text-xs sm:text-sm ${isAway ? "flex-row-reverse" : ""}`}>
        {/* Viền sáng để áo đen không chìm vào nền bảng điểm; áo trắng thì tự nó đã nổi. */}
        <span className="size-3 shrink-0 rounded-full ring-1 ring-white/80" style={{ backgroundColor: jersey }} aria-hidden />
        {name}
        {isServing && <span className="rounded bg-white/15 px-1.5 text-xs text-white/85">Phát</span>}
      </span>
      {sets !== null && <span className="rounded bg-white/15 px-1.5 text-sm tabular-nums" aria-label={`${sets} set`}>{sets}</span>}
      <span className="min-w-9 text-center text-3xl leading-none font-extrabold tabular-nums">{points}</span>
    </div>
  );
}

type Props = {
  match: Match;
  names: TeamNames;
  hasSets: boolean;
  /** Trận này tạm dừng được. Trận qua mạng thì không, nên lời nhắc phím bỏ phím tạm dừng. */
  canPause?: boolean;
  /** Hàng nút của trận đấu, đứng ở góc trên bên phải. */
  toolbar: ReactNode;
};

/** Bảng điểm gọn ở mép trên, thông tin người chơi ở mép dưới, chừa trống khoảng giữa cho đường bóng. */
export function MatchHud({ match, names, hasSets, canPause = true, toolbar }: Props) {
  const hud = useSyncExternalStore(match.subscribe, match.getHud, match.getHud);
  const settings = useControlSettings();
  const { score, jerseys, human, matchPoint, phase, feedback } = hud;
  const status = getStatus(hud, names, settings, canPause);
  return (
    <>
      <div className="flex flex-col items-center gap-1.5">
        {/* Chưa đủ rộng để bảng điểm đứng giữa mà không chạm hàng nút thì hai phần dạt ra hai bên. */}
        <div className="flex w-full flex-wrap items-start justify-center gap-2 md:justify-between xl:grid xl:grid-cols-[1fr_auto_1fr]">
          <div role="group" aria-label="Tỉ số" className="flex items-center gap-3 rounded-lg bg-slate-900/85 px-3 py-2 sm:gap-4 sm:px-4 xl:col-start-2">
            <TeamScore name={names[0]} jersey={jerseys[0]} points={score.points[0]} sets={hasSets ? score.sets[0] : null} isServing={score.serving === 0} />
            <span className="text-white/50" aria-hidden>:</span>
            <TeamScore name={names[1]} jersey={jerseys[1]} points={score.points[1]} sets={hasSets ? score.sets[1] : null} isServing={score.serving === 1} isAway />
          </div>
          {toolbar}
        </div>
        {matchPoint !== null && phase !== "finished" && (
          <p className="rounded-md bg-amber-300 px-2 py-0.5 text-xs font-semibold text-slate-900">Điểm quyết định của {names[matchPoint].toLowerCase()}</p>
        )}
        {status && (
          <div className={`flex flex-wrap justify-center gap-x-1 rounded-lg px-3 py-1 text-center ${status.isUrgent ? "bg-amber-300 font-semibold text-slate-900" : "bg-slate-900/80 text-sm"}`}>
            <p role="status">{status.text}</p>
            {/* Đồng hồ nằm ngoài vùng thông báo, kẻo trình đọc màn hình đọc lại cả câu mỗi giây. */}
            {status.clock && <span className="tabular-nums">{status.clock}</span>}
          </div>
        )}
      </div>

      <div className="mt-auto w-full">
        {human && phase !== "finished" ? (
          <PlayHud state={human.play} bindings={settings.bindings} isMouseSwapped={settings.isMouseSwapped} feedback={feedback} getKeyLabel={getKeyLabel} />
        ) : (
          <Captions timing={null} feedback={feedback} />
        )}
      </div>
    </>
  );
}
