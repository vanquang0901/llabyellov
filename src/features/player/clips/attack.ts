import type { BallCue, ClipDef } from "../clip-types";
import type { Key, PoseInput } from "../pose";
import { landing } from "./common";
import { clip, footsteps, PLANT, READY } from "./poses";

const PLANT_FEET = { plantL: [0.17, 0, 0.2], plantR: [-0.17, 0, -0.06] } as const;
const RUN_ARM_FRONT = [0, -0.2, 0.32] as const;
const RUN_ARM_BACK = [0.14, -0.36, -0.18] as const;

/**
 * Chạy đà cho người thuận tay phải: bước áp chót (chân phải) dài nhất, chân
 * trái khép vào ngay sau đó và hai tay vung ra sau. Clip dừng đúng tư thế
 * PLANT để nối thẳng sang cú bật nhảy.
 */
function approach(steps: { side: "L" | "R"; land: number; reach: number }[]): Pick<ClipDef, "keys" | "travel" | "duration"> {
  const last = steps[steps.length - 1];
  const long = steps[steps.length - 2];
  const end = last.land + 0.06;
  const distance = last.reach - 0.2;

  const track = (side: "L" | "R") => {
    const own = steps.filter((step) => step.side === side);
    const width = side === "L" ? 1 : -1;
    const plants = [
      { land: 0, lift: 0, at: [0.13 * width, 0.1] as const, toe: 6 },
      ...own.map((step) => ({
        land: step.land,
        lift: 0,
        at: [(step.land >= long.land ? 0.17 : 0.09) * width, step.reach] as const,
        toe: step === last ? -28 : step === long ? 34 : 4,
      })),
    ];
    // Chân sau rời đất trước khi chân kia chạm, vì các bước đà đều có pha bay.
    plants.forEach((plant, i) => {
      const next = plants[i + 1];
      const other = steps.filter((step) => step.side !== side && next && step.land < next.land).pop();
      plant.lift = next ? Math.max(plant.land + 0.02, Math.min(next.land - 0.14, other ? other.land - (other === long ? 0.17 : 0.1) : 0.03)) : end;
    });
    return footsteps(side, plants, { height: 0.16, strike: -8, push: 46 });
  };

  const travel: [number, number, number][] = [[0, 0, 0]];
  steps.forEach(({ land, reach }, i) => {
    if (i < steps.length - 1) travel.push([land, 0, reach - (i === steps.length - 2 ? 0.34 : 0.22)]);
  });
  travel.push([last.land, 0, distance - 0.1], [end, 0, distance]);

  const body: Key[] = steps.slice(0, -2).map(({ side, land }): Key => {
    const isLeft = side === "L";
    return [land, {
      hips: [0, 0.9, 0], pelvis: [16, isLeft ? -6 : 6, 0], spine: [10, isLeft ? 8 : -8, 0], head: [0, 0, 0],
      armL: isLeft ? RUN_ARM_BACK : RUN_ARM_FRONT, armR: isLeft ? RUN_ARM_FRONT : RUN_ARM_BACK, palm: [-1, 0, 0.2], curl: 40, knee: 5,
    }];
  });
  const flightStart = long.land - 0.14;
  return {
    duration: end,
    travel,
    keys: [
      [0, { ...READY, hips: [0, 0.86, -0.08], footL: [0.13, 0, 0.1], footR: [-0.13, 0, 0.1], heel: 0 }],
      ...track("L"), ...track("R"), ...body,
      [flightStart, { hips: [0, 0.88, 0], pelvis: [14, 0, 0], spine: [10, 0, 0], arm: [0.06, -0.24, 0.42], palm: [-0.8, 0, 0.4], curl: 30, knee: 5 }],
      [long.land, { hips: [0, 0.78, -0.1], pelvis: [20, -12, 0], spine: [12, -6, 0], arm: [0.16, -0.4, -0.3], palm: [-0.5, 0, -0.8] }],
      [end, { ...PLANT, plantL: [0.17, 0, distance + 0.2], plantR: [-0.17, 0, distance - 0.06] }],
    ],
  };
}

