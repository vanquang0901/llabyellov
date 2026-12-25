import {
  AnimationMixer,
  CapsuleGeometry,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  Vector3,
  type AnimationAction,
} from "three";
import { capsule, type Collider } from "@/features/ball/colliders";
import type { ClipDef, ContactBy } from "@/features/player/clip-types";
import { getClip } from "@/features/player/clips";
import { createAthlete, type AthleteAssets, type AthleteOptions } from "@/features/player/create-athlete";
import { HEAD } from "@/features/player/face";
import { BONE_NAMES, REST_POSITIONS, SIDES, type BoneName } from "@/features/player/skeleton";
import { getContactPoint, type SolvedPose } from "@/features/player/solve-pose";
import type { ActorMotion } from "./actor-motion";
import { getAnimation, getSolver } from "./clip-library";
import type { Placement } from "./placement";
import { ARM_BONES, easeSwing, SWING_BONES, TORSO_BONES, TORSO_SHARE, type SwingBone } from "./swing-ease";

const { degToRad, smoothstep, clamp, lerp } = MathUtils;
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
/**
 * Đầu quay theo bóng tới đâu (rad): `side` sang mỗi bên so với hướng ngực, `down` và `up` là cúi và ngẩng
 * so với phương ngang, và không ngửa ra sau quá `back` so với ngực (lúc thân đang đổ tới trước hay nằm
 * sấp). Đầu to nên cúi quá mức này là nhìn từ trước chỉ còn thấy tóc. `strength` là phần góc tới bóng mà
 * đầu chịu quay khi còn xa giới hạn, `response` là độ nhanh (1/giây), `neck` là phần cổ gánh.
 */
const LOOK = { side: degToRad(55), down: degToRad(30), up: degToRad(40), back: degToRad(75), strength: 0.85, response: 14, neck: 0.45 };
const MAX_LIMB_SPEED = 14;

type WorldPose = Pick<SolvedPose, "positions" | "rotations">;
/** Capsule nối hai khớp; có `to` thì `end` là khớp ấy (kéo dài thêm `extend`), không thì `start` và `end` nằm trong hệ trục của khớp `from`. */
type Limb = { from: BoneName; radius: number } & ({ to: BoneName; extend?: number } | { start: Vector3; end: Vector3 });

/**
 * Đầu vẽ to hơn khung xương nhiều, nên khung va chạm lấy theo hộp sọ đang vẽ: một capsule đứng, bán
 * kính bằng nửa bề ngang trung bình của sọ, cao từ cằm tới đỉnh đầu.
 */
const SKULL = (() => {
  const radius = (HEAD.width + (HEAD.front + HEAD.back) / 2) / 2;
  const middle = HEAD.centre.clone().sub(REST_POSITIONS.head).setZ(HEAD.centre.z - REST_POSITIONS.head.z + (HEAD.front - HEAD.back) / 2);
  return { from: "head", radius, start: middle.clone().setY(middle.y - HEAD.chin + radius), end: middle.clone().setY(middle.y + HEAD.height - radius) } satisfies Limb;
})();

const LIMBS: Limb[] = [
  { from: "hips", to: "neck", radius: 0.15 },
  SKULL,
  ...SIDES.flatMap((side): Limb[] => [
    { from: `${side}UpperArm`, to: `${side}LowerArm`, radius: 0.05 },
    { from: `${side}LowerArm`, to: `${side}Hand`, radius: 0.042 },
    { from: `${side}Hand`, to: `${side}Fingers`, radius: 0.045, extend: 0.05 },
    { from: `${side}UpperLeg`, to: `${side}LowerLeg`, radius: 0.08 },
    { from: `${side}LowerLeg`, to: `${side}Foot`, radius: 0.055 },
    { from: `${side}Foot`, to: `${side}Toes`, radius: 0.045 },
  ]),
];

