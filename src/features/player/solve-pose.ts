import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from "three";
import { BALL_CONFIG } from "@/features/ball/ball-config";
import type { ClipDef, ContactBy } from "./clip-types";
import { createCurve, expand, type Pose, type Vec3 } from "./pose";
import {
  ANKLE_FROM_BALL,
  ARM,
  BALL_OF_FOOT_HEIGHT,
  BONE_NAMES,
  getOffset,
  getParent,
  LEG,
  type BoneName,
  type Side,
} from "./skeleton";

const { degToRad, clamp, smoothstep } = MathUtils;
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const GRAVITY = 9.81;
const KNEE_CLEARANCE = 0.06;

export type SolvedPose = {
  /** Vị trí và hướng từng khớp so với gốc nhân vật (đã trừ quãng đường di chuyển). */
  positions: Record<BoneName, Vector3>;
  rotations: Record<BoneName, Quaternion>;
  /** Góc xoay cục bộ để ghi vào AnimationClip. */
  locals: Record<BoneName, Quaternion>;
  hips: Vector3;
  /** Tay chân với không tới đích bao nhiêu mét; khác 0 là tư thế sai. */
  overreach: Record<`${Side}${"Arm" | "Leg"}`, number>;
};

export type RootMotion = { x: number; z: number; yaw: number };

const fromEuler = ([pitch, yaw, roll]: readonly number[], scale = 1) =>
  new Quaternion().setFromEuler(
    new Euler(degToRad(pitch * scale), degToRad(yaw * scale), degToRad(roll * scale), "YXZ"),
  );

/** Hướng xoay đưa cặp trục (d0, h0) trùng với (d1, h1). */
function alignAxes(d0: Vector3, h0: Vector3, d1: Vector3, h1: Vector3) {
  const rest = new Matrix4().makeBasis(d0, h0, new Vector3().crossVectors(d0, h0));
  const target = new Matrix4().makeBasis(d1, h1, new Vector3().crossVectors(d1, h1));
  return new Quaternion().setFromRotationMatrix(target.multiply(rest.transpose()));
}

const perpendicular = (vector: Vector3, axis: Vector3) =>
  vector.clone().addScaledVector(axis, -vector.dot(axis)).normalize();

/** IK hai khớp: trả về hướng đoạn trên, đoạn dưới và trục bản lề. */
function solveLimb(root: Vector3, target: Vector3, pole: Vector3, upper: number, lower: number) {
  const toTarget = target.clone().sub(root);
  const wanted = toTarget.length();
  const reach = clamp(wanted, Math.abs(upper - lower) + 0.02, upper + lower - 0.001);
  const direction = toTarget.normalize();
  const bend = perpendicular(pole, direction);
  const cos = clamp((upper ** 2 + reach ** 2 - lower ** 2) / (2 * upper * reach), -1, 1);
  const upperDirection = direction
    .clone()
    .multiplyScalar(cos)
    .addScaledVector(bend, Math.sqrt(1 - cos ** 2));
  const joint = root.clone().addScaledVector(upperDirection, upper);
  const end = root.clone().addScaledVector(direction, reach);
  return {
    joint,
    upperDirection,
    lowerDirection: end.clone().sub(joint).normalize(),
    hinge: new Vector3().crossVectors(direction, bend).normalize(),
    overreach: Math.max(0, wanted - reach),
  };
}

/** Chân sát sàn thì mở gối dần ra ngoài, vừa đủ để gối không chìm xuống sàn. */
function solveLeg(hip: Vector3, ankle: Vector3, forward: Vector3, outward: Vector3) {
  const solveWith = (open: number) =>
    solveLimb(hip, ankle, forward.clone().lerp(outward, open), LEG.upper, LEG.lower);
  const natural = solveWith(0);
  if (natural.joint.y >= KNEE_CLEARANCE) return natural;
  let [low, high] = [0, 1];
  for (let i = 0; i < 10; i++) {
    const middle = (low + high) / 2;
    if (solveWith(middle).joint.y >= KNEE_CLEARANCE) high = middle;
    else low = middle;
  }
  return solveWith(high);
}

