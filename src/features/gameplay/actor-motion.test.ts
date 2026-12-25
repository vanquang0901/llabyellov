import type { Quaternion } from "three";
import { describe, expect, it } from "vitest";
import { FIXED_STEP } from "@/features/ball/ball-simulation";
import { getClip } from "@/features/player/clips";
import { BONE_NAMES } from "@/features/player/skeleton";
import { ActorMotion, GAITS, getGaitWeights, type Reaction } from "./actor-motion";
import { getSolver } from "./clip-library";
import { FACING_NET } from "./placement";

/** Mặt quay về lưới: tiến là -x, sang trái là +z. */
const steerBody = (motion: ActorMotion, left: number, forward: number) => motion.steer(-forward, left);

function createMotion(x = 9) {
  const motion = new ActorMotion();
  motion.moveTo({ x, z: 0, yaw: FACING_NET });
  return motion;
}

/** Chạy mô phỏng từ `from` tới `to` giây; `script` chạy trước mỗi nhịp vật lý. */
function drive(motion: ActorMotion, from: number, to: number, script?: (time: number) => void, each?: (time: number) => void) {
  for (let tick = Math.round(from / FIXED_STEP); tick * FIXED_STEP < to - 1e-9; tick++) {
    const time = tick * FIXED_STEP;
    script?.(time);
    motion.update(time, FIXED_STEP);
    each?.(time);
  }
}

const share = (motion: ActorMotion, id: string) => motion.layers.find(({ def }) => def.id === id)?.weight ?? 0;

/** Số nhịp vật lý trong một khung hình 60 Hz. */
const FRAME = 4;

/**
 * Chạy tới `to` giây và trả về thay đổi lớn nhất của tỉ lệ một dáng giữa hai khung hình 60 Hz liền nhau.
 * Tỉ lệ đổi nhiều trong một khung hình là tư thế bật sang dáng khác chứ không trôi sang.
 */
function getBiggestBlendStep(motion: ActorMotion, from: number, to: number, script: (time: number) => void) {
  let shown = new Map(motion.layers.map(({ def, weight }) => [def.id, weight]));
  let [biggest, tick] = [0, 0];
  drive(motion, from, to, script, () => {
    if (++tick % FRAME !== 0) return;
    const now = new Map<string, number>();
    for (const { def, weight } of motion.layers) now.set(def.id, (now.get(def.id) ?? 0) + weight);
    for (const id of new Set([...shown.keys(), ...now.keys()])) biggest = Math.max(biggest, Math.abs((now.get(id) ?? 0) - (shown.get(id) ?? 0)));
    shown = now;
  });
  return biggest;
}

const ARM_JOINTS = BONE_NAMES.filter((name) => /(Shoulder|UpperArm|LowerArm|Hand)$/.test(name));

/** Tư thế các khớp tay sau khi trộn các dáng đang diễn, theo đúng cách bộ trộn hoạt ảnh cộng dồn trọng số. */
function blendArms(motion: ActorMotion) {
  const pose: Quaternion[] = [];
  let total = 0;
  for (const { def, time, weight } of motion.layers) {
    const { locals } = getSolver(def).solve(time);
    ARM_JOINTS.forEach((bone, i) => {
      if (total === 0) pose[i] = locals[bone].clone();
      else pose[i].slerp(locals[bone], weight / (total + weight));
    });
    total += weight;
  }
  return pose;
}

/** Chạy tới `to` giây và trả về tốc độ góc lớn nhất (rad/s) của các khớp tay đã trộn giữa hai khung hình 60 Hz liền nhau. */
function getFastestBlendedArm(motion: ActorMotion, from: number, to: number, script: (time: number) => void) {
  let previous = blendArms(motion);
  let [fastest, tick] = [0, 0];
  drive(motion, from, to, script, () => {
    if (++tick % FRAME !== 0) return;
    const pose = blendArms(motion);
    for (let i = 0; i < pose.length; i++) fastest = Math.max(fastest, previous[i].angleTo(pose[i]) * 60);
    previous = pose;
  });
  return fastest;
}

function namedWeights(left: number, forward: number, stroll = 0) {
  const weights = getGaitWeights(left, forward, stroll);
  const named: Record<string, number> = {};
  if (weights[0] > 1e-6) named.idle = weights[0];
  GAITS.forEach(({ def }, i) => {
    if (weights[i + 1] > 1e-6) named[def.id] = (named[def.id] ?? 0) + weights[i + 1];
  });
  return named;
}