export const TWO_STEP = approach([{ side: "R", land: 0.36, reach: 1.25 }, { side: "L", land: 0.52, reach: 1.51 }]);
export const THREE_STEP = approach([
  { side: "L", land: 0.28, reach: 0.65 }, { side: "R", land: 0.6, reach: 1.98 }, { side: "L", land: 0.76, reach: 2.24 },
]);
export const FOUR_STEP = approach([
  { side: "R", land: 0.26, reach: 0.55 }, { side: "L", land: 0.52, reach: 1.25 }, { side: "R", land: 0.84, reach: 2.6 }, { side: "L", land: 1.0, reach: 2.86 },
]);
const RUN_UP = approach([
  { side: "L", land: 0.26, reach: 0.6 }, { side: "R", land: 0.5, reach: 1.35 }, { side: "L", land: 0.74, reach: 2.2 },
  { side: "R", land: 1.06, reach: 3.6 }, { side: "L", land: 1.22, reach: 3.86 },
]);

export const TAKEOFF = 0.26;
export const HIT = 0.62;
const LAND = 1.04;

/** Bật nhảy từ tư thế cắm chân, hai tay vung từ sau lên trước. */
export function launchKeys(takeoff = TAKEOFF): Key[] {
  return [
    [0, PLANT],
    [takeoff * 0.5, { hips: [0, 0.72, 0], pelvis: [24, -18, 0], spine: [10, -8, 0], arm: [0.14, -0.52, -0.02], palm: [-0.8, 0, 0.3], ...PLANT_FEET, heelR: 20, heelL: 0 }],
    [takeoff, { hips: [0, 1.05, 0.04], pelvis: [2, -16, 0], spine: [-4, -8, 0], head: [-6, 0, 0], armL: [0.1, 0.35, 0.42], armR: [0.14, 0.24, 0.42], palm: [-0.5, 0, 0.8], ...PLANT_FEET, heel: 55, toe: 0, knee: 4 }],
  ];
}

/** Giương cung: ưỡn ngực, khuỷu tay đánh bóng cao và lùi ra sau. */
export const COCKED: PoseInput = {
  hips: [0, 1, 0.02], pelvis: [-8, -20, 0], spine: [-14, -26, 4], head: [-4, 0, 0],
  armL: [0.06, 0.5, 0.3], palmL: [-0.4, 0, 0.9], armR: [0.16, 0.18, -0.12], elbowR: [0.75, 0.25, -0.6], palmR: [0.2, 0.3, 0.9], flexR: -20, curlR: 10,
  footL: [0.12, 0.16, -0.18], footR: [-0.13, 0.27, -0.32], heel: 62, knee: 6,
};

export const CONTACT: PoseInput = {
  hips: [0, 1, -0.04], pelvis: [4, 4, 0], spine: [10, 14, -7], head: [-8, 0, 0],
  armL: [0.1, -0.12, 0.3], palmL: [-0.8, -0.4, 0], armR: [-0.02, 0.62, 0.14], elbowR: [0.6, -0.1, 0.5], palmR: [0, -0.35, 1], flexR: 12, curlR: 6,
  footL: [0.12, 0.12, -0.04], footR: [-0.12, 0.13, -0.1], heel: 48,
};

const FOLLOW: PoseInput = {
  pelvis: [14, 10, 0], spine: [26, 20, -4], armR: [-0.2, -0.22, 0.44], elbowR: [0.6, -0.6, 0], palmR: [-0.3, -0.6, -0.6], flexR: 25, armL: [0.14, -0.3, 0.05],
};

type SpikeOptions = {
  /** Vai và tay lúc chạm bóng, ghi đè lên CONTACT. */
  hit?: PoseInput;
  cocked?: PoseInput;
  follow?: PoseInput;
  drift?: number;
  hitAt?: number;
};