/**
 * Khuỷu tự nhiên: chĩa xuống và ra sau khi tay thấp, ra trước và ra ngoài khi tay giơ cao, lên trên và ra
 * sau khi tay vung ra sau lưng. Thiếu hướng thứ ba thì tay vung ra sau đi ngang đúng hướng khuỷu của tay
 * thấp; ở đó IK không còn biết khuỷu gập về phía nào và cả cánh tay lật quanh trục của nó trong một khung hình.
 */
function getDefaultElbow([out, up, forward]: Vec3): number[] {
  const length = Math.hypot(out, up, forward) || 1;
  const raised = smoothstep(up / length, 0, 0.85);
  const behind = smoothstep(-forward / length, 0, 0.7);
  const mix = (low: number, high: number, back: number) => {
    const lowered = low + (back - low) * behind;
    return lowered + (high - lowered) * raised;
  };
  return [mix(0.4, 0.75, 0.45), mix(-0.75, -0.15, 0.35), mix(-0.45, 0.6, -0.8)];
}

function getTwist(rotation: Quaternion, axis: Vector3) {
  const projected = rotation.x * axis.x + rotation.y * axis.y + rotation.z * axis.z;
  const angle = 2 * Math.atan2(projected, rotation.w);
  return angle > Math.PI ? angle - 2 * Math.PI : angle < -Math.PI ? angle + 2 * Math.PI : angle;
}

const FOREARM = { share: 0.6, limit: (2 * Math.PI) / 3 };

/**
 * Phần góc vặn cổ tay mà cẳng tay gánh. Quá `limit` thì giảm dần về 0 ở nửa vòng: góc vặn đổi dấu
 * tại đó, nếu vẫn chia đều thì cẳng tay lật ngược hơn nửa vòng chỉ trong một khung hình.
 */
function shareTwist(twist: number) {
  const size = Math.abs(twist);
  const { share, limit } = FOREARM;
  return size <= limit ? twist * share : Math.sign(twist) * share * limit * ((Math.PI - size) / (Math.PI - limit));
}

