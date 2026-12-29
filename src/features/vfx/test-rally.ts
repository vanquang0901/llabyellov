import { PerspectiveCamera, Vector3, type InstancedBufferGeometry, type Mesh } from "three";
import type { ClipDef } from "@/features/player/clip-types";
import { getClip } from "@/features/player/clips";
import { BONE_NAMES } from "@/features/player/skeleton";
import { createPoseSolver } from "@/features/player/solve-pose";
import { compose, FACING_NET, toCourt } from "@/features/gameplay/placement";
import { createVfx } from "./create-vfx";
import type { BallContactEvent, FeedbackId, HitEvent, HitKind, VfxActor, VfxBall, VfxFrame } from "./events";
import { VFX_CONFIG, type VfxQuality } from "./vfx-config";

/** Sân tập giả dùng chung cho các bài kiểm tra: đạo diễn bóng, nhân vật và sự kiện mà không cần màn hình. */

export const STEP = 1 / 60;
export const MAX_DRAW_CALLS = 12;
export const FEEDBACK_IDS = Object.keys(VFX_CONFIG.feedback.moments) as FeedbackId[];

type Bones = VfxActor["bones"];
type Take = { def: ClipDef; poses: Bones[] };

/** Clip thật, tính sẵn từng khung hình 60 Hz. */
const takes = new Map<string, Take>();
export function getTake(id: string, z = 0): Take {
  const key = `${id}@${z}`;
  const known = takes.get(key);
  if (known) return known;
  const def = getClip(id);
  const solver = createPoseSolver(def);
  const [left, forward] = def.velocity ?? [0, 0];
  const poses = Array.from({ length: Math.floor(def.duration / STEP) }, (_, i) => {
    const time = i * STEP;
    const start = compose({ x: 4, z, yaw: FACING_NET }, { x: left * time, z: forward * time, yaw: 0 });
    const root = compose(start, solver.getRoot(time));
    const { positions } = solver.solve(time);
    return Object.fromEntries(BONE_NAMES.map((name) => [name, toCourt(root, positions[name])])) as Bones;
  });
  const take = { def, poses };
  takes.set(key, take);
  return take;
}

export const isDrawn = ({ geometry, visible }: Mesh) =>
  visible && geometry.drawRange.count > 0 && (geometry as Partial<InstancedBufferGeometry>).instanceCount !== 0;

export function createRally(quality: VfxQuality = "high") {
  const vfx = createVfx();
  vfx.setQuality(quality);
  const camera = new PerspectiveCamera();
  camera.position.set(9, 4, 6);
  const ball: VfxBall = {
    position: new Vector3(3, 0.105, 2), velocity: new Vector3(), spin: new Vector3(),
    float: 0, state: "idle", isHeld: false, flight: 0,
  };
  const frame: VfxFrame = { delta: STEP, realDelta: STEP, camera, ball, actors: [], focus: 0 };
  const meshes = () => vfx.group.children as Mesh[];
  const names = () => meshes().filter(isDrawn).map(({ name }) => name);
  const find = (name: string) => meshes().find((mesh) => mesh.name === name)!;
  const count = (name: string) => (find(name).geometry as InstancedBufferGeometry).instanceCount;

  const rally = {
    vfx, camera, ball, frame, meshes, names, count, find,
    peakDrawCalls: 0,
    step(delta = STEP, realDelta = delta) {
      Object.assign(frame, { delta, realDelta });
      if (!ball.isHeld) ball.position.addScaledVector(ball.velocity, delta);
      vfx.update(frame);
      rally.peakDrawCalls = Math.max(rally.peakDrawCalls, meshes().filter(({ visible }) => visible).length);
    },
    run(seconds: number) {
      for (let i = 0; i < Math.round(seconds / STEP); i++) rally.step();
    },
    /** Bóng dừng hẳn để chỉ còn hiệu ứng đang tan. */
    rest() {
      ball.velocity.set(0, 0, 0);
      ball.spin.set(0, 0, 0);
      ball.float = 0;
    },
    pose(index: number, { def, poses }: Take, i: number) {
      let actor = frame.actors.find((other) => other.index === index);
      if (!actor) frame.actors.push((actor = { index, bones: poses[0], clip: null, teleports: 0 }));
      if (i === 0) actor.teleports++;
      actor.bones = poses[i];
      actor.clip = { def, time: i * STEP };
    },
    hit(kind: HitKind, { speed = 25, incoming = 6, ...rest }: Partial<Omit<HitEvent, "incoming">> & { speed?: number; incoming?: number } = {}) {
      const event: HitEvent = {
        kind, actor: 0, point: new Vector3(3, 2.9, 0), power: 0.9,
        incoming: new Vector3(0, -incoming, 0), outgoing: new Vector3(-speed, 0, 0), ...rest,
      };
      ball.flight++;
      ball.position.copy(event.point);
      ball.velocity.copy(event.outgoing);
      vfx.hit(event);
    },
    land(speed: number, event: Partial<BallContactEvent> = {}) {
      vfx.ballContact({ surface: "floor", point: new Vector3(-6, 0, 1), speed, inBounds: true, isLanding: true, ...event });
    },
    cheer: (id: FeedbackId, intensity = 1) => vfx.feedback({ id, intensity, point: new Vector3(2, 0, 1) }),
  };
  // Khung hình đầu để hiện mọi mesh cho shader được dịch, chưa tính là đang có hiệu ứng.
  rally.step();
  rally.step();
  rally.peakDrawCalls = 0;
  return rally;
}
export type Rally = ReturnType<typeof createRally>;

/** Diễn trọn cú đập O07: vung tay, chạm bóng đúng nhịp của clip, tiếp đất, bóng chạm sàn bên kia. */
export function playSpike(rally: Rally, { speed = 27, onStep }: { speed?: number; onStep?: (time: number) => void } = {}) {
  const take = getTake("O07");
  const at = take.def.ball!.contact!.at;
  const hitFrame = Math.round(at / STEP);
  take.poses.forEach((bones, i) => {
    rally.pose(0, take, i);
    if (i === hitFrame) rally.hit("spike", { speed, point: bones.rightFingers.clone() });
    rally.step();
    onStep?.(i * STEP);
  });
}