export function spike({ hit, cocked, follow, drift = 0.6, hitAt = HIT }: SpikeOptions = {}): Pick<ClipDef, "keys" | "travel" | "jumps" | "starts"> {
  return {
    starts: "planted",
    travel: [[0, 0, 0], [TAKEOFF, 0, 0.1], [LAND, 0, 0.1 + drift]],
    jumps: [{ takeoff: TAKEOFF, land: LAND }],
    keys: [
      ...launchKeys(),
      [hitAt - 0.17, { ...COCKED, ...cocked }],
      [hitAt, { ...CONTACT, ...hit }],
      [hitAt + 0.14, { ...FOLLOW, ...follow }],
      // Tay đánh vung hết đà qua hông bên kia, tay còn lại buông ra sau giữ thăng bằng, thân trả lại trước khi chạm đất.
      [hitAt + 0.3, { pelvis: [12, 2, 0], spine: [18, 6, 0], head: [2, 0, 0], armR: [-0.1, -0.4, 0.16], palmR: [-0.7, -0.3, 0.3], flexR: 0, armL: [0.2, -0.34, -0.08], palmL: [-0.8, -0.2, -0.3] }],
      ...landing(LAND),
    ],
  };
}

const SET_FROM = [0.9, 2.15, 0.2] as const;
const outside = (shot: BallCue["shot"], time = 1.15): BallCue => ({
  feed: { from: SET_FROM, time },
  contact: { at: HIT, by: "rightPalm" },
  shot,
});
const LEFT_SIDE = { at: [1.62, 3.3], facing: -10 } as const;

