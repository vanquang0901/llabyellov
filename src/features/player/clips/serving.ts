import type { BallCue, ClipDef } from "../clip-types";
import type { Key, PoseInput, Vec3 } from "../pose";
import { CONTACT, FOUR_STEP, HIT, spike, THREE_STEP, TWO_STEP } from "./attack";
import { clip, footsteps, settle } from "./poses";

const STANCE = { plantL: [0.12, 0, 0.3], plantR: [-0.14, 0, -0.1] } as const;
const SERVER: PoseInput = {
  hips: [0, 0.96, 0.04], pelvis: [4, -14, 0], spine: [6, -6, 0], head: [0, 0, 0],
  armL: [-0.04, -0.2, 0.4], palmL: [0, 1, 0.05], flexL: 0, curlL: 24, elbowL: [0.4, -1, -0.1],
  armR: [0.04, -0.12, 0.34], palmR: [-0.9, -0.3, 0], flexR: 0, curlR: 18, elbowR: [0.8, -0.6, -0.2],
  ...STANCE, heel: 0, toeL: 2, toeR: 40, knee: 6,
};
/** Tay trái đưa bóng lên quá đầu rồi thả. */
const RELEASE: PoseInput = {
  hips: [0, 0.98, 0.06], pelvis: [0, -16, 0], spine: [-4, -10, 0], head: [-24, 0, 0],
  armL: [-0.02, 0.22, 0.46], palmL: [0, 1, 0.1], curlL: 4, armR: [0.18, -0.02, 0.16], palmR: [-0.6, 0, 0.8],
};
/** Thả bóng xong bàn tay trái giữ nguyên hướng lúc thả mà đưa lên theo bóng: xoay lòng bàn tay ra trước ngay thì cẳng tay vặn ngược trong một khung hình. */
const TOSSED = [0.8, 0.6, 0] as const;
const DRAWN: PoseInput = {
  hips: [0, 0.97, 0.02], pelvis: [-4, -20, 0], spine: [-14, -24, 4], head: [-26, 0, 0],
  armL: [0.0, 0.46, 0.34], palmL: [-0.3, 0.3, 0.9], armR: [0.18, 0.16, -0.14], elbowR: [0.75, 0.25, -0.6], palmR: [0.2, 0.3, 0.9], flexR: -18, curlR: 8,
};

const holdUntil = (release: number): BallCue["hold"] => ({ by: "leftPalm", release });
const serveBall = (release: number, at: number, shot: BallCue["shot"]): BallCue => ({
  hold: holdUntil(release), contact: { at, by: "rightPalm" }, shot,
});

/** Phát bóng cao tay tại chỗ: tung, bước chân trái lên rồi đánh. */
function standingServe(follow: PoseInput, { hitAt = 1.26, end = 2.0 } = {}): Pick<ClipDef, "keys" | "travel"> {
  const front = [0.1, 0, 0.62] as const;
  return {
    travel: [[0, 0, 0], [hitAt - 0.5, 0, 0], [hitAt - 0.1, 0, 0.26], [hitAt + 0.4, 0, 0.5], [end, 0, 0.55]],
    keys: [
      [0, SERVER],
      [0.24, { hips: [0, 0.92, 0.0], armL: [-0.04, -0.3, 0.36] }],
      [0.52, RELEASE],
      [0.66, { armL: [0.0, 0.42, 0.4], palmL: TOSSED }],
      ...footsteps("L", [{ land: 0, lift: hitAt - 0.48, at: [0.12, 0.3] }, { land: hitAt - 0.2, lift: end, at: [0.1, 0.62], toe: 0 }], { height: 0.07, push: 24 }),
      [hitAt - 0.22, { ...DRAWN, plantR: STANCE.plantR, heelR: 12, toeR: 40 }],
      [hitAt, { ...settle({ plantR: STANCE.plantR }, CONTACT), heelL: 0, heelR: 52, hips: [0, 0.97, 0.02], pelvis: [4, 2, 0], spine: [8, 12, -6], toeR: 20 }],
      [hitAt + 0.16, { ...follow, plantR: [-0.14, 0.02, 0.0], heelR: 62 }],
      [hitAt + 0.38, { hips: [0, 0.9, 0], pelvis: [14, 6, 0], spine: [16, 6, 0], armR: [0.0, -0.36, 0.36], palmR: [-0.6, -0.4, 0], flexR: 0, armL: [0.08, -0.3, 0.26], plantR: [-0.2, 0.08, 0.36], heelR: 24, toeR: 8 }],
      [end, settle({ plantL: front, plantR: [-0.22, 0, 0.6] })],
    ],
  };
}

