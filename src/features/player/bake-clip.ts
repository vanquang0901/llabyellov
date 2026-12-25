import { AnimationClip, InterpolateLinear, QuaternionKeyframeTrack, VectorKeyframeTrack } from "three";
import type { ClipDef } from "./clip-types";
import { createPoseSolver } from "./solve-pose";
import { BONE_NAMES } from "./skeleton";

const SAMPLE_RATE = 60;

/** Nướng mô tả clip thành AnimationClip chuẩn của three.js, dùng được với AnimationMixer. */
export function bakeClip(def: ClipDef) {
  const { solve } = createPoseSolver(def);
  const count = Math.max(2, Math.round(def.duration * SAMPLE_RATE) + 1);
  const times = Array.from({ length: count }, (_, i) => (i / (count - 1)) * def.duration);
  const poses = times.map(solve);

  const tracks = BONE_NAMES.map((name) => {
    const previous = poses[0].locals[name].clone();
    const values = poses.flatMap(({ locals }) => {
      const rotation = locals[name];
      // Giữ quaternion cùng phía để nội suy theo đường ngắn.
      if (rotation.dot(previous) < 0) rotation.set(-rotation.x, -rotation.y, -rotation.z, -rotation.w);
      previous.copy(rotation);
      return rotation.toArray();
    });
    return new QuaternionKeyframeTrack(`${name}.quaternion`, times, values, InterpolateLinear);
  });
  tracks.push(new VectorKeyframeTrack("hips.position", times, poses.flatMap(({ hips }) => hips.toArray())));
  return new AnimationClip(`${def.id}_${def.name.replace(/[^A-Za-z0-9]+/g, "_")}`, def.duration, tracks);
}