describe("chọn dáng di chuyển theo vận tốc", () => {
  it("trọng số luôn cộng lại bằng 1", () => {
    for (let left = -7; left <= 7; left += 0.7) {
      for (let forward = -7; forward <= 7; forward += 0.7) {
        for (const stroll of [0, 0.5, 1]) {
          const weights = getGaitWeights(left, forward, stroll);
          expect(weights.reduce((sum, weight) => sum + weight, 0), `${left}, ${forward}`).toBeCloseTo(1, 6);
          for (const weight of weights) expect(weight).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it("đúng tốc độ mẫu của một dáng thì chỉ dùng dáng đó", () => {
    expect(namedWeights(0, 0)).toEqual({ idle: 1 });
    for (const id of ["A05", "A19", "A20", "A21", "A22", "A23", "A07", "A08", "A06"]) {
      const [left, forward] = getClip(id).velocity!;
      const named = namedWeights(left, forward);
      expect(Object.keys(named), id).toEqual([id]);
      expect(named[id]).toBeCloseTo(1, 6);
    }
  });

  it("chạy nước rút chỉ xuất hiện khi vượt tốc độ chạy thường, kể cả lúc chạy chéo", () => {
    expect(Object.keys(namedWeights(0, 5.7)).sort()).toEqual(["A05", "A19"]);
    expect(namedWeights(0, 4).A19).toBeUndefined();
    const [left, forward] = getClip("A20").velocity!;
    expect(namedWeights(left * 0.9, forward * 0.9).A19).toBeUndefined();
  });

  it("dáng đi bộ chỉ được dùng khi cho phép", () => {
    const [, pace] = getClip("A03").velocity!;
    expect(namedWeights(0, pace, 1)).toEqual({ A03: expect.closeTo(1, 6) });
    expect(namedWeights(0, pace, 0).A03).toBeUndefined();
    expect(namedWeights(0, pace, 0).idle).toBeGreaterThan(0.5);
  });

  it("sải chân khớp với tốc độ trên sàn ở mọi tỉ lệ trộn", () => {
    const cases: [number, number][] = [[0, 1.4], [0, 2.2], [0, 3.3], [0, 5], [0, 5.7], [0, 6.4], [2.2, 0], [3, 0], [4, 0], [-3, 0], [0, -1.8], [0, -3], [2, 3], [3, 3], [-2.5, 3.5], [2.5, -2], [-2, -2.5]];
    for (const [left, forward] of cases) {
      const motion = new ActorMotion();
      // Xuất phát ở phía đối diện hướng chạy để không bị mép sân chặn.
      motion.moveTo({ x: forward > 0 ? 11.5 : forward < 0 ? 1 : 6, z: -6 * Math.sign(left), yaw: FACING_NET });
      const phases = new Map<string, number>();
      let [strideLeft, strideForward, samples] = [0, 0, 0];
      drive(motion, 0, 0.9, () => steerBody(motion, left, forward), (time) => {
        // Chỉ đo khi đã tới tốc độ.
        if (time < 0.62) return;
        if (phases.size) samples++;
        for (const { def, time: at, weight } of motion.layers) {
          if (!def.velocity) continue;
          const phase = at / def.duration;
          const last = phases.get(def.id);
          phases.set(def.id, phase);
          if (last === undefined) continue;
          const step = ((((phase - last) % 1) + 1.5) % 1) - 0.5;
          strideLeft += weight * def.velocity[0] * def.duration * step;
          strideForward += weight * def.velocity[1] * def.duration * step;
        }
      });
      const seconds = samples * FIXED_STEP;
      expect(Math.hypot(motion.velocity.z - left, -motion.velocity.x - forward), `tới tốc độ ${left}, ${forward}`).toBeLessThan(0.1);
      // Quãng chân đi được trong mỗi giây bằng đúng vận tốc thân người, sai không quá 4%.
      const error = Math.hypot(strideLeft / seconds - left, strideForward / seconds - forward);
      expect(error / Math.hypot(left, forward), `${left}, ${forward}`).toBeLessThan(0.04);
    }
  });
});

describe("trạng thái di chuyển", () => {
  it("chạy nước rút có dáng riêng, chạy thường thì không", () => {
    const sprinter = createMotion(11.5);
    drive(sprinter, 0, 1.2, () => steerBody(sprinter, 0, 6.4));
    expect(share(sprinter, "A19")).toBeGreaterThan(0.95);
    const runner = createMotion(11.5);
    drive(runner, 0, 1.2, () => steerBody(runner, 0, 5));
    expect(share(runner, "A05")).toBeGreaterThan(0.95);
    expect(share(runner, "A19")).toBe(0);
  });

  it("xuất phát thì đổ người tới trước và giữ thấp, chạy đều thì thẳng lại, hãm đà thì ngả ra sau", () => {
    const motion = createMotion(11.5);
    let [startLean, walkShare, brakeLean] = [0, 0, 0];
    drive(motion, 0, 2.2, (time) => steerBody(motion, 0, time < 1.2 ? 5 : 0), (time) => {
      if (time < 0.3) [startLean, walkShare] = [Math.max(startLean, motion.lean.forward), Math.max(walkShare, share(motion, "A03"))];
      if (time > 1.2 && time < 1.5) brakeLean = Math.min(brakeLean, motion.lean.forward);
      if (time > 1.0 && time < 1.2) expect(Math.abs(motion.lean.forward)).toBeLessThan(0.03);
    });
    expect(startLean).toBeGreaterThan(0.15);
    expect(walkShare).toBeLessThan(0.05);
    expect(brakeLean).toBeLessThan(-0.1);
    expect(Math.abs(motion.lean.forward)).toBeLessThan(0.01);
    expect(motion.layers.filter(({ weight }) => weight > 0.01).map(({ def }) => def.id)).toEqual([motion.rest.id]);
  });

  it("chạy ngang thì người nghiêng vào hướng tăng tốc", () => {
    const motion = createMotion(6);
    let lean = 0;
    drive(motion, 0, 0.3, () => steerBody(motion, 4, 0), () => (lean = Math.max(lean, motion.lean.left)));
    expect(lean).toBeGreaterThan(0.1);
  });

  it("đi đều ở tốc độ thấp thì dùng dáng đi bộ, không trộn thế đứng với dáng chạy", () => {
    const motion = createMotion(11.5);
    drive(motion, 0, 2, () => steerBody(motion, 0, 2.2));
    expect(share(motion, motion.rest.id)).toBeLessThan(0.01);
    expect(share(motion, "A03")).toBeGreaterThan(0.5);
  });

  it("bước đầu tiên bắt đầu ngay lúc một chân sắp chạm đất", () => {
    const motion = createMotion(11.5);
    drive(motion, 0, 0.1);
    drive(motion, 0.1, 0.1 + 3 * FIXED_STEP, () => steerBody(motion, 0, 5));
    const run = motion.layers.find(({ def }) => def.id === "A05")!;
    const phase = run.time / run.def.duration;
    expect(Math.min(Math.abs(phase - 0.85), Math.abs(phase - 0.35))).toBeLessThan(0.03);
  });

  it.each([["trái", 1, 0.5], ["phải", -1, 0]] as const)("cắt hướng sang %s thì chân phía ngoài đang trụ", (_name, side, stanceStart) => {
    const motion = createMotion(11.5);
    drive(motion, 0, 0.9, () => steerBody(motion, 0, 5));
    const cutsBefore = motion.cut;
    let phaseAtCut: number | null = null;
    drive(motion, 0.9, 1.3, () => steerBody(motion, 4 * side, 0), () => {
      if (phaseAtCut !== null || motion.cut === cutsBefore) return;
      const run = motion.layers.find(({ def }) => def.id === "A05")!;
      phaseAtCut = run.time / run.def.duration;
    });
    expect(phaseAtCut, "có chuyển tiếp lúc cắt hướng").not.toBeNull();
    expect(motion.fade).toBeGreaterThan(0);
    // Chân trái trụ từ pha 0, chân phải từ pha 0,5; thời gian trụ chung của mọi dáng là 0,26 chu kỳ.
    const into = (((phaseAtCut! - stanceStart) % 1) + 1) % 1;
    expect(into).toBeLessThan(0.26);
  });

  it("chạy nước rút mà đổi hướng thì giữ nguyên nhịp chân, không nhảy pha", () => {
    const motion = createMotion(11.5);
    drive(motion, 0, 0.9, () => steerBody(motion, 0, 6.4));
    const cutsBefore = motion.cut;
    let [last, jump] = [motion.layers.find(({ def }) => def.id === "A19")!.time, 0];
    drive(motion, 0.9, 1.3, () => steerBody(motion, 6.4, 0), () => {
      const sprint = motion.layers.find(({ def }) => def.id === "A19");
      if (!sprint) return;
      const step = (((sprint.time - last) / sprint.def.duration) % 1 + 1) % 1;
      [last, jump] = [sprint.time, Math.max(jump, Math.min(step, 1 - step))];
    });
    expect(motion.cut).toBe(cutsBefore);
    // Một nhịp vật lý ở nhịp chân nhanh nhất chỉ đi được 0,011 chu kỳ.
    expect(jump).toBeLessThan(0.02);
  });

  it.each([
    ["đang chạy ngang mà đổi chiều", [4, 0], [-4, 0], 0.3],
    ["đang chạy tới mà lùi lại", [0, 5], [0, -3], 0.25],
    ["đang chạy ngang mà dừng", [4, 0], [0, 0], 0.2],
    ["đang chạy tới mà dừng", [0, 5], [0, 0], 0.1],
  ] as const)("%s thì dáng chạy trôi dần, không sụp về thế đứng trong vài khung hình", (_name, before, after, limit) => {
    for (const hold of [1.2, 1.3, 1.4]) {
      const motion = new ActorMotion();
      motion.moveTo({ x: 9, z: -3, yaw: FACING_NET });
      drive(motion, 0, hold, () => steerBody(motion, before[0], before[1]));
      const cutsBefore = motion.cut;
      const step = getBiggestBlendStep(motion, hold, hold + 0.5, () => steerBody(motion, after[0], after[1]));
      expect(step, `giữ ${hold} giây`).toBeLessThan(limit);
      expect(motion.cut, "không cần chuyển tiếp nào che").toBe(cutsBefore);
    }
  });

  // Thả nút chạy nước rút thì người quay lại nhìn lưới trong lúc còn đà, tỉ lệ các dáng chạy đổi tới 60 % trong
  // một khung hình. Tay vung ra sau của các dáng ấy phải gập khuỷu cùng một phía thì tư thế trộn mới không lật.
  it.each([["sang trái", 0, 6.4], ["lùi về", 6.4, 0]] as const)("đang chạy nước rút %s mà dừng thì tay không lật trong một khung hình", (_name, x, z) => {
    for (let stride = 0; stride < 12; stride++) {
      const hold = 0.9 + stride / 24;
      const motion = new ActorMotion();
      motion.moveTo({ x: x > 0 ? 1 : 6, z: z > 0 ? -6 : 0, yaw: FACING_NET });
      drive(motion, 0, hold, () => {
        motion.steer(x, z);
        motion.facing = motion.velocity.lengthSq() > 1 ? Math.atan2(motion.velocity.x, motion.velocity.z) : FACING_NET;
      });
      const speed = getFastestBlendedArm(motion, hold, hold + 0.6, () => {
        motion.steer(0, 0);
        motion.facing = FACING_NET;
      });
      expect(speed, `giữ ${hold.toFixed(2)} giây`).toBeLessThan(38);
    }
  });

  it("đang đi bộ đều mà dừng thì rời dáng đi bộ từ từ", () => {
    const [, pace] = getClip("A03").velocity!;
    const motion = createMotion(11.5);
    drive(motion, 0, 2, () => steerBody(motion, 0, pace));
    expect(share(motion, "A03")).toBeGreaterThan(0.95);
    expect(getBiggestBlendStep(motion, 2, 2.4, () => steerBody(motion, 0, 0))).toBeLessThan(0.2);
  });

  it("xoay người tại chỗ thì đổi chân, đứng yên thì không", () => {
    const motion = createMotion(6);
    drive(motion, 0, 0.3);
    expect(share(motion, "A24")).toBe(0);
    let stepping = 0;
    drive(motion, 0.3, 0.7, () => (motion.facing = FACING_NET + 1.4), () => (stepping = Math.max(stepping, share(motion, "A24"))));
    expect(stepping).toBeGreaterThan(0.3);
    drive(motion, 0.7, 2.5);
    expect(share(motion, "A24")).toBeLessThan(0.01);
    expect(motion.placement.yaw).toBeCloseTo(FACING_NET + 1.4, 2);
  });

  it("bị mép sân chặn đứng thì có chuyển tiếp chứ không bật sang thế đứng", () => {
    const motion = createMotion(1.2);
    const cutsBefore = motion.cut;
    drive(motion, 0, 0.6, () => steerBody(motion, 0, 5));
    const stopped = motion.velocity.length() < 0.5;
    expect(stopped).toBe(true);
    expect(motion.cut).toBeGreaterThan(cutsBefore);
    expect(motion.fade).toBeGreaterThan(0.1);
  });
});

describe("động tác cảm xúc", () => {
  const CLIPS: Record<Reaction, string[]> = { celebrate: ["A16", "E08"], victory: ["E12", "A16"], disappointed: ["A17", "E13"] };

  it.each(Object.keys(CLIPS) as Reaction[])("%s: diễn đúng clip khi đang rảnh, có chuyển tiếp", (kind) => {
    const motion = createMotion(6);
    drive(motion, 0, 0.2);
    motion.react(kind, 0.2);
    drive(motion, 0.2, 0.4);
    expect(motion.isReacting).toBe(true);
    expect(CLIPS[kind]).toContain(motion.current?.def.id);
    expect(motion.fade).toBeGreaterThan(0);
    expect(motion.current!.time).toBeCloseTo(0.2, 2);
  });

  it("đứng ở chỗ khác nhau thì không phải ai cũng diễn cùng một kiểu", () => {
    const ids = new Set<string>();
    for (let x = 1; x <= 9; x++) {
      const motion = createMotion(x);
      motion.react("celebrate", 0);
      drive(motion, 0, 0.05);
      ids.add(motion.current!.def.id);
    }
    expect(ids.size).toBe(2);
  });

  it("diễn xong thì về thế nghỉ", () => {
    const motion = createMotion(6);
    motion.react("disappointed", 0);
    drive(motion, 0, 0.05);
    const { duration } = motion.current!.def;
    drive(motion, 0.05, duration + 0.1);
    expect(motion.isReacting).toBe(false);
    expect(motion.current).toBeNull();
  });

  const cancellers: [string, (motion: ActorMotion, time: number) => void][] = [
    ["lệnh đi", (motion) => steerBody(motion, 0, 5)],
    ["lấy lực", (motion) => (motion.overlay = { def: getClip("D02"), time: 0.38 })],
    ["đặt tư thế", (motion, time) => motion.pose(getClip("B03"), 0.4, time, 0.08)],
    ["clip mới", (motion, time) => motion.play([{ kind: "clip", def: getClip("D02"), start: time, rate: 1, from: { ...motion.placement }, fade: 0.1 }])],
    ["thả ra", (motion, time) => motion.release(time)],
  ];
  it.each(cancellers)("%s cắt ngang ngay và có chuyển tiếp", (_name, cancel) => {
    const motion = createMotion(6);
    motion.react("victory", 0);
    drive(motion, 0, 0.5);
    const [cutsBefore, reaction] = [motion.cut, motion.current!.def];
    cancel(motion, 0.5);
    drive(motion, 0.5, 0.5 + 2 * FIXED_STEP);
    expect(motion.isReacting).toBe(false);
    expect(motion.current?.def).not.toBe(reaction);
    expect(motion.cut).toBeGreaterThan(cutsBefore);
    // Nhân vật có thể đang ở giữa không trung: chuyển tiếp ngắn của lệnh bật nhảy hay lao người sẽ giật người xuống sàn.
    expect(motion.fade).toBeGreaterThanOrEqual(0.25);
  });

  it("chuyển tiếp dài chỉ dành cho lúc cắt ngang động tác cảm xúc", () => {
    const motion = createMotion(6);
    const clip = (id: string, start: number) => ({ kind: "clip" as const, def: getClip(id), start, rate: 1, from: { ...motion.placement }, fade: 0.1 });
    motion.react("celebrate", 0);
    drive(motion, 0, 0.3);
    motion.play([clip("D02", 0.3), clip("B03", 0.6)]);
    drive(motion, 0.3, 0.7);
    expect(motion.current?.def.id).toBe("B03");
    expect(motion.fade).toBe(0.1);
    motion.play([clip("D02", 0.7)]);
    drive(motion, 0.7, 0.8);
    expect(motion.fade).toBe(0.1);
    motion.pose(getClip("B03"), 0.4, 0.8, 0.08);
    expect(motion.fade).toBe(0.08);
  });

  it("đang bận thì không diễn", () => {
    const moving = createMotion(9);
    drive(moving, 0, 0.3, () => steerBody(moving, 0, 5));
    moving.react("celebrate", 0.3);
    expect(moving.isReacting).toBe(false);

    const busy = createMotion(6);
    const def = getClip("D02");
    busy.play([{ kind: "clip", def, start: 0, rate: 1, from: { ...busy.placement }, fade: 0 }]);
    drive(busy, 0, 0.2);
    busy.react("celebrate", 0.2);
    drive(busy, 0.2, 0.3);
    expect(busy.isReacting).toBe(false);
    expect(busy.current?.def).toBe(def);

    const charging = createMotion(6);
    charging.overlay = { def, time: 0.38 };
    charging.react("celebrate", 0);
    expect(charging.isReacting).toBe(false);
  });
});