const FULL_FOLLOW: PoseInput = { pelvis: [12, 10, 0], spine: [24, 20, -4], armR: [-0.16, -0.24, 0.44], elbowR: [0.6, -0.6, 0], palmR: [-0.3, -0.6, -0.6], flexR: 25, armL: [0.14, -0.3, 0.05] };
/** Float: tay dừng ngay sau khi chạm để bóng không xoáy. */
const STOPPED: PoseInput = { pelvis: [8, 6, 0], spine: [12, 14, -5], armR: [-0.02, 0.44, 0.44], elbowR: [0.6, -0.5, 0.2], palmR: [0, -0.3, 1], flexR: 0, armL: [0.12, -0.24, 0.16] };

const STATION = { at: [9.75, -1.8], facing: 8 } as const;

type Part = Pick<ClipDef, "keys" | "travel" | "jumps">;
/** Dời một đoạn clip theo thời gian và quãng đường để nối sau đoạn khác. */
function shift(part: Part, dt: number, dz: number): Part {
  const move = (value?: Vec3) => value && ([value[0], value[1], value[2] + dz] as const);
  return {
    keys: part.keys.map(([time, pose]): Key => {
      const next = { ...pose };
      if (pose.plantL) next.plantL = move(pose.plantL);
      if (pose.plantR) next.plantR = move(pose.plantR);
      return [time + dt, next];
    }),
    travel: part.travel?.map(([time, x, z]) => [time + dt, x, z + dz] as const),
    jumps: part.jumps?.map(({ takeoff, land }) => ({ takeoff: takeoff + dt, land: land + dt })),
  };
}

/** Phát bóng nhảy = tung bóng + chạy đà + cú đập. */
function jumpServe(run: typeof THREE_STEP, start: number, hit: Pick<ClipDef, "keys" | "travel" | "jumps">, stance: PoseInput) {
  const distance = run.travel?.at(-1)?.[2] ?? 0;
  const [runUp, attack] = [shift(run, start, 0), shift(hit, start + run.duration, distance)];
  return {
    jumps: attack.jumps,
    travel: [[0, 0, 0] as const, ...(runUp.travel ?? []), ...(attack.travel ?? []).slice(1)],
    keys: [
      [0, { ...SERVER, ...stance }] as Key,
      [0.2, { hips: [0, 0.9, 0], armL: [-0.04, -0.34, 0.34] }] as Key,
      [0.46, { ...RELEASE, ...stance }] as Key,
      // Thả bóng xong tay trái hạ xuống trước ngực, lòng bàn tay hướng về phía người, rồi mới vung theo nhịp chạy: đi thẳng thì cổ tay lướt sát khớp vai và bàn tay lật trong một khung hình.
      [0.6, { armL: [0.04, -0.06, 0.44], palmL: [0, 0.6, -0.8] }] as Key,
      // Bỏ khung đầu của đoạn chạy đà vì chân đã đứng sẵn theo thế phát bóng.
      ...runUp.keys.filter(([time]) => time > start + 0.01),
      ...attack.keys.slice(1),
    ],
  };
}

const TIGHT_FEET: PoseInput = { plantL: [0.13, 0, 0.1], plantR: [-0.13, 0, 0.1], toeR: 10 };
const JUMP_AT = 0.5;
const jumpHit = (run: { duration: number }) => JUMP_AT + run.duration + HIT;

