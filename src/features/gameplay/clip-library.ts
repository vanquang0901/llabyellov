import { MathUtils, Vector3, type AnimationClip } from "three";
import { bakeClip } from "@/features/player/bake-clip";
import type { ClipDef, ContactBy } from "@/features/player/clip-types";
import { expand } from "@/features/player/pose";
import { createPoseSolver, getContactPoint, type PoseSolver } from "@/features/player/solve-pose";
import { toCourt, type Placement } from "./placement";

const solvers = new Map<string, PoseSolver>();
const animations = new Map<string, AnimationClip>();

/** Clip chỉ được tính khi dùng tới lần đầu, vì 87 động tác không cần nạp cùng lúc. */
export function getSolver(def: ClipDef): PoseSolver {
  let solver = solvers.get(def.id);
  if (!solver) solvers.set(def.id, (solver = createPoseSolver(def)));
  return solver;
}

export function getAnimation(def: ClipDef): AnimationClip {
  let animation = animations.get(def.id);
  if (!animation) animations.set(def.id, (animation = bakeClip(def)));
  return animation;
}

/** Vị trí gốc nhân vật tại thời điểm `time`, so với lúc bắt đầu clip. */
export const getRootMotion = (def: ClipDef, time: number): Placement => getSolver(def).getRoot(time);

/** Tâm bóng khi chạm bộ phận `by`, trong hệ trục của clip. */
export function getTouchPoint(def: ClipDef, by: ContactBy, time: number): Vector3 {
  return toCourt(getRootMotion(def, time), getContactPoint(getSolver(def).solve(time), by));
}

/** Hướng thân người ở cuối clip. Lao ngang thì nằm vuông góc với hướng ban đầu. */
export function getEndHeading({ keys }: ClipDef): number {
  const yaw = keys.map(([, pose]) => expand(pose).pelvis).filter(Boolean).at(-1)?.[1] ?? 0;
  return MathUtils.degToRad(yaw);
}
