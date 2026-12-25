import { MathUtils, Vector3 } from "three";
import { createStage } from "@/features/arena/create-stage";
import { NET_HEIGHTS } from "@/features/arena/dimensions";
import { createSceneAudio } from "@/features/audio/create-scene-audio";
import { BALL_CONFIG, type BallConfig } from "@/features/ball/ball-config";
import { FIXED_STEP, type BallState } from "@/features/ball/ball-simulation";
import { characterStore } from "@/features/player/character-store";
import { createVfx } from "@/features/vfx/create-vfx";
import type { VfxFrame } from "@/features/vfx/events";
import { createAthleteCast } from "@/features/gameplay/athlete-cast";
import { createBallEffects } from "@/features/gameplay/ball-effects";
import { getMarkFacing, type BallMark, type MarkFacing } from "@/features/gameplay/ball-mark";
import { createBallView } from "@/features/gameplay/ball-view";
import { CAMERA_IDS, CAMERA_MODES, DEFAULT_CAMERA, getCameraShot, type CameraModeId } from "./camera-modes";
import type { CoachState } from "./coach";
import type { ExperimentId } from "./experiment-list";
import { FEEDS, type FeedId } from "./feeds";
import { getIdentities } from "./identities";
import type { Feedback } from "@/features/gameplay/hud/captions";
import { createControls } from "@/features/gameplay/input/create-controls";
import type { PlayState } from "@/features/gameplay/play-state";
import { createTargetGuide } from "@/features/gameplay/target-guide";
import { PlaygroundWorld, type TouchEvent } from "./playground-world";
import type { Settings } from "./settings-panel";

/** Người chơi luôn đứng đầu `world.actors`. */
const PLAYER_INDEX = 0;
const HUD_INTERVAL_MS = 100;
const DOT_INTERVAL = 1 / 90;
const FOLLOW_SPEED = 6;
const FRAME_STEP = 1 / 60;

export type Toggle = "shake" | "motionTrails" | "withBall" | "repeat" | "trail" | "hitboxes";

export type Hud = {
  actionId: string | null;
  actionLabel: string;
  /** Clip đang chạy, có thể là đoạn chạy đà hoặc đứng dậy của hành động. */
  clipLabel: string;
  clipTime: number;
  clipDuration: number;
  contactAt: number | null;
  ballState: BallState;
  speed: number;
  spin: number;
  height: number;
  bounceHeight: number;
  lastTouch: TouchEvent | null;
  /** Chỉ có trong khoảng thời gian điểm rơi còn được phép nhìn thấy. */
  landsInBounds: boolean | null;
  /** Vệt bóng của quả vừa rơi, có tới khi có cú đánh hay quả bóng mới. */
  ballMark: BallMark | null;
  /** Trục sân mà camera đang nhìn dọc theo, để khung soi vệt bóng xoay cùng chiều với hình trên sân. */
  markFacing: MarkFacing;
  play: PlayState;
  feedback: Feedback | null;
  /** Bài đang tập và số liệu của nó; null khi không tập bài nào. */
  coach: CoachState | null;
};
/** Những thứ người chơi đổi được cả bằng phím lẫn bằng nút trên màn hình. */
export type PlaygroundView = { isPaused: boolean; camera: CameraModeId };

