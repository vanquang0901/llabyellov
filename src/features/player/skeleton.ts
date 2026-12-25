import { Bone, Vector3 } from "three";

/**
 * Bộ xương humanoid cao khoảng 1,90 m, tư thế gốc là chữ T, mặt nhìn về +Z nên
 * bên trái là +X. Mọi xương có góc xoay gốc bằng 0, để clip dùng lại được cho
 * nhân vật có tỉ lệ khác.
 */
export const REST = {
  hips: [null, [0, 1, 0]],
  spine: ["hips", [0, 0.11, -0.01]],
  chest: ["spine", [0, 0.17, 0]],
  neck: ["chest", [0, 0.3, -0.01]],
  head: ["neck", [0, 0.1, 0.015]],
  leftShoulder: ["chest", [0.035, 0.235, 0]],
  leftUpperArm: ["leftShoulder", [0.155, 0, 0]],
  leftLowerArm: ["leftUpperArm", [0.325, 0, 0]],
  leftHand: ["leftLowerArm", [0.275, 0, 0]],
  leftFingers: ["leftHand", [0.095, 0, 0]],
  rightShoulder: ["chest", [-0.035, 0.235, 0]],
  rightUpperArm: ["rightShoulder", [-0.155, 0, 0]],
  rightLowerArm: ["rightUpperArm", [-0.325, 0, 0]],
  rightHand: ["rightLowerArm", [-0.275, 0, 0]],
  rightFingers: ["rightHand", [-0.095, 0, 0]],
  leftUpperLeg: ["hips", [0.095, 0, 0]],
  leftLowerLeg: ["leftUpperLeg", [0, -0.465, 0]],
  leftFoot: ["leftLowerLeg", [0, -0.46, 0]],
  leftToes: ["leftFoot", [0, -0.05, 0.14]],
  rightUpperLeg: ["hips", [-0.095, 0, 0]],
  rightLowerLeg: ["rightUpperLeg", [0, -0.465, 0]],
  rightFoot: ["rightLowerLeg", [0, -0.46, 0]],
  rightToes: ["rightFoot", [0, -0.05, 0.14]],
} as const satisfies Record<string, readonly [string | null, readonly [number, number, number]]>;

export type BoneName = keyof typeof REST;
export type Side = "left" | "right";

/** Cha luôn đứng trước con. */
export const BONE_NAMES = Object.keys(REST) as BoneName[];
export const SIDES: Side[] = ["left", "right"];

export const getParent = (name: BoneName) => REST[name][0] as BoneName | null;
export const getOffset = (name: BoneName) => new Vector3(...REST[name][1]);

export const ARM = { upper: 0.325, lower: 0.275 };
export const LEG = { upper: 0.465, lower: 0.46 };
/** Cổ chân so với ức bàn chân (khớp ngón) khi bàn chân đặt phẳng. */
export const ANKLE_FROM_BALL = new Vector3(0, 0.05, -0.14);
/** Khớp ngón chân cao hơn mặt đất chừng này khi đứng, tính cả đế giày. */
export const BALL_OF_FOOT_HEIGHT = 0.025;

/** Vị trí khớp trong tư thế gốc, tính từ mặt đất. */
export const REST_POSITIONS = (() => {
  const positions = {} as Record<BoneName, Vector3>;
  for (const name of BONE_NAMES) {
    const parent = getParent(name);
    positions[name] = getOffset(name);
    if (parent) positions[name].add(positions[parent]);
  }
  return positions;
})();

export function createBones() {
  const bones = {} as Record<BoneName, Bone>;
  for (const name of BONE_NAMES) {
    const bone = new Bone();
    bone.name = name;
    bone.position.copy(getOffset(name));
    const parent = getParent(name);
    if (parent) bones[parent].add(bone);
    bones[name] = bone;
  }
  return bones;
}

/**
 * Xương trang trí cho tóc, nối vào xương đầu. Chúng nằm ngoài `BONE_NAMES` nên
 * clip, IK và gameplay không biết tới; lò xo trong `hair-spring.ts` lái chúng.
 * Mỗi xương có vị trí gốc so với xương cha và điểm ngọn so với chính nó.
 */
export const HAIR_REST = {
  hairFringe: ["head", [0, 0.225, 0.09], [0, -0.1, 0.045]],
  hairLockLeft: ["head", [0.15, 0.1, 0.07], [0, -0.16, 0.002]],
  hairLockRight: ["head", [-0.15, 0.1, 0.07], [0, -0.16, 0.002]],
  // Đuôi ngựa buộc cao sau đỉnh đầu, vồng lên rồi buông chếch sang trái tới ngang vai.
  hairTail1: ["head", [0, 0.3, -0.125], [0.04, 0.04, -0.1]],
  hairTail2: ["hairTail1", [0.04, 0.04, -0.1], [0.075, -0.17, -0.04]],
  hairTail3: ["hairTail2", [0.075, -0.17, -0.04], [0.03, -0.3, 0.06]],
} as const satisfies Record<string, readonly [string, readonly [number, number, number], readonly [number, number, number]]>;

export type HairBoneName = keyof typeof HAIR_REST;
/** Mọi xương mà lưới da có thể bám vào: xương gameplay trước, xương tóc sau. */
export type SkinBoneName = BoneName | HairBoneName;

export const HAIR_BONE_NAMES = Object.keys(HAIR_REST) as HairBoneName[];
export const SKIN_BONE_NAMES: SkinBoneName[] = [...BONE_NAMES, ...HAIR_BONE_NAMES];

/** Vị trí gốc và ngọn của xương tóc trong tư thế gốc, tính từ mặt đất. */
export const HAIR_REST_POSITIONS = (() => {
  const positions = {} as Record<HairBoneName, { root: Vector3; tip: Vector3 }>;
  for (const name of HAIR_BONE_NAMES) {
    const [parent, offset, tip] = HAIR_REST[name];
    const root = new Vector3(...offset).add(parent === "head" ? REST_POSITIONS.head : positions[parent].root);
    positions[name] = { root, tip: new Vector3(...tip).add(root) };
  }
  return positions;
})();

export function createHairBones(head: Bone) {
  const bones = {} as Record<HairBoneName, Bone>;
  for (const name of HAIR_BONE_NAMES) {
    const [parent, offset] = HAIR_REST[name];
    const bone = new Bone();
    bone.name = name;
    bone.position.fromArray(offset);
    (parent === "head" ? head : bones[parent]).add(bone);
    bones[name] = bone;
  }
  return bones;
}