/** Capsule bám theo xương, có vận tốc để bóng bật ra theo hướng tay chân đang vung. */
function createLimbCollider(limb: Limb) {
  const { from, radius } = limb;
  const [start, end] = [new Vector3(), new Vector3()];
  const [startVelocity, endVelocity] = [new Vector3(), new Vector3()];
  const [previousStart, previousEnd] = [new Vector3(), new Vector3()];
  const axis = new Vector3();
  const collider: Collider = {
    ...capsule("player", start, end, radius),
    velocityAt(point, out) {
      axis.subVectors(end, start);
      const t = clamp(out.subVectors(point, start).dot(axis) / (axis.lengthSq() || 1), 0, 1);
      return out.lerpVectors(startVelocity, endVelocity, t);
    },
  };
  return {
    collider, start, end, radius,
    /** `dt` bằng 0 khi nhân vật vừa được dời chỗ: giữ nguyên vị trí, vận tốc bằng không. */
    update({ positions, rotations }: WorldPose, dt: number) {
      previousStart.copy(start);
      previousEnd.copy(end);
      if ("to" in limb) {
        start.copy(positions[from]);
        end.copy(positions[limb.to]);
        if (limb.extend) end.addScaledVector(axis.subVectors(end, start).normalize(), limb.extend);
      } else {
        start.copy(limb.start).applyQuaternion(rotations[from]).add(positions[from]);
        end.copy(limb.end).applyQuaternion(rotations[from]).add(positions[from]);
      }
      const rate = dt > 0 ? 1 / dt : 0;
      startVelocity.subVectors(start, previousStart).multiplyScalar(rate).clampLength(0, MAX_LIMB_SPEED);
      endVelocity.subVectors(end, previousEnd).multiplyScalar(rate).clampLength(0, MAX_LIMB_SPEED);
    },
  };
}

/** Khung va chạm trong suốt để xem nhân vật chiếm chỗ thế nào. */
function createHitboxes(limbs: ReturnType<typeof createLimbCollider>[]) {
  const group = new Group();
  group.visible = false;
  const material = new MeshBasicMaterial({ color: "#5dff9b", wireframe: true, transparent: true, opacity: 0.55, depthTest: false });
  const meshes = limbs.map(({ start, end, radius }) => {
    const mesh = new Mesh(new CapsuleGeometry(radius, start.distanceTo(end), 4, 10), material);
    mesh.renderOrder = 2;
    group.add(mesh);
    return mesh;
  });
  const direction = new Vector3();
  return {
    group,
    update() {
      if (!group.visible) return;
      limbs.forEach(({ start, end }, i) => {
        meshes[i].position.lerpVectors(start, end, 0.5);
        meshes[i].quaternion.setFromUnitVectors(Y, direction.subVectors(end, start).normalize());
      });
    },
    dispose() {
      meshes.forEach(({ geometry }) => geometry.dispose());
      material.dispose();
    },
  };
}

/** Clip đã có sẵn độ cao cú nhảy mẫu; đây là phần chênh với độ cao thật. */
function getExtraLift({ current, liftScale, airLift }: ActorMotion) {
  if (!current) return 0;
  const lift = getSolver(current.def).getLift(current.time);
  return airLift === null ? lift * (liftScale - 1) : airLift - lift;
}

type Locals = SolvedPose["locals"];
const stillPoses = new Map<ClipDef, Map<number, Locals>>();

/** Tư thế của clip tại một thời điểm cố định (cầm bóng, giương tay lấy đà): giải một lần rồi mọi nhân vật dùng chung. */
function getStillPose(def: ClipDef, time: number) {
  let byTime = stillPoses.get(def);
  if (!byTime) stillPoses.set(def, (byTime = new Map()));
  let pose = byTime.get(time);
  if (!pose) byTime.set(time, (pose = getSolver(def).solve(time).locals));
  return pose;
}

/**
 * Chuyển tiếp theo quán tính: lúc đổi động tác, phần lệch giữa tư thế đang hiển thị và tư thế mới
 * được giữ lại cùng vận tốc của nó, rồi tắt dần về 0 theo đa thức bậc năm. Người đang vung tay hay
 * đang hạ xuống thì vẫn đi tiếp theo đà thay vì khựng lại như khi trộn từ một tư thế đóng băng.
 * Mỗi đại lượng chiếm SLOT số: x0, v0, a0, A, B, C và thời lượng.
 */
const SLOT = 7;
const MAX_OFFSET_SPEED = 30;

function startDecay(into: Float32Array, at: number, offset: number, velocity: number, seconds: number) {
  if (offset < 1e-5 || seconds <= 0) {
    into[at + 6] = 0;
    return;
  }
  // Chỉ giữ phần vận tốc đang đưa phần lệch về 0; phần đẩy ra xa thì bỏ để không vọt quá tư thế cũ.
  const v0 = clamp(velocity, -MAX_OFFSET_SPEED, 0);
  const t1 = v0 < 0 ? Math.min(seconds, (-5 * offset) / v0) : seconds;
  const a0 = (-8 * v0 * t1 - 20 * offset) / (t1 * t1);
  into[at] = offset;
  into[at + 1] = v0;
  into[at + 2] = a0;
  into[at + 3] = -(a0 * t1 * t1 + 6 * v0 * t1 + 12 * offset) / (2 * t1 ** 5);
  into[at + 4] = (3 * a0 * t1 * t1 + 16 * v0 * t1 + 30 * offset) / (2 * t1 ** 4);
  into[at + 5] = -(3 * a0 * t1 * t1 + 12 * v0 * t1 + 20 * offset) / (2 * t1 ** 3);
  into[at + 6] = t1;
}