/** Sân thử: ghép nhà thi đấu, nhân vật, bóng, bàn phím và đồng hồ có thể tua chậm. */
export function createPlayground(container: HTMLElement, { fontFamily }: { fontFamily: string }) {
  const world = new PlaygroundWorld();
  const { control } = world;
  let view: PlaygroundView = { isPaused: false, camera: DEFAULT_CAMERA };
  let [speed, pendingTime] = [1, 0];
  let isDirty = true;
  let showsHitboxes = false;
  const listeners = new Set<() => void>();
  const viewListeners = new Set<(view: PlaygroundView) => void>();
  const changeView = (change: Partial<PlaygroundView>) => {
    view = { ...view, ...change };
    isDirty = true;
    viewListeners.forEach((listener) => listener(view));
  };

  const vfx = createVfx();
  const audio = createSceneAudio();
  const stage = createStage(container, {
    shake: vfx.shake,
    fontFamily,
    initialShot: getCameraShot(view.camera, world.player.placement),
    onFrame: (delta) => frame(delta),
  });

  const cast = createAthleteCast(stage.scene, fontFamily, () => {
    isDirty = true;
    stage.invalidate();
  });
  // Người chơi đổi nhân vật ở bảng điều khiển thì chỉ những người có thay đổi mới được dựng hình lại.
  const dress = () => cast.dress(getIdentities(characterStore.getSnapshot()));
  dress();
  const stopDressing = characterStore.subscribe(dress);
  const ball = createBallView(BALL_CONFIG.radius);
  const effects = createBallEffects();
  const targetGuide = createTargetGuide();
  stage.scene.add(ball.mesh, effects.group, targetGuide.group, vfx.group);

  let feedback: Hud["feedback"] = null;
  world.onFeedback = (event) => {
    feedback = { id: (feedback?.id ?? 0) + 1, name: event.id };
    vfx.feedback(event);
    audio.feedback(event);
  };
  const getDistance = (point: Vector3) => stage.camera.position.distanceTo(point);
  world.onHit = (hit) => {
    vfx.hit(hit);
    cast.flinchOnHit(hit);
    audio.hit(hit, getDistance(hit.point));
  };
  /** Vận tốc bóng ở khung hình trước, tức là trước mọi cú chạm của khung hình này. */
  const ballVelocity = new Vector3();
  world.onTouch = ({ by, ...touch }) => {
    if (by === "hand") return;
    if (by === "player") cast.flinchOnBody(touch.point, ballVelocity);
    const contact = { surface: by, ...touch };
    vfx.ballContact(contact);
    audio.contact(contact, getDistance(contact.point));
  };
  control.onCue = audio.cue;

  const setCamera = (camera: CameraModeId) => {
    changeView({ camera });
    stage.moveTo(getCameraShot(camera, follow));
  };
  const controls = createControls(container, stage, {
    getControl: () => control,
    isPaused: () => view.isPaused,
    act: (run) => perform(run),
    onPause: () => setPaused(!view.isPaused),
    onCamera: () => setCamera(CAMERA_IDS[(CAMERA_IDS.indexOf(view.camera) + 1) % CAMERA_IDS.length]),
    onDigit(digit) {
      const feed = FEEDS.find(({ key }) => key === digit);
      if (feed) perform(() => world.feed(feed.id));
    },
    onChange() {
      isDirty = true;
    },
  });

  // ───── Bảng số liệu ─────
  let hud: Hud;
  let hudAt = 0;
  const gaze = new Vector3();
  const publishHud = () => {
    const { action, player, ball: simulation, lastTouch, visibleLanding, bounceHeight } = world;
    const clip = player.current;
    hud = {
      actionId: action?.id ?? null,
      actionLabel: action ? `${action.id} ${action.label}` : "Tự do",
      clipLabel: clip?.def.label ?? "Di chuyển",
      clipTime: clip?.time ?? 0,
      clipDuration: clip?.def.duration ?? 0,
      contactAt: clip?.def.ball?.contact?.at ?? null,
      ballState: simulation.state,
      speed: simulation.velocity.length(),
      spin: simulation.spin.length(),
      height: Math.max(0, simulation.position.y - BALL_CONFIG.radius),
      bounceHeight,
      lastTouch,
      landsInBounds: visibleLanding?.inBounds ?? null,
      ballMark: world.ballMark,
      markFacing: getMarkFacing(stage.camera.getWorldDirection(gaze)),
      play: control.getState(),
      feedback,
      coach: world.coach.state,
    };
    listeners.forEach((listener) => listener());
  };
  publishHud();

  // ───── Vòng lặp ─────
  let dotTimer = 0;
  const tick = () => {
    world.tick();
    dotTimer += FIXED_STEP;
    if (dotTimer < DOT_INTERVAL || world.carry || world.ball.velocity.lengthSq() < 0.04) return;
    dotTimer = 0;
    effects.addDot(world.ball.position, world.flight);
  };

  const placeBall = (delta: number) => {
    const { carry } = world;
    // Chưa vào động tác nào thì bóng nằm ở tay trái, như tư thế cầm bóng chờ.
    const held = carry && { view: cast.views[world.actors.indexOf(carry.actor)], by: carry.actor.current ? carry.by : ("leftPalm" as const) };
    ball.update(world.ball, pendingTime / FIXED_STEP, held, delta);
  };

  const follow = new Vector3(world.player.placement.x, 0, world.player.placement.z);
  const followPlayer = (delta: number) => {
    const { x, z } = world.player.placement;
    const [dx, dz] = [MathUtils.damp(follow.x, x, FOLLOW_SPEED, delta) - follow.x, MathUtils.damp(follow.z, z, FOLLOW_SPEED, delta) - follow.z];
    follow.set(follow.x + dx, 0, follow.z + dz);
    if (CAMERA_MODES[view.camera].follows && Math.hypot(dx, dz) > 1e-5) stage.follow(dx, dz);
  };

  const { velocity, spin } = world.ball;
  const vfxFrame: VfxFrame = {
    delta: 0, realDelta: 0, camera: stage.camera, actors: [], focus: PLAYER_INDEX,
    ball: { position: ball.mesh.position, velocity, spin, float: 0, state: "idle", isHeld: false, flight: 0 },
  };
  const updateVfx = (delta: number, realDelta: number) => {
    vfxFrame.actors.length = 0;
    cast.actors.forEach((actor, i) => {
      if (!world.isShown(world.actors[i])) return;
      actor.clip = world.actors[i].current;
      vfxFrame.actors.push(actor);
    });
    const { ball: simulation, carry, flight } = world;
    Object.assign(vfxFrame, { delta, realDelta });
    Object.assign(vfxFrame.ball, { float: simulation.float, state: simulation.state, isHeld: carry !== null, flight });
    vfx.update(vfxFrame);
  };

  let framesDrawn = 0;
  const frame = (realDelta: number) => {
    let delta = 0;
    controls.update(realDelta);
    if (!view.isPaused) {
      world.steer(controls.getStick());
      pendingTime += realDelta * speed;
    }
    while (pendingTime >= FIXED_STEP) {
      pendingTime -= FIXED_STEP;
      delta += FIXED_STEP;
      tick();
    }
    followPlayer(realDelta);
    // Rung camera tính theo giờ thật: tạm dừng giữa chừng thì để nó tắt hẳn rồi mới ngừng vẽ.
    const isShaking = vfx.shake.x !== 0 || vfx.shake.y !== 0 || vfx.shake.roll !== 0;
    audio.charge(view.isPaused ? null : (control.charge?.power ?? null));
    if (delta === 0 && view.isPaused && !isDirty && !isShaking) return false;
    isDirty = false;
    const isWarmingUp = framesDrawn === 0;
    const { views } = cast;

    world.actors.forEach((motion, i) => {
      const isShown = world.isShown(motion);
      views[i].root.visible = isShown || isWarmingUp;
      views[i].hitboxes.visible = isShown && showsHitboxes;
      if (!isShown) {
        // Vẽ một lần dưới lòng đất để áo và lưới da được nạp sẵn trước khi người này ra sân.
        if (isWarmingUp) views[i].root.position.y = -50;
        return;
      }
      const isHolding = world.carry?.actor === motion && motion.current === null;
      const lookAt = world.carry?.actor === motion ? null : world.ball.position;
      views[i].update({ motion, placement: motion.placement, time: world.time, delta, lookAt, isHolding });
    });
    cast.sync(stage.camera.position);
    world.setBodies(views.flatMap(({ colliders }, i) => (world.isShown(world.actors[i]) ? colliders : [])));
    placeBall(delta);
    effects.showLanding(world.visibleLanding);
    effects.showMark(world.ballMark, world.now, stage.camera.position);
    if (isWarmingUp) effects.warmUp();
    else if (framesDrawn === 1) effects.endWarmUp();
    framesDrawn++;
    targetGuide.show(world.isDrill ? null : control.getTarget(), stage.camera, realDelta);
    stage.arena.setNetDent(world.ball.netDent);
    updateVfx(delta, realDelta);
    ballVelocity.copy(world.ball.velocity);

    const now = performance.now();
    // Lời báo canh giờ và thanh lực phải hiện ngay, còn các con số thì cập nhật thưa cho dễ đọc.
    const hasNews = hud.play.timing !== control.timing || hud.feedback !== feedback || hud.play.charge?.power !== control.charge?.power || hud.coach !== world.coach.state;
    if (now - hudAt > HUD_INTERVAL_MS || hasNews || view.isPaused) {
      hudAt = now;
      publishHud();
    }
    return true;
  };

  const setPaused = (next: boolean) => changeView({ isPaused: next });

  /** Mọi lệnh mới đều chạy tiếp đồng hồ, tránh bấm nút mà không thấy gì xảy ra. */
  const perform = (run: () => void) => {
    run();
    isDirty = true;
    if (view.isPaused) setPaused(false);
  };

  return {
    perform(id: string) {
      effects.clear();
      vfx.clear();
      perform(() => world.perform(id));
    },
    /** Giữ vệt của lần thử trước để so hai đường bóng với nhau. */
    runExperiment: (id: ExperimentId) => perform(() => world.runExperiment(id)),
    feed: (id: FeedId) => perform(() => world.feed(id)),
    /** Vào một bài tập: bóng được giao liên tục cho đúng đòn đó và từng lần được chấm. */
    startExercise(id: string) {
      effects.clear();
      vfx.clear();
      perform(() => world.startExercise(id));
    },
    stopExercise: () => perform(() => world.stopExercise()),
    nextBall: () => perform(() => world.nextBall()),
    reset() {
      effects.clear();
      vfx.clear();
      perform(() => world.reset());
    },
    clearTrail() {
      effects.clear();
      stage.invalidate();
    },
    setSpeed(next: number) {
      speed = next;
    },
    setPaused,
    stepFrame() {
      if (!view.isPaused) setPaused(true);
      pendingTime += FRAME_STEP;
      isDirty = true;
    },
    applySettings({ netHeight, quality, toggles, role, attributes }: Settings) {
      if (world.netHeight !== NET_HEIGHTS[netHeight]) {
        world.netHeight = NET_HEIGHTS[netHeight];
        stage.arena.setNetHeight(netHeight);
      }
      world.role = role === "free" ? null : role;
      control.setAttributes(attributes);
      showsHitboxes = toggles.hitboxes;
      effects.setTrailVisible(toggles.trail);
      world.isRepeating = toggles.repeat;
      world.withBall = toggles.withBall;
      vfx.setQuality(quality);
      vfx.setShakeEnabled(toggles.shake);
      vfx.setTrailsEnabled(toggles.motionTrails);
      isDirty = true;
    },
    setCamera,
    setBallConfig(config: Partial<BallConfig>) {
      Object.assign(world.config, config);
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getHud: () => hud,
    onViewChange(listener: (view: PlaygroundView) => void) {
      viewListeners.add(listener);
      return () => void viewListeners.delete(listener);
    },
    dispose() {
      controls.dispose();
      stopDressing();
      cast.dispose();
      ball.dispose();
      effects.dispose();
      vfx.dispose();
      targetGuide.dispose();
      audio.dispose();
      stage.dispose();
    },
  };
}

export type Playground = ReturnType<typeof createPlayground>;
