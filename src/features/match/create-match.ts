import { MathUtils, Vector3 } from "three";
import { createStage } from "@/features/arena/create-stage";
import { NET_HEIGHTS, type NetHeight } from "@/features/arena/dimensions";
import type { AudioCue } from "@/features/audio/create-audio";
import { createSceneAudio } from "@/features/audio/create-scene-audio";
import { BALL_CONFIG } from "@/features/ball/ball-config";
import { FIXED_STEP } from "@/features/ball/ball-simulation";
import { createAthleteCast, type Identity } from "@/features/gameplay/athlete-cast";
import { createBallEffects } from "@/features/gameplay/ball-effects";
import { createBallView } from "@/features/gameplay/ball-view";
import type { Feedback } from "@/features/gameplay/hud/captions";
import { createControls } from "@/features/gameplay/input/create-controls";
import type { PlayState } from "@/features/gameplay/play-state";
import { createTargetGuide } from "@/features/gameplay/target-guide";
import { AWAY_KIT, getContrastingKit, HOME_KIT, type Kit } from "@/features/player/look";
import { createVfx } from "@/features/vfx/create-vfx";
import type { FeedbackEvent, VfxFrame } from "@/features/vfx/events";
import type { VfxQuality } from "@/features/vfx/vfx-config";
import { CAMERA_IDS, getCameraShot, getPortraitShot, type CameraModeId } from "./camera-modes";
import { Commentator } from "./commentator";
import { getDisplayName, type Member } from "./lineup";
import type { Score } from "./match-rules";
import { MatchWorld, type MatchOptions, type Phase } from "./match-world";
import { createNameTags } from "./name-tags";
import { MatchRelay } from "./net/match-relay";
import type { NetBody } from "./net/messages";
import { createPlayerMarker } from "./player-marker";
import type { PointReason } from "./rally-rules";
import type { TeamId } from "./sides";

const HUD_INTERVAL_MS = 100;
const FOLLOW_SPEED = 5;

/** Tiếng còi trọng tài ở đầu mỗi giai đoạn. */
const WHISTLES: Partial<Record<Phase, AudioCue>> = { serving: "whistle", point: "whistle", setBreak: "whistleEnd", finished: "whistleEnd" };

export type MatchStart = Omit<MatchOptions, "netHeight"> & {
  netHeight: NetHeight;
  /** Đồng phục đội nhà và đội khách. Đội khách tự đổi sang bộ khác hẳn nếu hai màu áo dễ lẫn với nhau. */
  kits?: Kits;
  /** Trận chạy phía sau màn hình thiết lập: không có tiếng và không nhận phím. */
  isDemo?: boolean;
};
export type Kits = readonly [Kit, Kit];
const DEFAULT_KITS: Kits = [HOME_KIT, AWAY_KIT];

/** Đồng phục hai đội thật sự mặc trên sân: đội khách đổi sang bộ khác hẳn nếu màu áo dễ lẫn với đội nhà. */
export const getWornKits = ([home, away]: Kits): Kits => [home, getContrastingKit(away, home)];

/** Danh sách ngoại hình theo đúng thứ tự `world.athletes`: đội nhà rồi đội khách, `kits` là đồng phục đang mặc. */
function getIdentities(lineups: readonly [readonly Member[], readonly Member[]], kits: Kits): Identity[] {
  return lineups.flatMap((lineup, team) => lineup.map(({ look, number }) => ({ look, number, kit: kits[team] })));
}
/** Những thứ người chơi đổi được cả bằng phím lẫn bằng nút trên màn hình. */
export type MatchView = { isPaused: boolean; camera: CameraModeId };
export type GraphicsSettings = { quality: VfxQuality; shake: boolean; motionTrails: boolean };

export type MatchHud = {
  phase: Phase;
  score: Score;
  /** Màu áo hai đội đang mặc trên sân, đội nhà trước. */
  jerseys: readonly [string, string];
  /** Đội chỉ còn một điểm là thắng trận. */
  matchPoint: TeamId | null;
  /** Kết quả pha bóng vừa xong. */
  lastPoint: { winner: TeamId; reason: PointReason; scorer: number | null; isSetOver: boolean } | null;
  server: { team: TeamId; number: number };
  serveRemaining: number | null;
  human: {
    isServer: boolean;
    /** Đồng đội đang nhường bóng này cho người chơi. */
    isCalled: boolean;
    play: PlayState;
  } | null;
  feedback: Feedback | null;
};

