import { MathUtils, type Vector3 } from "three";
import type { BodyType } from "./look";
import { REST_POSITIONS, type BoneName, type Side } from "./skeleton";
import type { Ring, WeightRule, Weights } from "./skin-builder";

const { smoothstep } = MathUtils;

/**
 * Nam và nữ dùng chung bộ xương và nét vẽ, chỉ khác vài tỉ lệ. Khớp gameplay cố
 * định nên dáng hoạt hình (đầu to, vai hẹp, tay chân mập tròn) đến từ lưới chứ không dời khớp.
 */
export type BodyShape = {
  /** Hệ số bề ngang thân ở ngực, eo và hông. */
  chest: number;
  waist: number;
  hips: number;
  /** Hệ số bán kính tay và chân. */
  arm: number;
  leg: number;
  /** Độ cao gấu quần, mét. */
  shortsHem: number;
  hasLashes: boolean;
  /** Lông mày: bề dài, bề dày, độ chếch (đầu ngoài cao hơn đầu trong) và độ cong, mét. */
  brow: { length: number; thick: number; slant: number; arch: number };
};

export const BODY_SHAPES: Record<BodyType, BodyShape> = {
  male: { chest: 1, waist: 1, hips: 1, arm: 1, leg: 1, shortsHem: 0.795, hasLashes: false, brow: { length: 0.054, thick: 0.02, slant: 0.006, arch: 0.004 } },
  female: { chest: 0.84, waist: 0.8, hips: 0.92, arm: 0.88, leg: 0.9, shortsHem: 0.83, hasLashes: true, brow: { length: 0.05, thick: 0.012, slant: 0.002, arch: 0.008 } },
};

/** Áo dài từ cổ áo xuống gấu ngang hông (mét, tư thế gốc); dưới gấu là cạp quần. Lưới áo và hình vẽ trên texture cùng theo hai mốc này. */
export const JERSEY = { hem: 1.05, top: 1.555 };

export type Detail = "near" | "far";
/** Số mặt quanh mỗi loại ống. Bản xa bỏ ngón tay rời, khối đệm khớp và chi tiết nhỏ trên mặt. */
export type Quality = { limb: number; torso: number; head: number; tuft: number; isFine: boolean };
export const QUALITY: Record<Detail, Quality> = {
  near: { limb: 12, torso: 24, head: 28, tuft: 8, isFine: true },
  far: { limb: 6, torso: 12, head: 14, tuft: 4, isFine: false },
};

/** Trọng số dọc theo chuỗi khớp, hoà mượt trong khoảng `blend` quanh mỗi khớp. */
export function chain(measure: (point: Vector3) => number, bones: BoneName[], joints: [at: number, blend: number][]): WeightRule {
  return (point) => {
    const s = measure(point);
    const passed = joints.map(([at, blend]) => smoothstep(s, at - blend, at + blend));
    return bones.map((bone, i) => {
      const entered = i === 0 ? 1 : passed[i - 1];
      const left = i === bones.length - 1 ? 0 : passed[i];
      return [bone, entered * (1 - left)];
    });
  };
}

export const rigid = (bone: BoneName): WeightRule => () => [[bone, 1]];

/** Lát cắt nằm ngang: `x`, `z` là bán trục, `back` là bán trục phía sau nếu khác phía trước. */
export const level = (y: number, x: number, z: number, cx = 0, cz = 0, back?: number): Ring => ({
  center: [cx, y, cz],
  u: [x, 0, 0],
  v: [0, 0, z],
  back: back === undefined ? undefined : back / z,
});

const { spine, chest } = REST_POSITIONS;
export const spineWeights = chain((p) => p.y, ["hips", "spine", "chest"], [[spine.y, 0.09], [chest.y, 0.09]]);

/** Thân trên: theo cột sống, phần vai nhích theo xương đòn khi giơ tay. */
export const torsoWeights: WeightRule = (point, row) => {
  const side: Side = point.x > 0 ? "left" : "right";
  const pull = smoothstep(Math.abs(point.x), 0.07, 0.17) * smoothstep(point.y, 1.4, 1.52) * 0.75;
  return [...spineWeights(point, row).map(([bone, weight]): Weights[number] => [bone, weight * (1 - pull)]), [`${side}Shoulder`, pull]];
};

/** Bắp tay là khối cứng xoay quanh khớp vai, nên vai không xẹp hay xoắn kẹo khi tay buông, giơ cao hay vặn. */
export function armWeights(side: Side) {
  const at = (name: "LowerArm" | "Hand") => Math.abs(REST_POSITIONS[`${side}${name}`].x);
  return chain((p) => Math.abs(p.x), [`${side}UpperArm`, `${side}LowerArm`, `${side}Hand`], [[at("LowerArm"), 0.04], [at("Hand"), 0.02]]);
}

export function legWeights(side: Side) {
  const at = (name: "UpperLeg" | "LowerLeg" | "Foot") => REST_POSITIONS[`${side}${name}`].y;
  return chain(
    (p) => -p.y,
    ["hips", `${side}UpperLeg`, `${side}LowerLeg`, `${side}Foot`],
    [[-at("UpperLeg") + 0.03, 0.08], [-at("LowerLeg"), 0.05], [-at("Foot") - 0.02, 0.03]],
  );
}