export const ATTACK_CLIPS: ClipDef[] = [
  clip({ id: "O01", name: "Approach", label: "Chạy đà tấn công", group: "attack", ends: "planted", ...RUN_UP, station: { at: [5.6, 3.4], facing: -6 }, roles: ["outside", "middle", "opposite"], isMvp: true }),
  clip({ id: "O02", name: "Two-Step Approach", label: "Chạy đà hai bước", group: "attack", ends: "planted", ...TWO_STEP, station: { at: [3.2, 3.3] }, roles: ["outside", "middle"] }),
  clip({ id: "O03", name: "Three-Step Approach", label: "Chạy đà ba bước", group: "attack", ends: "planted", ...THREE_STEP, station: { at: [3.9, 3.3] }, roles: ["outside", "opposite"] }),
  clip({ id: "O04", name: "Four-Step Approach", label: "Chạy đà bốn bước", group: "attack", ends: "planted", ...FOUR_STEP, station: { at: [4.6, 3.3] }, roles: ["outside", "opposite"] }),
  clip({
    id: "O05", name: "Takeoff", label: "Bật nhảy tấn công", group: "attack", starts: "planted", roles: ["outside", "opposite"],
    travel: [[0, 0, 0], [TAKEOFF, 0, 0.1], [LAND, 0, 0.45]],
    jumps: [{ takeoff: TAKEOFF, land: LAND }],
    keys: [
      ...launchKeys(),
      [0.6, { hips: [0, 1, 0], pelvis: [-4, -8, 0], spine: [-8, -6, 0], arm: [0.08, 0.56, 0.2], palm: [-0.3, 0, 0.9], footL: [0.12, 0.12, -0.14], footR: [-0.12, 0.16, -0.2], heel: 58 }],
      ...landing(LAND),
    ],
    station: LEFT_SIDE, leadIn: "O02",
  }),
  clip({
    id: "O06", name: "Spike Preparation", label: "Chuẩn bị vung tay", group: "attack", starts: "planted", roles: ["outside", "opposite"],
    travel: [[0, 0, 0], [TAKEOFF, 0, 0.1], [LAND, 0, 0.5]],
    jumps: [{ takeoff: TAKEOFF, land: LAND }],
    keys: [
      ...launchKeys(),
      [0.46, COCKED],
      [0.72, { ...COCKED, spine: [-16, -28, 4], footL: [0.12, 0.12, -0.1] }],
      ...landing(LAND),
    ],
    station: LEFT_SIDE, leadIn: "O02",
  }),
  clip({ id: "O07", name: "Spike", label: "Đập bóng", group: "attack", ...spike(), station: LEFT_SIDE, leadIn: "O03", isMvp: true, roles: ["outside", "opposite"], ball: outside({ to: [-6.4, 0.6], speed: 21, topspin: 34 }) }),
  clip({
    id: "O08", name: "Cross-Court Spike", label: "Đập chéo sân", group: "attack", station: { at: [1.62, 3.4], facing: -22 }, leadIn: "O03", roles: ["outside", "opposite"],
    ...spike({ hit: { spine: [10, 20, -8], armR: [-0.08, 0.61, 0.16], palmR: [-0.25, -0.35, 1] }, follow: { armR: [-0.28, -0.18, 0.4], spine: [26, 30, -4] } }),
    ball: outside({ to: [-5.4, -3.6], speed: 21, topspin: 34 }),
  }),
  clip({
    id: "O09", name: "Straight Spike", label: "Đập thẳng", group: "attack", station: { at: [1.62, 3.5], facing: 0 }, leadIn: "O03", roles: ["outside", "opposite"],
    ...spike({ hit: { spine: [10, 2, -10], armR: [0.03, 0.62, 0.14], palmR: [0.2, -0.35, 1] }, follow: { armR: [0.06, -0.3, 0.42], spine: [28, 6, -4] } }),
    ball: outside({ to: [-7.2, 3.5], speed: 22, topspin: 34 }),
  }),
  clip({
    id: "O10", name: "Soft Spike", label: "Đập nhẹ", group: "attack", station: LEFT_SIDE, leadIn: "O03", roles: ["outside"],
    ...spike({ cocked: { spine: [-8, -16, 4], armR: [0.14, 0.24, -0.04] }, follow: { armR: [-0.02, 0.18, 0.5], palmR: [0, -0.9, 0.3], flexR: 35, spine: [14, 12, -4], pelvis: [8, 8, 0] } }),
    ball: outside({ to: [-5.2, 0.4], speed: 11, topspin: 16 }),
  }),
  clip({
    id: "O11", name: "Tip Shot", label: "Bỏ nhỏ", group: "attack", station: LEFT_SIDE, leadIn: "O03", isMvp: true, roles: ["outside", "opposite"],
    ...spike({
      hit: { spine: [6, 8, -6], armR: [-0.02, 0.6, 0.2], palmR: [0, 0.25, 1], flexR: -12, curlR: 14 },
      follow: { armR: [-0.02, 0.5, 0.36], palmR: [0, -0.2, 1], flexR: 10, spine: [12, 10, -4], pelvis: [8, 6, 0] },
    }),
    ball: { ...outside({ to: [-2.3, 1.8], apex: 3.55, topspin: 3 }), contact: { at: HIT, by: "rightFingers" } },
  }),
  clip({
    id: "O12", name: "Roll Shot", label: "Đánh bóng nhẹ, xoáy", group: "attack", station: LEFT_SIDE, leadIn: "O03", roles: ["outside"],
    ...spike({
      cocked: { spine: [-8, -18, 4] },
      hit: { spine: [4, 10, -7], armR: [0.0, 0.57, 0.18], palmR: [0, 0.55, 0.85], flexR: -8 },
      follow: { armR: [-0.04, 0.4, 0.46], palmR: [0, -0.9, 0.5], flexR: 45, spine: [14, 14, -4], pelvis: [8, 8, 0] },
    }),
    ball: outside({ to: [-7.2, -1.6], apex: 4.1, topspin: 24 }),
  }),
  clip({
    id: "O13", name: "Back Row Attack", label: "Tấn công hàng sau", group: "attack", station: { at: [3.7, -1.4], facing: 4 }, leadIn: "O04", roles: ["opposite", "outside"],
    ...spike({ drift: 1.35 }),
    ball: { feed: { from: [1.0, 2.15, 0.2], time: 1.35 }, contact: { at: HIT, by: "rightPalm" }, shot: { to: [-7.4, 1.2], speed: 22, topspin: 34 } },
  }),
  clip({
    id: "O14", name: "Landing After Spike", label: "Tiếp đất sau đập", group: "attack", starts: "airborne", roles: ["outside", "middle", "opposite"], isMvp: true,
    travel: [[0, 0, 0], [0.38, 0, 0.3]],
    jumps: [{ takeoff: -0.4, land: 0.38 }],
    keys: [
      [0, { ...READY, ...CONTACT }],
      [0.14, FOLLOW],
      ...landing(0.38, { footL: [0.17, 0, 0.1], footR: [-0.17, 0, 0.06] }, 0.6),
    ],
    station: { at: [1.6, 3.2] },
  }),
];