function getDecay(from: Float32Array, at: number, t: number) {
  if (t >= from[at + 6]) return 0;
  return ((((from[at + 3] * t + from[at + 4]) * t + from[at + 5]) * t + from[at + 2] / 2) * t + from[at + 1]) * t + from[at];
}

export type FlinchKind = "receive" | "block" | "body";
/**
 * Giật mình khi bóng đập vào: lên nhanh trong `attack` giây, giữ tới `hold` rồi trả về hết lúc `seconds`.
 * Bóng trúng người giữa lúc đang vung tay thì cú giật tắt dần từ `clear` giây trước lúc tay chạm bóng và
 * hết hẳn khi còn `gone` giây, tức là trước khung hình cuối cùng trước lúc chạm.
 */
const FLINCH = { attack: 0.05, hold: 0.09, seconds: 0.34, clear: 0.13, gone: 0.035 };
/**
 * Góc gập tới trước (độ) của từng khớp lúc giật mạnh nhất, tính trong hệ trục của khớp cha.
 * Đệm bóng: bóng ấn hai cẳng tay xuống, vai và đầu chúi theo. Chắn: bóng đẩy hai tay bật ra sau,
 * ngực ngửa nhẹ. Bóng trúng người: co người, rụt cổ; phần ngả theo hướng bóng tính riêng.
 */
const FLINCH_PITCH: Record<FlinchKind, readonly (readonly [BoneName, number])[]> = {
  receive: [["spine", 2.5], ["chest", 2.5], ["neck", 3], ["leftUpperArm", 9], ["rightUpperArm", 9]],
  block: [["spine", -1.5], ["chest", -3], ["neck", -3], ["leftUpperArm", -9], ["rightUpperArm", -9]],
  body: [["chest", 5], ["neck", 9], ["leftUpperArm", -5], ["rightUpperArm", -5]],
};
/** Bóng trúng người: thân bị đẩy ngả theo hướng bóng bay, hai vai so lên. */
const BODY_FLINCH = { push: degToRad(9), shrug: degToRad(10), turn: degToRad(10) };

/** Hơi thở và dồn trọng tâm khi đứng: biên độ rad, tần số rad/s. Mỗi người lệch pha và nhanh chậm khác nhau. */
const LIFE = {
  breath: { rate: 1.75, chest: 0.014, spine: 0.005, shoulder: 0.022, head: 0.006 },
  sway: { rates: [0.83, 0.29], roll: 0.022, twist: 0.012 },
  /** Chạy nhanh hơn mức này (m/s) thì thôi đung đưa, chỉ còn thở. */
  stillBelow: 1.5,
};

/** Độ cao khớp ngón chân khi bàn chân đặt trên sàn (m). */
const FLOOR = 0.02;

/**
 * Nhịp riêng của mỗi vận động viên, để mười hai người không thở và nhún cùng nhau. `phase` trong [0, 1)
 * trải theo số áo bằng tỉ lệ vàng nên người cùng đội luôn lệch pha; đội bên kia lệch thêm theo màu áo.
 * Chỉ lệch pha thì vẫn luôn có một cặp khác đội rơi gần trùng nhau (số n và n + 8 với hai bộ áo mặc
 * định), nên màu áo còn đổi độ nhanh chậm (`pace`, cũng trong [0, 1)) và dời nhịp thở, nhịp đung đưa đi
 * `shift` rad. Cơ số 41 được chọn vì với tám màu áo của trò chơi nó ít để hai đội trùng nhịp nhất.
 */
function getRhythm({ number, kit }: AthleteOptions) {
  let phase = number * 0.618034;
  let team = 0;
  for (let i = 0; i < kit.jersey.length; i++) {
    const code = kit.jersey.charCodeAt(i);
    phase += code * 0.0731;
    team = (team * 41 + code) % 65521;
  }
  team /= 65521;
  phase %= 1;
  return { phase, pace: (phase + team) % 1, shift: team * 2 * Math.PI };
}

export type AthleteFrame = {
  motion: ActorMotion;
  /** Chỗ đứng trong hệ trục sân. Đội bên kia lưới tính toạ độ riêng nên phải đổi trước. */
  placement: Placement;
  /** Đồng hồ và khoảng thời gian của thế giới, đã nhân tốc độ phát. */
  time: number;
  delta: number;
  /** Điểm cần nhìn, null khi không có bóng. */
  lookAt: Vector3 | null;
  isHolding: boolean;
};