/** Trận đấu trên sân 3D: ghép MatchWorld với nhà thi đấu, cầu thủ, hiệu ứng, chuột và bàn phím. */
export function createMatch(container: HTMLElement, { fontFamily, start }: { fontFamily: string; start: MatchStart }) {
  let world: MatchWorld;
  let commentator: Commentator;
  let view: MatchView = { isPaused: false, camera: "broadcast" };
  /** Đứng hình chờ đối thủ nối lại. Tách khỏi tạm dừng để phím tạm dừng không gỡ được. */
  let isHeld = false;
  let [isDemo, canPause, pendingTime, isDirty, framesDrawn] = [false, false, 0, true, 0];
  /**
   * Người của đội nhà đang được camera theo sát từ phía trước, và phần bề ngang màn hình (0–1) bị bảng
   * thiết lập che ở mép trái; null là theo góc nhìn đang chọn.
   */
  let featured: { order: number; inset: number } | null = null;
  let jerseys: MatchHud["jerseys"];
  const listeners = new Set<() => void>();
  const viewListeners = new Set<(view: MatchView) => void>();
  const isStopped = () => view.isPaused || isHeld;
  const changeView = (change: Partial<MatchView>) => {
    view = { ...view, ...change };
    isDirty = true;
    viewListeners.forEach((listener) => listener(view));
  };

  const vfx = createVfx();
  const audio = createSceneAudio();
  const stage = createStage(container, {
    shake: vfx.shake,
    fontFamily,
    initialShot: getCameraShot(view.camera, { x: 0, z: 0 }),
    onFrame: (delta) => frame(delta),
  });
  const cast = createAthleteCast(stage.scene, fontFamily, () => {
    isDirty = true;
    stage.invalidate();
  });
  /** Mặc đồng phục cho cả hai đội và nhớ màu áo cho bảng điểm. */
  const dress = (lineups: readonly [readonly Member[], readonly Member[]], kits: Kits) => {
    const worn = getWornKits(kits);
    jerseys = [worn[0].jersey, worn[1].jersey];
    cast.dress(getIdentities(lineups, worn));
  };
  const ball = createBallView(BALL_CONFIG.radius);
  const effects = createBallEffects();
  const targetGuide = createTargetGuide();
  const marker = createPlayerMarker();
  const nameTags = createNameTags(container);
  /** Tên và khớp đầu của những đồng đội đang có nhãn, dùng lại qua từng khung hình. */
  const [tagNames, tagHeads]: [string[], Vector3[]] = [[], []];
  stage.scene.add(ball.mesh, effects.group, targetGuide.group, marker.mesh, vfx.group);

  let feedback: Feedback | null = null;
  const getDistance = (point: Vector3) => stage.camera.position.distanceTo(point);
  const playCue = (cue: AudioCue) => {
    if (!isDemo) audio.cue(cue);
  };
  const praise = (events: FeedbackEvent[]) => {
    for (const event of events) {
      feedback = { id: (feedback?.id ?? 0) + 1, name: event.id };
      vfx.feedback(event);
      if (!isDemo) audio.feedback(event);
    }
  };

  const begin = (options: MatchStart) => {
    effects.clear();
    vfx.clear();
    world = new MatchWorld({ ...options, netHeight: NET_HEIGHTS[options.netHeight] });
    stage.arena.setNetHeight(options.netHeight);
    isDemo = options.isDemo ?? false;
    // Trận máy đấu sau bảng xếp đội chỉ là hình nền: vẽ thưa lại cho máy mát.
    stage.setBackdrop(isDemo);
    featured = null;
    // Trận qua mạng không được tạm dừng một mình.
    canPause = !isDemo && options.remote === undefined;
    isHeld = false;
    changeView({ isPaused: false });
    // Trận mới thì dựng lại cả dàn: hình cũ còn giữ tư thế và đà của trận trước.
    cast.dress([]);
    dress(options.lineups, options.kits ?? DEFAULT_KITS);
    feedback = null;
    commentator = new Commentator(world);
    world.onHit = (hit, athlete, isLegal) => {
      vfx.hit(hit);
      cast.flinchOnHit(hit);
      // Tiếng “đúng nhịp” chỉ dành cho cú chạm của người chơi, không phải của đồng đội máy hay đối thủ.
      if (!isDemo) audio.hit(athlete.isHuman ? hit : { ...hit, grade: undefined }, getDistance(hit.point));
      if (isLegal) praise(commentator.judgeHit(hit, athlete));
    };
    world.onContact = (contact) => {
      vfx.ballContact(contact);
      if (!isDemo) audio.contact(contact, getDistance(contact.point));
    };
    world.onBodyHit = cast.flinchOnBody;
    world.onPoint = (point) => praise(commentator.judgePoint(point));
    world.onPhase = (phase) => {
      const whistle = WHISTLES[phase];
      if (whistle) playCue(whistle);
      const events = commentator.judgePhase(phase);
      // Hết trận thì HUD đổi sang khung chữ khác, khung mới sẽ coi lời khen cũ là mới và cho hiện lại bên bảng kết quả.
      if (phase === "finished" && events.length === 0) feedback = null;
      praise(events);
    };
    for (const athlete of world.athletes) {
      athlete.control.onCue = (cue) => {
        if (athlete.isHuman) playCue(cue);
      };
    }
    [pendingTime, framesDrawn] = [0, 0];
    isDirty = true;
    publishHud();
  };

  // ───── Điều khiển ─────
  const setPaused = (next: boolean) => {
    if (next && (!canPause || world.phase === "finished")) return;
    changeView({ isPaused: next });
  };
  const setCamera = (camera: CameraModeId) => {
    changeView({ camera });
    aim();
  };
  const showNextCamera = () => {
    // Không có ai để bám theo thì bỏ qua góc sau lưng.
    const ids = CAMERA_IDS.filter((id) => world.human || id !== "behind");
    setCamera(ids[(ids.indexOf(view.camera) + 1) % ids.length]);
  };
  const controls = createControls(container, stage, {
    getControl: () => world.human?.control ?? null,
    isPaused: isStopped,
    // Hết trận thì trả phím Tab và các phím khác cho trình duyệt, để tới được nút trên bảng kết quả.
    canPlay: () => world.phase !== "finished",
    act(run) {
      if (isStopped()) return;
      world.act(run);
    },
    onPause: () => setPaused(!view.isPaused),
    onCamera() {
      if (!isDemo) showNextCamera();
    },
    onSwitchPlayer() {
      if (!isStopped() && world.switchHuman()) playCue("switch");
    },
    onChange() {
      isDirty = true;
    },
  });

  // ───── Bảng điểm ─────
  const isCalled = () => world.phase === "rally" && world.bots.some(({ calledHuman }) => calledHuman !== null && calledHuman === world.human);
  let hud: MatchHud;
  let hudAt = 0;
  const publishHud = () => {
    const { phase, scoreboard, lastPoint, server, serveRemaining, human } = world;
    const { points, sets, history, rotations, ...score } = scoreboard.score;
    hud = {
      phase,
      jerseys,
      score: { ...score, points: [...points], sets: [...sets], history: history.map((set) => [...set]), rotations: [...rotations] },
      matchPoint: scoreboard.matchPoint,
      lastPoint: lastPoint && {
        winner: lastPoint.winner, reason: lastPoint.reason, isSetOver: lastPoint.result.isSetOver, scorer: lastPoint.scorer?.member.number ?? null,
      },
      server: { team: server.team, number: server.member.number },
      serveRemaining,
      human: human && {
        isServer: server === human,
        isCalled: isCalled(),
        play: human.control.getState(),
      },
      feedback,
    };
    listeners.forEach((listener) => listener());
  };

  // ───── Vòng lặp ─────
  const getFocus = () => (featured === null ? world.human : world.teams[0].at(featured.order))?.motion.placement ?? { x: 0, z: 0 };
  const getShot = (spot: { x: number; z: number }) =>
    featured === null ? getCameraShot(view.camera, spot) : getPortraitShot(spot, { aspect: stage.camera.aspect, inset: featured.inset });
  const focus = { x: 0, z: 0 };
  /** Góc máy đang áp dụng. Mỗi khung hình camera chỉ dời đúng phần chênh lệch với góc máy mới, nên góc người dùng đang xoay được giữ. */
  let shot = getShot(focus);
  /** Lướt camera tới góc máy của người đang được bám theo. */
  function aim() {
    Object.assign(focus, getFocus());
    shot = getShot(focus);
    stage.moveTo(shot);
  }
  const followFocus = (delta: number) => {
    const { x, z } = getFocus();
    focus.x = MathUtils.damp(focus.x, x, FOLLOW_SPEED, delta);
    focus.z = MathUtils.damp(focus.z, z, FOLLOW_SPEED, delta);
    // Tính lại cả khi người đứng yên: cửa sổ đổi cỡ thì cận cảnh cũng phải canh lại nhân vật vào giữa phần còn trống.
    const next = getShot(focus);
    const [dx, dz] = [next.position[0] - shot.position[0], next.position[2] - shot.position[2]];
    const [targetDx, targetDz] = [next.target[0] - shot.target[0], next.target[2] - shot.target[2]];
    if (Math.hypot(dx, dz, targetDx, targetDz) <= 1e-5) return;
    shot = next;
    stage.follow(dx, dz, targetDx, targetDz);
  };

  const vfxFrame: VfxFrame = {
    delta: 0, realDelta: 0, camera: stage.camera, actors: [], focus: -1,
    ball: { position: ball.mesh.position, velocity: new Vector3(), spin: new Vector3(), float: 0, state: "idle", isHeld: false, flight: 0 },
  };
  const updateVfx = (delta: number, realDelta: number) => {
    cast.actors.forEach((actor, i) => {
      actor.clip = world.athletes[i].motion.current;
    });
    const { velocity, spin, float, state } = world.ball;
    Object.assign(vfxFrame, { delta, realDelta, actors: cast.actors, focus: world.human ? world.athletes.indexOf(world.human) : -1 });
    Object.assign(vfxFrame.ball, { velocity, spin, float, state, isHeld: world.carrier !== null, flight: world.launches });
    vfx.update(vfxFrame);
  };

  const frame = (realDelta: number) => {
    let delta = 0;
    controls.update(realDelta);
    if (!isStopped()) {
      world.steer(controls.getStick());
      pendingTime += realDelta;
    }
    while (pendingTime >= FIXED_STEP) {
      pendingTime -= FIXED_STEP;
      delta += FIXED_STEP;
      world.tick();
    }
    followFocus(realDelta);
    // Rung camera tính theo giờ thật: tạm dừng giữa chừng thì để nó tắt hẳn rồi mới ngừng vẽ.
    const isShaking = vfx.shake.x !== 0 || vfx.shake.y !== 0 || vfx.shake.roll !== 0;
    audio.charge(isStopped() ? null : (world.human?.control.charge?.power ?? null));
    if (delta === 0 && isStopped() && !isDirty && !isShaking) return false;
    isDirty = false;

    const { carrier, human, phase } = world;
    const { views } = cast;
    world.athletes.forEach((athlete, i) => {
      const isHolding = athlete === carrier;
      views[i].update({
        motion: athlete.motion, placement: athlete.courtPlacement, time: world.time, delta,
        lookAt: isHolding ? null : world.ball.position, isHolding: isHolding && athlete.motion.current === null,
      });
    });
    cast.sync(stage.camera.position);
    const getColliders = (team: TeamId) => views.flatMap(({ colliders }, i) => (world.athletes[i].team === team ? colliders : []));
    world.setBodies([getColliders(0), getColliders(1)]);
    ball.update(world.ball, pendingTime / FIXED_STEP, carrier && { view: views[world.athletes.indexOf(carrier)], by: world.getGrip(carrier) }, delta);
    effects.showLanding(world.visibleLanding);
    if (framesDrawn === 0) effects.warmUp();
    else if (framesDrawn === 1) effects.endWarmUp();
    framesDrawn++;
    targetGuide.show(human && (phase === "serving" || phase === "rally") ? human.control.getTarget() : null, stage.camera, realDelta);
    marker.show(human && human.courtPlacement, isCalled(), world.time);
    // Tên trên đầu đồng đội. Người đang được điều khiển đã có vòng dưới chân, còn trận chạy sau màn hình thiết lập thì không cần.
    tagNames.length = tagHeads.length = 0;
    if (human && !isDemo) {
      for (const mate of world.teams[human.team]) {
        if (mate === human) continue;
        tagNames.push(getDisplayName(mate.member));
        tagHeads.push(views[world.athletes.indexOf(mate)].bones.head);
      }
    }
    nameTags.show(tagNames, tagHeads, stage.camera);
    stage.arena.setNetDent(world.ball.netDent);
    updateVfx(delta, realDelta);

    const now = performance.now();
    // Lời báo canh giờ và thanh lực phải hiện ngay, còn lại thì cập nhật thưa.
    const { timing = null, charge = null } = hud.human?.play ?? {};
    const hasNews = hud.phase !== phase || hud.feedback !== feedback
      || (human && (timing !== human.control.timing || charge?.power !== human.control.charge?.power));
    if (now - hudAt > HUD_INTERVAL_MS || hasNews) {
      hudAt = now;
      publishHud();
    }
    return true;
  };

  begin(start);

  return {
    get world() {
      return world;
    },
    /** Đang chạy trận máy đấu máy của màn hình thiết lập. */
    get isDemo() {
      return isDemo;
    },
    start: begin,
    /**
     * Đổi ngoại hình, số áo và đồng phục của trận đang chạy mà không dựng lại trận: chỉ những người
     * có thay đổi mới được dựng hình lại. Hai đội hình phải cùng sĩ số với trận này.
     */
    dress(lineups: readonly [readonly Member[], readonly Member[]], kits: Kits) {
      if (lineups[0].length + lineups[1].length !== world.athletes.length) return;
      dress(lineups, kits);
      publishHud();
    },
    /** Nối trận vừa bắt đầu với đối thủ ở máy khác. */
    connect({ isHost, send }: { isHost: boolean; send: (message: NetBody) => void }) {
      const relay = new MatchRelay(world, isHost, send);
      relay.onCorrection = (from) => ball.slideFrom(from, world.ball.position);
      return relay;
    },
    setPaused,
    hold(next: boolean) {
      isHeld = next;
      isDirty = true;
    },
    setCamera,
    showNextCamera,
    /**
     * Màn hình thiết lập: đưa camera tới gần người thứ `order` của đội nhà và bám theo họ, để thấy rõ nhân vật
     * đang chỉnh. `inset` là phần bề ngang vùng 3D (0–1) bị bảng thiết lập che ở mép trái: nhân vật được đặt vào
     * giữa phần còn lại. `order` null thì trả về góc nhìn đang chọn. Trận mới bắt đầu là tự bỏ.
     */
    feature(order: number | null, inset = 0) {
      const previous = featured?.order ?? null;
      featured = order === null ? null : { order, inset };
      // Chỉ bề rộng bảng đổi (kéo cửa sổ) thì khung hình tới tự canh lại, không lướt lại từ đầu.
      if (order !== previous) aim();
    },
    applyGraphics({ quality, shake, motionTrails }: GraphicsSettings) {
      vfx.setQuality(quality);
      vfx.setShakeEnabled(shake);
      vfx.setTrailsEnabled(motionTrails);
      isDirty = true;
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getHud: () => hud,
    onViewChange(listener: (view: MatchView) => void) {
      viewListeners.add(listener);
      return () => void viewListeners.delete(listener);
    },
    dispose() {
      controls.dispose();
      cast.dispose();
      ball.dispose();
      effects.dispose();
      vfx.dispose();
      targetGuide.dispose();
      audio.dispose();
      marker.dispose();
      nameTags.dispose();
      stage.dispose();
    },
  };
}

export type Match = ReturnType<typeof createMatch>;