export const SERVING_CLIPS: ClipDef[] = [
  clip({
    id: "SV01", name: "Serve Ready", label: "Chuẩn bị phát bóng", group: "serve", loop: true, isMvp: true, station: STATION,
    keys: [
      [0, SERVER],
      [0.9, { hips: [0, 0.95, 0.02], armL: [-0.04, -0.21, 0.39], spine: [5, -6, 0] }],
      [1.8, SERVER],
    ],
    ball: { hold: { by: "leftPalm" } },
  }),
  clip({
    id: "SV02", name: "Ball Toss", label: "Tung bóng", group: "serve", isMvp: true, station: STATION,
    keys: [
      [0, SERVER],
      [0.26, { hips: [0, 0.9, 0.0], armL: [-0.04, -0.32, 0.35] }],
      [0.54, RELEASE],
      [0.7, { armL: [0.0, 0.42, 0.38], palmL: TOSSED, head: [-38, 0, 0] }],
      // Hai tay khum lại chờ bóng rơi, lòng bàn tay ngửa về phía ngực. Hướng này vuông góc với cẳng tay: đặt gần song song thì bàn tay lật trong một khung hình.
      [1.2, { hips: [0, 0.95, 0.02], pelvis: [4, -8, 0], spine: [2, -2, 0], head: [-16, 0, 0], arm: [-0.07, 0.02, 0.4], palm: [-0.07, 0.35, -0.94], elbow: [0.6, -0.9, 0], flex: 0, curl: 24, ...STANCE }],
      [1.5, { hips: [0, 0.92, 0.0], head: [6, 0, 0], arm: [-0.08, -0.16, 0.4], palm: [-0.6, 0.8, 0.1] }],
      [1.9, { ...SERVER, armL: [-0.07, -0.18, 0.4], armR: [-0.07, -0.18, 0.4], palmL: [-0.6, 0.8, 0.1], palmR: [-0.6, 0.8, 0.1], elbowR: [0.6, -0.9, 0] }],
    ],
    ball: { hold: holdUntil(0.54), contact: { at: 1.5, by: "palms" } },
  }),
  clip({
    id: "SV03", name: "Underhand Serve", label: "Phát bóng thấp tay", group: "serve", station: STATION,
    travel: [[0, 0, 0], [0.6, 0, 0.06], [1.1, 0, 0.3], [1.5, 0, 0.36]],
    keys: [
      [0, { ...SERVER, armL: [-0.1, -0.42, 0.34], armR: [0.1, -0.5, 0.0], palmR: [-0.6, 0, 0.8], hips: [0, 0.92, 0] }],
      [0.42, { hips: [0, 0.82, -0.06], pelvis: [22, -14, 0], spine: [14, -8, 0], head: [2, 0, 0], armL: [-0.13, -0.42, 0.36], armR: [0.12, -0.34, -0.44], elbowR: [0.3, -0.4, -1], palmR: [0, -0.5, 0.9], ...STANCE }],
      [0.68, { hips: [0, 0.86, 0.12], pelvis: [20, -2, 0], spine: [12, 2, 0], armL: [-0.04, -0.46, 0.26], palmL: [0, 1, 0], armR: [-0.13, -0.5, 0.3], elbowR: [0.3, -0.6, -0.8], palmR: [0, 0.42, 0.9], flexR: -8, curlR: 12, ...STANCE, heelR: 34 }],
      [0.86, { hips: [0, 0.94, 0.14], pelvis: [10, 4, 0], spine: [4, 6, 0], armL: [0.1, -0.44, 0.2], armR: [-0.1, 0.12, 0.56], palmR: [0, 1, 0.1], heelR: 50, head: [-14, 0, 0] }],
      [1.12, { hips: [0, 0.9, 0], pelvis: [14, 0, 0], armR: [0.0, -0.3, 0.4], palmR: [-0.6, 0.3, 0.3], plantR: [-0.2, 0.08, 0.2], heelR: 20, plantL: STANCE.plantL }],
      [1.5, settle({ plantL: STANCE.plantL, plantR: [-0.24, 0, 0.42] })],
    ],
    ball: serveBall(0.6, 0.68, { to: [-6, 0.6], apex: 5.2 }),
  }),
  clip({ id: "SV04", name: "Overhand Serve", label: "Phát bóng cao tay", group: "serve", isMvp: true, station: STATION, ...standingServe(FULL_FOLLOW), ball: serveBall(0.52, 1.26, { to: [-6.6, 1.2], apex: 3.9, topspin: 14 }) }),
  clip({ id: "SV05", name: "Float Serve", label: "Phát bóng không xoáy", group: "serve", station: STATION, ...standingServe(STOPPED), ball: serveBall(0.52, 1.26, { to: [-7.2, 0.2], apex: 3.25, float: 1 }) }),
  clip({
    id: "SV06", name: "Jump Serve", label: "Phát bóng nhảy", group: "serve", station: { at: [11.35, -1.8], facing: 8 },
    ...jumpServe(THREE_STEP, JUMP_AT, spike({ drift: 0.9 }), TIGHT_FEET),
    ball: serveBall(0.46, jumpHit(THREE_STEP), { to: [-7, 1.2], speed: 19, topspin: 36 }),
  }),
  clip({
    id: "SV07", name: "Jump Float Serve", label: "Phát bóng nhảy không xoáy", group: "serve", station: { at: [10.7, -1.8], facing: 8 },
    ...jumpServe(TWO_STEP, JUMP_AT, spike({ drift: 0.7, cocked: { spine: [-8, -18, 4], armR: [0.16, 0.22, -0.06] }, follow: STOPPED }), TIGHT_FEET),
    ball: serveBall(0.46, jumpHit(TWO_STEP), { to: [-7.4, 0], apex: 3.35, float: 1 }),
  }),
  clip({
    id: "SV08", name: "Power Jump Serve", label: "Phát bóng nhảy uy lực", group: "serve", station: { at: [11.55, -1.8], facing: 10 },
    ...jumpServe({ ...FOUR_STEP, ...compress(FOUR_STEP, 0.86) }, JUMP_AT, spike({ drift: 1.3, cocked: { spine: [-20, -32, 5], footR: [-0.13, 0.36, -0.4] }, follow: { spine: [34, 26, -4] } }), TIGHT_FEET),
    ball: serveBall(0.46, jumpHit(FOUR_STEP), { to: [-7.8, 1.6], speed: 25, topspin: 55 }),
  }),
  clip({
    id: "SV09", name: "Serve Follow Through", label: "Kết thúc động tác phát bóng", group: "serve", station: { at: [9.3, -1.8], facing: 8 }, ignoresBall: true,
    travel: [[0, 0, 0], [0.3, 0, 0.3], [0.62, 0, 0.95], [0.95, 0, 1.46], [1.25, 0, 1.55]],
    keys: [
      [0, { ...SERVER, ...CONTACT, ...STANCE, heelL: 0, heelR: 50, hips: [0, 0.97, 0.04], toeL: 2 }],
      [0.16, FULL_FOLLOW],
      ...footsteps("R", [{ land: 0, lift: 0.1, at: [-0.14, -0.1], toe: 20 }, { land: 0.42, lift: 0.72, at: [-0.12, 0.95] }, { land: 1.1, lift: 1.3, at: [-0.27, 1.6] }], { height: 0.13 }),
      ...footsteps("L", [{ land: 0, lift: 0.4, at: [0.12, 0.3], toe: 2 }, { land: 0.76, lift: 1.3, at: [0.27, 1.7] }], { height: 0.13 }),
      [0.42, { hips: [0, 0.9, 0], pelvis: [12, 0, 0], spine: [12, 0, 0], head: [0, 0, 0], armR: [0.06, -0.38, 0.2], palmR: [-1, 0, 0.2], flexR: 0, armL: [-0.02, -0.24, 0.32], curl: 30 }],
      [0.76, { hips: [0, 0.88, 0], armR: [-0.02, -0.24, 0.32], armL: [0.06, -0.38, 0.0] }],
      [1.3, settle({ plantL: [0.27, 0, 1.7], plantR: [-0.27, 0, 1.6] })],
    ],
  }),
];

/** Rút ngắn quãng đường chạy đà mà giữ nguyên nhịp, để không chạm hàng rào sau sân. */
function compress(run: typeof FOUR_STEP, ratio: number) {
  const distance = run.travel?.at(-1)?.[2] ?? 0;
  const scale = (z: number) => {
    // Giữ nguyên khoảng cách hai chân ở nhịp cắm cuối để khớp tư thế PLANT.
    const start = distance - 0.4;
    return z >= start ? z - distance * (1 - ratio) : z * ((start - distance * (1 - ratio)) / start);
  };
  const move = (value?: Vec3) => value && ([value[0], value[1], scale(value[2])] as const);
  return {
    travel: run.travel?.map(([time, x, z]) => [time, x, scale(z)] as const),
    keys: run.keys.map(([time, pose]): Key => {
      const next = { ...pose };
      if (pose.plantL) next.plantL = move(pose.plantL);
      if (pose.plantR) next.plantR = move(pose.plantR);
      return [time, next];
    }),
  };
}