/**
 * Hiển thị một ActorMotion: trộn AnimationClip bằng AnimationMixer, chuyển tiếp theo quán tính khi
 * đổi động tác, cầm bóng khi đi lại, thở và ngả người theo gia tốc, giật mình khi bóng đập vào và
 * đưa mắt theo bóng. Không cấp phát gì trong `update`.
 */
export function createAthleteView(assets: AthleteAssets, options: AthleteOptions) {
  const athlete = createAthlete(assets, options);
  const { root } = athlete;
  const bones = BONE_NAMES.map((name) => athlete.bones[name]);
  const indexOf = Object.fromEntries(BONE_NAMES.map((name, i) => [name, i])) as Record<BoneName, number>;
  const { hips, neck, head, leftShoulder, rightShoulder, leftUpperLeg, rightUpperLeg } = athlete.bones;
  const mixer = new AnimationMixer(root);
  const actions = new Map<ClipDef, AnimationAction>();
  const playing: AnimationAction[] = [];
  const holdPose = getStillPose(getClip("SV01"), 0);
  const rhythm = getRhythm(options);

  // Mixer chỉ ghi khi giá trị đổi, nên phải trả lại đúng tư thế nó đã ghi trước khi chỉnh tiếp.
  const snapshot = () => ({ rotations: bones.map(({ quaternion }) => quaternion.clone()), hips: hips.position.clone(), lift: 0 });
  const save = (into: ReturnType<typeof snapshot>) => {
    for (let i = 0; i < bones.length; i++) into.rotations[i].copy(bones[i].quaternion);
    into.hips.copy(hips.position);
    into.lift = root.position.y;
  };
  const mixed = snapshot();
  /** Hai tư thế hiển thị gần nhất (chưa tính thở, ngả người, giật mình), để đo vận tốc lúc đổi động tác. */
  let [shown, before] = [snapshot(), snapshot()];
  let shownSeconds = 0;

  const createWorldPose = () => ({
    positions: Object.fromEntries(BONE_NAMES.map((name) => [name, new Vector3()])),
    rotations: Object.fromEntries(BONE_NAMES.map((name) => [name, new Quaternion()])),
  }) as WorldPose;
  /** Tư thế dùng cho luật chơi: khung va chạm, chỗ chạm bóng. Cú giật mình không bao giờ lọt vào đây. */
  const pose = createWorldPose();
  /** Tư thế đang vẽ khi có cú giật mình, chỉ để đầu quay đúng theo thân đã giật. */
  const flinched = createWorldPose();
  const scale = new Vector3();
  const readBones = (into: WorldPose) => {
    root.updateMatrixWorld(true);
    for (let i = 0; i < bones.length; i++) bones[i].matrixWorld.decompose(into.positions[BONE_NAMES[i]], into.rotations[BONE_NAMES[i]], scale);
  };

  readBones(pose);
  const limbs = LIMBS.map(createLimbCollider);
  limbs.forEach((limb) => limb.update(pose, 0));
  const hitboxes = createHitboxes(limbs);

  /** null cho tới lần hiển thị đầu tiên: hình vừa dựng (kể cả dựng lại giữa trận) vào thẳng tư thế hiện tại, không trộn từ tư thế gốc. */
  let lastCut: number | null = null;
  let lastTime = 0;
  let teleports = 0;
  let holdWeight = 0;
  let overlayWeight = 0;
  const overlayPose = Object.fromEntries(SWING_BONES.map((name) => [name, new Quaternion()])) as Record<SwingBone, Quaternion>;
  const getOverlayBone = (name: SwingBone) => overlayPose[name];
  const getShownBone = (name: SwingBone) => athlete.bones[name].quaternion;
  const look = new Quaternion();
  const [wanted, turn, relative] = [new Quaternion(), new Quaternion(), new Quaternion()];
  const [forward, direction, axis] = [new Vector3(), new Vector3(), new Vector3()];

  /** Phần lệch đang tắt dần: mỗi khớp một trục xoay và một đường cong; thêm chậu (vị trí) và độ cao. */
  const offsets = new Float32Array((bones.length + 2) * SLOT);
  const offsetAxes = new Float32Array((bones.length + 1) * 3);
  const [HIPS_SLOT, LIFT_SLOT] = [bones.length * SLOT, (bones.length + 1) * SLOT];
  let liftSign = 1;
  /** Thở, đung đưa và ngả người chỉ có khi đi lại tự do; vào clip toàn thân thì tắt dần theo nhịp chuyển tiếp. */
  let [posture, postureFrom] = [1, 1];
  const flinch = { kind: "body" as FlinchKind, at: -Infinity, left: 0, forward: 0, scale: 1, scaleFrom: 1 };

  const getAction = (def: ClipDef) => {
    let action = actions.get(def);
    if (!action) {
      action = mixer.clipAction(getAnimation(def));
      action.play();
      action.paused = true;
      actions.set(def, action);
    }
    return action;
  };

  const applyLayers = ({ layers, current, rest }: ActorMotion) => {
    for (let i = 0; i < bones.length; i++) bones[i].quaternion.copy(mixed.rotations[i]);
    hips.position.copy(mixed.hips);
    for (let i = 0; i < playing.length; i++) playing[i].setEffectiveWeight(0);
    playing.length = 0;
    for (let i = 0; i < layers.length; i++) {
      const { def, time, weight } = layers[i];
      const action = getAction(def);
      action.setEffectiveWeight(weight);
      // Dáng đứng nghỉ của mỗi người lệch pha nhau, nếu không cả đội nhún cùng một nhịp.
      action.time = !current && def === rest ? (time + rhythm.phase * def.duration) % def.duration : time;
      playing.push(action);
    }
    mixer.update(0);
    save(mixed);
  };

  /** Tay và thân giữ tư thế lấy đà trong khi chân vẫn di chuyển. */
  const applyOverlay = ({ overlay }: ActorMotion, delta: number) => {
    overlayWeight = MathUtils.damp(overlayWeight, overlay ? 1 : 0, 14, delta);
    if (overlay) {
      const base = getStillPose(overlay.def, overlay.time);
      // Lực còn nhẹ thì tay giương nông hơn, nạp thêm lực thì kéo dần ra đủ tầm.
      for (let i = 0; i < SWING_BONES.length; i++) overlayPose[SWING_BONES[i]].copy(base[SWING_BONES[i]]);
      if (overlay.ease) easeSwing(getOverlayBone, overlay.def, overlay.ease);
    }
    if (overlayWeight < 0.01) return;
    for (let i = 0; i < TORSO_BONES.length; i++) athlete.bones[TORSO_BONES[i]].quaternion.slerp(overlayPose[TORSO_BONES[i]], overlayWeight * TORSO_SHARE);
    for (let i = 0; i < ARM_BONES.length; i++) athlete.bones[ARM_BONES[i]].quaternion.slerp(overlayPose[ARM_BONES[i]], overlayWeight);
  };

  /** Đòn đánh nhẹ tay: tay và thân lấy đà nông hơn, vung theo ngắn hơn so với clip. */
  const applyEase = ({ current, ease }: ActorMotion) => {
    if (current && ease) easeSwing(getShownBone, current.def, ease);
  };

  const applyHold = (isHolding: boolean, delta: number) => {
    holdWeight = MathUtils.damp(holdWeight, isHolding ? 1 : 0, 10, delta);
    if (holdWeight < 0.01) return;
    for (let i = 0; i < ARM_BONES.length; i++) athlete.bones[ARM_BONES[i]].quaternion.slerp(holdPose[ARM_BONES[i]], holdWeight);
  };

  /** Ghi lại phần lệch giữa tư thế vừa hiển thị và tư thế mới, kèm vận tốc đo từ hai khung hình gần nhất. */
  const startBlend = (seconds: number) => {
    const rate = shownSeconds > 0 ? 1 / shownSeconds : 0;
    for (let i = 0; i < bones.length; i++) {
      const target = bones[i].quaternion;
      relative.copy(target).invert().multiply(shown.rotations[i]);
      if (relative.w < 0) relative.set(-relative.x, -relative.y, -relative.z, -relative.w);
      const sin = Math.hypot(relative.x, relative.y, relative.z);
      const angle = 2 * Math.atan2(sin, relative.w);
      if (sin < 1e-6) {
        startDecay(offsets, i * SLOT, 0, 0, 0);
        continue;
      }
      const x = relative.x / sin;
      const y = relative.y / sin;
      const z = relative.z / sin;
      offsetAxes[i * 3] = x;
      offsetAxes[i * 3 + 1] = y;
      offsetAxes[i * 3 + 2] = z;
      // Khung hình trước đó lệch bao nhiêu quanh cùng trục ấy.
      relative.copy(target).invert().multiply(before.rotations[i]);
      let earlier = 2 * Math.atan2(relative.x * x + relative.y * y + relative.z * z, relative.w);
      if (earlier > Math.PI) earlier -= 2 * Math.PI;
      else if (earlier < -Math.PI) earlier += 2 * Math.PI;
      startDecay(offsets, i * SLOT, angle, (angle - earlier) * rate, seconds);
    }
    direction.subVectors(shown.hips, hips.position);
    const distance = direction.length();
    if (distance > 1e-6) direction.divideScalar(distance);
    direction.toArray(offsetAxes, bones.length * 3);
    startDecay(offsets, HIPS_SLOT, distance, (distance - forward.subVectors(before.hips, hips.position).dot(direction)) * rate, seconds);
    const lift = shown.lift - root.position.y;
    liftSign = Math.sign(lift) || 1;
    startDecay(offsets, LIFT_SLOT, Math.abs(lift), (Math.abs(lift) - (before.lift - root.position.y) * liftSign) * rate, seconds);
  };

  const applyBlend = (elapsed: number) => {
    for (let i = 0; i < bones.length; i++) {
      const angle = getDecay(offsets, i * SLOT, elapsed);
      if (angle === 0) continue;
      bones[i].quaternion.multiply(turn.setFromAxisAngle(axis.fromArray(offsetAxes, i * 3), angle));
    }
    const distance = getDecay(offsets, HIPS_SLOT, elapsed);
    if (distance !== 0) hips.position.addScaledVector(axis.fromArray(offsetAxes, bones.length * 3), distance);
    root.position.y += getDecay(offsets, LIFT_SLOT, elapsed) * liftSign;
  };

  /** Đổi động tác: tư thế cũ trôi tiếp theo đà rồi nhập vào tư thế mới. Trả về tiến độ chuyển tiếp, 0 tới 1. */
  const blend = ({ cut, cutAt, fade }: ActorMotion, time: number, delta: number) => {
    const isCut = cut !== lastCut;
    const isFirst = lastCut === null;
    lastCut = cut;
    if (isCut) {
      postureFrom = posture;
      flinch.scaleFrom = flinch.scale;
      if (fade > 0 && !isFirst) startBlend(fade);
      else offsets.fill(0);
    }
    const elapsed = Math.max(0, time - cutAt);
    applyBlend(elapsed);
    if (delta > 0) {
      const oldest = before;
      before = shown;
      shown = oldest;
      save(shown);
      shownSeconds = delta;
    }
    return fade > 0 ? smoothstep(elapsed, 0, fade) : 1;
  };

  /** Xoay thêm một khớp quanh trục của khớp cha. */
  const nudge = (name: BoneName, around: Vector3, angle: number) => bones[indexOf[name]].quaternion.premultiply(turn.setFromAxisAngle(around, angle));

  /** Lồng ngực phồng xẹp, vai nhấp nhẹ, thân đung đưa khi đứng. Mỗi người một nhịp riêng. */
  const applyLife = ({ velocity }: ActorMotion, time: number, weight: number) => {
    const { breath, sway, stillBelow } = LIFE;
    const { phase, pace, shift: offset } = rhythm;
    const inhale = Math.sin(time * breath.rate * (0.88 + 0.24 * pace) + phase * 40 + offset) * weight;
    nudge("spine", X, inhale * breath.spine);
    nudge("chest", X, -inhale * breath.chest);
    nudge("neck", X, inhale * breath.head);
    leftShoulder.quaternion.multiply(turn.setFromAxisAngle(Z, inhale * breath.shoulder));
    rightShoulder.quaternion.multiply(turn.setFromAxisAngle(Z, -inhale * breath.shoulder));
    const still = weight * (1 - clamp(velocity.length() / stillBelow, 0, 1));
    if (still <= 0) return;
    const shift = (0.62 * Math.sin(time * sway.rates[0] * (0.85 + 0.3 * pace) + phase * 17 + offset) + 0.38 * Math.sin(time * sway.rates[1] + phase * 53 + offset)) * still;
    nudge("spine", Z, shift * sway.roll);
    nudge("spine", Y, shift * sway.twist);
    nudge("neck", Z, -shift * sway.roll * 0.7);
  };

  /**
   * Ngả người theo gia tốc bằng cách gập quanh trục hai khớp háng: thân đổ tới trước hoặc ngả ra sau,
   * còn hai chân được xoay ngược lại đúng bằng ấy nên bàn chân không rời chỗ. Nghiêng sang bên thì uốn ở lưng.
   */
  const applyLean = ({ lean }: ActorMotion, weight: number) => {
    if (Math.abs(lean.forward) + Math.abs(lean.left) < 1e-4 || weight <= 0) return;
    forward.set(0, 0, 1).applyQuaternion(hips.quaternion);
    const heading = Math.atan2(forward.x, forward.z);
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    const pitch = (lean.forward * cos + lean.left * sin) * weight;
    const roll = (lean.left * cos - lean.forward * sin) * weight;
    hips.quaternion.multiply(turn.setFromAxisAngle(X, pitch));
    turn.setFromAxisAngle(X, -pitch);
    leftUpperLeg.quaternion.premultiply(turn);
    rightUpperLeg.quaternion.premultiply(turn);
    nudge("spine", Z, -roll * 0.6);
    nudge("chest", Z, -roll * 0.4);
    // Đầu ngẩng lại một phần để mắt vẫn nhìn về phía trước.
    nudge("neck", X, -pitch * 0.4);
  };

  /**
   * Trộn thế đứng với dáng chạy theo góc khớp có lúc làm bàn chân lún dưới sàn vài phân: nâng chậu
   * lên đúng phần lún. Clip toàn thân không qua bước này vì tư thế của chúng đã đúng sẵn.
   */
  const keepFeetOnFloor = () => {
    const sunk = FLOOR - Math.min(pose.positions.leftToes.y, pose.positions.rightToes.y);
    if (sunk < 0.002) return false;
    hips.position.y += sunk;
    return true;
  };

  /** Giật mình: chỉ đổi hình ảnh, chạy sau khi khung va chạm đã lấy tư thế của khung hình này. */
  const applyFlinch = (strength: number) => {
    const pitches = FLINCH_PITCH[flinch.kind];
    for (let i = 0; i < pitches.length; i++) nudge(pitches[i][0], X, degToRad(pitches[i][1]) * strength);
    if (flinch.kind !== "body") return;
    // Trục nằm ngang vuông góc với hướng bóng bay: xoay quanh nó thì thân ngả theo hướng bóng đẩy.
    nudge("spine", axis.set(flinch.forward, 0, -flinch.left), BODY_FLINCH.push * strength);
    nudge("neck", Y, -Math.sign(flinch.left || 1) * BODY_FLINCH.turn * strength);
    leftShoulder.quaternion.multiply(turn.setFromAxisAngle(Z, BODY_FLINCH.shrug * strength));
    rightShoulder.quaternion.multiply(turn.setFromAxisAngle(Z, -BODY_FLINCH.shrug * strength));
  };

  /** Góc muốn quay thêm, giữ trong [`low`, `high`]: càng gần giới hạn càng chậm lại chứ không khựng ở giới hạn. */
  const soften = (angle: number, low: number, high: number) => {
    const limit = angle < 0 ? low : high;
    return limit === 0 ? 0 : limit * Math.tanh((LOOK.strength * angle) / limit);
  };

  /**
   * Đầu và cổ quay thêm về phía bóng. Góc đo trong hệ trục đứng thẳng quay theo hướng ngực: hướng đầu sau
   * khi quay nằm trong giới hạn LOOK, còn clip tự đưa đầu ra ngoài giới hạn (ngửa nhìn bóng lúc đập) thì
   * giữ nguyên chứ không kéo về.
   */
  const applyLook = (target: Vector3 | null, delta: number, drawn: WorldPose) => {
    wanted.identity();
    if (target) {
      forward.set(0, 0, 1).applyQuaternion(drawn.rotations.head);
      direction.subVectors(target, drawn.positions.head).normalize();
      // Bóng ở hẳn sau lưng thì thôi nhìn theo.
      const reach = 1 - smoothstep(forward.angleTo(direction), degToRad(100), degToRad(150));
      // Hướng ngực lấy theo trục ngang vai: thân đổ tới trước hay nằm sấp thì trục này vẫn nằm ngang.
      axis.set(1, 0, 0).applyQuaternion(drawn.rotations.chest);
      const heading = Math.atan2(-axis.z, axis.x);
      const chestPitch = Math.asin(clamp(axis.set(0, 0, 1).applyQuaternion(drawn.rotations.chest).y, -1, 1));
      const yaw = wrap(Math.atan2(forward.x, forward.z) - heading);
      const pitch = Math.asin(clamp(forward.y, -1, 1));
      // Bóng gần thẳng trên đỉnh đầu thì hướng ngang của nó vô nghĩa: chỉ ngẩng, không xoay.
      const sideways = wrap(Math.atan2(direction.x, direction.z) - heading - yaw) * smoothstep(Math.hypot(direction.x, direction.z), 0.1, 0.4);
      const turned = yaw + soften(sideways * reach, Math.min(0, -LOOK.side - yaw), Math.max(0, LOOK.side - yaw));
      const highest = Math.min(LOOK.up, chestPitch + LOOK.back);
      const raised = pitch + soften((Math.asin(clamp(direction.y, -1, 1)) - pitch) * reach, Math.min(0, -LOOK.down - pitch), Math.max(0, highest - pitch));
      // Phép xoay đưa hướng đầu của clip tới hướng mới mà không nghiêng đầu.
      wanted.setFromAxisAngle(Y, heading + turned).multiply(turn.setFromAxisAngle(X, pitch - raised)).multiply(turn.setFromAxisAngle(Y, -heading - yaw));
    }
    look.slerp(wanted, 1 - Math.exp(-LOOK.response * delta));
    const neckWorld = turn.identity().slerp(look, LOOK.neck).multiply(drawn.rotations.neck);
    neck.quaternion.copy(drawn.rotations.chest).invert().multiply(neckWorld);
    head.quaternion.copy(neckWorld).invert().multiply(look).multiply(drawn.rotations.head);
    neck.updateMatrixWorld(true);
  };

  return {
    root,
    hitboxes: hitboxes.group,
    colliders: limbs.map(({ collider }) => collider),
    /** Vị trí khớp trong hệ trục sân, ghi đè mỗi khung hình. Không tính cú giật mình. */
    bones: pose.positions,
    /** Số lần nhân vật bị dời chỗ tức thời. */
    get teleports() {
      return teleports;
    },
    /** Tâm bóng ứng với tư thế đang hiển thị, trong hệ trục sân. */
    getTouchPoint: (by: ContactBy) => getContactPoint(pose as SolvedPose, by),
    setDetail: (detail: "near" | "far") => athlete.setDetail(detail),
    setShadow: (cast: boolean) => athlete.setShadow(cast),
    /**
     * Người giật nhẹ khi bóng đập vào: `receive` là hai cẳng tay vừa đệm bóng, `block` là hai bàn tay
     * vừa chắn, `body` là bóng trúng người. `from` là chỗ bóng bay tới, theo hệ trục sân. Chỉ là hình
     * ảnh: khung va chạm, chỗ chạm bóng và nhịp của động tác không đổi.
     */
    flinch(kind: FlinchKind, from: Vector3) {
      const [dx, dz] = [root.position.x - from.x, root.position.z - from.z];
      const [sin, cos] = [Math.sin(root.rotation.y), Math.cos(root.rotation.y)];
      const length = Math.hypot(dx, dz) || 1;
      Object.assign(flinch, { kind, at: lastTime, left: (dx * cos - dz * sin) / length, forward: (dx * sin + dz * cos) / length, scale: 1, scaleFrom: 1 });
    },
    update({ motion, placement, time, delta, lookAt, isHolding }: AthleteFrame) {
      const isTeleported = lastCut === null || (motion.cut !== lastCut && motion.fade === 0);
      if (isTeleported) teleports++;
      const { x, z, yaw } = placement;
      root.position.set(x, getExtraLift(motion), z);
      root.rotation.set(0, yaw, 0);
      applyLayers(motion);
      applyEase(motion);
      // Khi đang diễn một clip toàn thân thì không trộn tay lấy đà nữa.
      if (!motion.current) applyOverlay(motion, delta);
      else overlayWeight = 0;
      applyHold(isHolding, delta);
      const progress = blend(motion, time, delta);

      // Mọi lớp phụ tắt hẳn trước lúc chạm bóng: bộ điều khiển luôn cho chuyển tiếp xong trước thời điểm đó.
      posture = lerp(postureFrom, motion.current ? 0 : 1, progress);
      if (posture > 0) {
        applyLife(motion, time, posture);
        applyLean(motion, posture);
      }
      readBones(pose);
      if (posture > 0 && keepFeetOnFloor()) readBones(pose);
      for (let i = 0; i < limbs.length; i++) limbs[i].update(pose, isTeleported ? 0 : delta);

      if (motion.current) {
        // Vào động tác mới thì cú giật đang dở cũng tắt theo nhịp chuyển tiếp, để tay chạm bóng đúng tư thế của clip.
        if (motion.cutAt > flinch.at) flinch.scale = flinch.scaleFrom * (1 - progress);
        // Bóng trúng người sau lần đổi động tác cuối cùng thì không có chuyển tiếp nào che: tắt theo thời gian còn lại tới lúc chạm.
        const contact = motion.current.def.ball?.contact;
        if (flinch.kind === "body" && contact && motion.current.time < contact.at) flinch.scale = Math.min(flinch.scale, smoothstep(contact.at - motion.current.time, FLINCH.gone, FLINCH.clear));
      }
      const since = time - flinch.at;
      const strength = isTeleported || since >= FLINCH.seconds || since < 0 ? 0 : smoothstep(since, 0, FLINCH.attack) * (1 - smoothstep(since, FLINCH.hold, FLINCH.seconds)) * flinch.scale;
      if (strength > 0) {
        applyFlinch(strength);
        readBones(flinched);
      }
      applyLook(motion.current?.def.ignoresBall ? null : lookAt, delta, strength > 0 ? flinched : pose);
      athlete.update(delta);
      hitboxes.update();
      lastTime = time;
    },
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(root);
      hitboxes.dispose();
      athlete.dispose();
    },
  };
}

export type AthleteView = ReturnType<typeof createAthleteView>;