/** Biến mô tả clip thành hàm lấy tư thế bộ xương tại thời điểm bất kỳ. */
export function createPoseSolver(def: Pick<ClipDef, "keys" | "travel" | "turn" | "jumps">) {
  const channels: Record<string, { time: number; value: number[] }[]> = {};
  const push = (name: string, time: number, value: number | readonly number[]) =>
    (channels[name] ??= []).push({ time, value: typeof value === "number" ? [value] : [...value] });

  const poses = def.keys.map(([time, input]) => ({ time, pose: expand(input) }));
  const usesElbow = { L: false, R: false };
  for (const { pose } of poses) for (const s of ["L", "R"] as const) if (pose[`elbow${s}`]) usesElbow[s] = true;

  const travelCurve = createCurve((def.travel ?? [[0, 0, 0]]).map(([time, x, z]) => ({ time, value: [x, z] })));
  const turnCurve = createCurve((def.turn ?? [[0, 0]]).map(([time, degrees]) => ({ time, value: [degrees] })));
  const getRoot = (time: number): RootMotion => {
    const [x, z] = travelCurve(time);
    return { x, z, yaw: degToRad(turnCurve(time)[0]) };
  };

  for (const { time, pose } of poses) {
    for (const [name, value] of Object.entries(pose)) {
      if (!/^(hand|foot|plant|toe)/.test(name)) push(name, time, value);
    }
    // Bàn chân luôn lưu theo hệ trục clip để đứng yên khi người di chuyển.
    const root = getRoot(time);
    for (const [s, sign] of [["L", 1], ["R", -1]] as const) {
      const planted = pose[`plant${s}`];
      const relative = pose[`foot${s}`];
      const toe = pose[`toe${s}`];
      if (planted) {
        push(`foot${s}`, time, planted);
      } else if (relative) {
        const point = new Vector3(...relative).applyAxisAngle(Y, root.yaw);
        push(`foot${s}`, time, [point.x + root.x, point.y, point.z + root.z]);
      }
      if (toe !== undefined) push(`toe${s}`, time, planted ? toe : toe + turnCurve(time)[0] * sign);
    }
    for (const s of ["L", "R"] as const) {
      const arm = pose[`arm${s}`];
      if (usesElbow[s] && arm && !pose[`elbow${s}`]) push(`elbow${s}`, time, getDefaultElbow(arm));
    }
  }

  const getLift = (time: number) => {
    for (const { takeoff, land } of def.jumps ?? []) {
      if (time > takeoff && time < land) return (GRAVITY / 2) * (time - takeoff) * (land - time);
    }
    return 0;
  };

  /** Điểm trong hệ trục clip đổi sang hệ gốc nhân vật. */
  const toRoot = (point: Vector3, { x, z, yaw }: RootMotion) => {
    point.x -= x;
    point.z -= z;
    return point.applyAxisAngle(Y, -yaw);
  };

  /**
   * Khung chính nào đặt tay theo mặt đất (`hand`) thì hai kênh đất và vai cùng
   * được điền, kênh `ground` cho biết đang bám theo kênh nào.
   */
  let curves = Object.fromEntries(Object.entries(channels).map(([name, keys]) => [name, createCurve(keys)]));
  const usesGround = poses.some(({ pose }) => pose.handL ?? pose.handR);
  if (usesGround) {
    for (const [s, side, sign] of [["L", "left", 1], ["R", "right", -1]] as const) {
      if (!poses.some(({ pose }) => pose[`hand${s}`])) continue;
      for (const { time, pose } of poses) {
        const planted = pose[`hand${s}`];
        const offset = pose[`arm${s}`];
        if (!planted && !offset) continue;
        const torso = solveTorso(time);
        const shoulder = torso.positions[`${side}UpperArm`];
        const heading = new Quaternion().setFromAxisAngle(Y, torso.heading);
        const root = getRoot(time);
        if (planted) {
          const local = toRoot(new Vector3(...planted), root).sub(shoulder).applyQuaternion(heading.clone().invert());
          push(`arm${s}`, time, [local.x * sign, local.y, local.z]);
          push(`ground${s}`, time, planted);
          push(`isGround${s}`, time, 1);
        } else if (offset) {
          const point = new Vector3(offset[0] * sign, offset[1], offset[2]).applyQuaternion(heading).add(shoulder);
          point.applyAxisAngle(Y, root.yaw);
          push(`ground${s}`, time, [point.x + root.x, point.y, point.z + root.z]);
          push(`isGround${s}`, time, 0);
        }
      }
    }
    curves = Object.fromEntries(Object.entries(channels).map(([name, keys]) => [name, createCurve(keys)]));
  }

  function get(name: keyof Pose | `ground${"L" | "R"}` | `isGround${"L" | "R"}`, time: number, fallback: number[]) {
    return curves[name]?.(time) ?? fallback;
  }

  function solveTorso(time: number) {
    const positions = {} as Record<BoneName, Vector3>;
    const rotations = {} as Record<BoneName, Quaternion>;
    const attach = (name: BoneName, local: Quaternion) => {
      const parent = getParent(name) as BoneName;
      positions[name] = getOffset(name).applyQuaternion(rotations[parent]).add(positions[parent]);
      rotations[name] = rotations[parent].clone().multiply(local);
    };

    const [x, y, z] = get("hips", time, [0, 0.985, 0]);
    const pelvis = get("pelvis", time, [0, 0, 0]);
    const spine = get("spine", time, [0, 0, 0]);
    positions.hips = new Vector3(x, y + getLift(time), z);
    rotations.hips = fromEuler(pelvis);
    attach("spine", fromEuler(spine, 0.45));
    attach("chest", fromEuler(spine, 0.55));

    const desiredHead = fromEuler(get("head", time, [0, 0, 0]));
    const relative = rotations.chest.clone().invert().multiply(desiredHead);
    const angle = 2 * Math.acos(clamp(Math.abs(relative.w), 0, 1));
    const limited = new Quaternion().slerp(relative, Math.min(1, degToRad(80) / Math.max(angle, 1e-6)));
    const neck = new Quaternion().slerp(limited, 0.45);
    attach("neck", neck);
    attach("head", neck.clone().invert().multiply(limited));

    for (const side of ["left", "right"] as const) {
      attach(`${side}Shoulder`, new Quaternion());
      attach(`${side}UpperArm`, new Quaternion());
    }
    return { positions, rotations, attach, heading: degToRad(pelvis[1] + spine[1]) };
  }

  function solve(time: number): SolvedPose {
    const { positions, rotations, attach, heading } = solveTorso(time);
    const root = getRoot(time);
    const lift = getLift(time);
    const facing = new Quaternion().setFromAxisAngle(Y, heading);
    const overreach = { leftArm: 0, rightArm: 0, leftLeg: 0, rightLeg: 0 };

    for (const [s, side, sign] of [["L", "left", 1], ["R", "right", -1]] as const) {
      const toWorld = ([out, up, forward]: number[]) => new Vector3(out * sign, up, forward).applyQuaternion(facing);

      const offset = get(`arm${s}`, time, [0.1, -0.56, 0.06]);
      const target = toWorld(offset).add(positions[`${side}UpperArm`]);
      const [ground] = get(`isGround${s}`, time, [0]);
      if (ground > 0) {
        const planted = toRoot(new Vector3(...(get(`ground${s}`, time, [0, 0, 0]) as [number, number, number])), root);
        target.lerp(planted, ground);
      }
      target.y = Math.max(target.y, 0.045);

      // Giơ tay thì xương đòn nâng theo, vươn tới trước thì vai đưa ra trước.
      const inChest = target.clone().sub(positions[`${side}UpperArm`]).normalize().applyQuaternion(rotations.chest.clone().invert());
      const raise = smoothstep(inChest.y, -0.25, 1) * degToRad(26);
      const protract = Math.max(0, inChest.z) * degToRad(14);
      const clavicle = new Quaternion().setFromAxisAngle(Z, raise * sign);
      clavicle.premultiply(new Quaternion().setFromAxisAngle(Y, -protract * sign));
      attach(`${side}Shoulder`, clavicle);
      attach(`${side}UpperArm`, new Quaternion());

      const pole = toWorld(get(`elbow${s}`, time, getDefaultElbow(offset as unknown as Vec3)));
      const arm = solveLimb(positions[`${side}UpperArm`], target, pole, ARM.upper, ARM.lower);
      overreach[`${side}Arm`] = arm.overreach;
      const restArm = X.clone().multiplyScalar(sign);
      const restHinge = new Vector3().crossVectors(restArm, Z.clone().negate());
      rotations[`${side}UpperArm`] = alignAxes(restArm, restHinge, arm.upperDirection, arm.hinge);
      attach(`${side}LowerArm`, new Quaternion());
      rotations[`${side}LowerArm`] = alignAxes(restArm, restHinge, arm.lowerDirection, arm.hinge);
      attach(`${side}Hand`, new Quaternion());

      // Lòng bàn tay quay về hướng mong muốn, rồi gập cổ tay quanh trục ngang bàn tay.
      const palm = perpendicular(toWorld(get(`palm${s}`, time, [-1, 0, 0])), arm.lowerDirection);
      const hand = alignAxes(restArm, Y.clone().negate(), arm.lowerDirection, palm);
      const [flex] = get(`flex${s}`, time, [0]);
      hand.premultiply(
        new Quaternion().setFromAxisAngle(new Vector3().crossVectors(arm.lowerDirection, palm), degToRad(flex)),
      );
      // Cẳng tay chia bớt góc vặn để da cổ tay không bị xoắn.
      const lowerArm = rotations[`${side}LowerArm`];
      const twist = getTwist(lowerArm.clone().invert().multiply(hand), restArm);
      lowerArm.multiply(new Quaternion().setFromAxisAngle(restArm, shareTwist(twist)));
      rotations[`${side}Hand`] = hand;
      const [curl] = get(`curl${s}`, time, [20]);
      attach(`${side}Fingers`, new Quaternion().setFromAxisAngle(Z, -degToRad(curl) * sign));

      const [footX, footUp, footZ] = get(`foot${s}`, time, [0.11 * sign, 0, 0.12]);
      const [heel] = get(`heel${s}`, time, [0]);
      const [toe] = get(`toe${s}`, time, [8]);
      const ballOfFoot = toRoot(new Vector3(footX, footUp + BALL_OF_FOOT_HEIGHT + lift, footZ), root);
      const foot = new Quaternion().setFromAxisAngle(Y, degToRad(toe) * sign - root.yaw);
      foot.multiply(new Quaternion().setFromAxisAngle(X, degToRad(heel)));
      const ankle = ANKLE_FROM_BALL.clone().applyQuaternion(foot).add(ballOfFoot);

      attach(`${side}UpperLeg`, new Quaternion());
      const [knee] = get(`knee${s}`, time, [8]);
      const forward = new Vector3(Math.sin(degToRad(knee)) * sign, 0, Math.cos(degToRad(knee))).applyQuaternion(rotations.hips);
      const outward = new Vector3(sign, 0, 0).applyQuaternion(rotations.hips).setY(0.8).normalize();
      const leg = solveLeg(positions[`${side}UpperLeg`], ankle, forward, outward);
      overreach[`${side}Leg`] = leg.overreach;
      const restLeg = Y.clone().negate();
      const kneeHinge = new Vector3().crossVectors(restLeg, Z);
      rotations[`${side}UpperLeg`] = alignAxes(restLeg, kneeHinge, leg.upperDirection, leg.hinge);
      attach(`${side}LowerLeg`, new Quaternion());
      rotations[`${side}LowerLeg`] = alignAxes(restLeg, kneeHinge, leg.lowerDirection, leg.hinge);
      attach(`${side}Foot`, new Quaternion());
      rotations[`${side}Foot`] = foot;
      const isPushing = heel > 0 && heel < 75 ? 1 - smoothstep(footUp, 0.01, 0.08) : 0;
      attach(`${side}Toes`, new Quaternion().setFromAxisAngle(X, -degToRad(Math.min(heel, 50)) * isPushing));
    }

    const locals = {} as Record<BoneName, Quaternion>;
    for (const name of BONE_NAMES) {
      const parent = getParent(name);
      locals[name] = parent ? rotations[parent].clone().invert().multiply(rotations[name]) : rotations[name].clone();
    }
    return { positions, rotations, locals, hips: positions.hips, overreach };
  }

  return { solve, getRoot, getLift };
}

export type PoseSolver = ReturnType<typeof createPoseSolver>;

const PALM_CENTER = 0.085;
const FINGER_CENTER = 0.15;
const { radius } = BALL_CONFIG;

function getPalm({ positions, rotations }: SolvedPose, side: Side, along = PALM_CENTER) {
  const rotation = rotations[`${side}Hand`];
  const sign = side === "left" ? 1 : -1;
  const normal = new Vector3(0, -1, 0).applyQuaternion(rotation);
  const center = new Vector3(along * sign, 0, 0).applyQuaternion(rotation).add(positions[`${side}Hand`]);
  return { center, normal };
}

/** Tâm quả bóng khi chạm bộ phận `by`, so với gốc nhân vật. */
export function getContactPoint(pose: SolvedPose, by: ContactBy): Vector3 {
  if (by === "palms") {
    const [left, right] = [getPalm(pose, "left"), getPalm(pose, "right")];
    const normal = left.normal.clone().add(right.normal).normalize();
    const half = left.center.distanceTo(right.center) / 2;
    const height = Math.sqrt(Math.max(0.0004, (radius + 0.015) ** 2 - half ** 2));
    return left.center.lerp(right.center, 0.5).addScaledVector(normal, height);
  }
  if (by === "forearms") {
    const { positions } = pose;
    const along = (side: Side) => positions[`${side}LowerArm`].clone().lerp(positions[`${side}Hand`], 0.72);
    const middle = along("left").lerp(along("right"), 0.5);
    const direction = positions.leftHand.clone().add(positions.rightHand)
      .sub(positions.leftLowerArm).sub(positions.rightLowerArm).normalize();
    return middle.addScaledVector(perpendicular(Y, direction), radius + 0.045);
  }
  if (by === "rightHandBack") {
    const { center, normal } = getPalm(pose, "right");
    return center.addScaledVector(normal, -(radius + 0.02));
  }
  const side = by.startsWith("left") ? "left" : "right";
  const { center, normal } = getPalm(pose, side, by.endsWith("Fingers") ? FINGER_CENTER : PALM_CENTER);
  return center.addScaledVector(normal, radius + 0.015);
}

