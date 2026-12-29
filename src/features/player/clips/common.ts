import { mirrorPose, expand, type Key, type PoseInput } from "../pose";
import type { ClipDef } from "../clip-types";
import { gait } from "./gait";
import { clip, PRONE, READY, SEATED, settle, STAND } from "./poses";

const WALK_ARMS = { armFront: [0.04, -0.5, 0.26], armBack: [0.1, -0.54, -0.16] } as const;
const RUN_ARMS = { armFront: [-0.03, -0.16, 0.34], armBack: [0.14, -0.34, -0.2] } as const;
const GUARD_ARMS = { armFront: [0.04, -0.28, 0.36] } as const;
/** Nước rút: tay đánh mạnh, bàn tay trước lên ngang cằm, bàn tay sau qua khỏi hông. */
const SPRINT_ARMS = { armFront: [-0.05, -0.07, 0.35], armBack: [0.15, -0.34, -0.25] } as const;

const runSideways = gait({
  cycle: 0.6, speed: 4, direction: [1, 0], duty: 0.38, halfWidth: 0.08, lift: 0.2, strike: -4, push: 42,
  hipHeight: 0.9, bounce: 0.035, yaw: 62, pelvis: 10, spine: 8, ...RUN_ARMS,
});
const shuffle = gait({
  cycle: 0.52, speed: 2.2, direction: [1, 0], duty: 0.56, halfWidth: 0.33, lift: 0.07, strike: 4, push: 18,
  hipHeight: 0.8, bounce: 0.015, pelvis: 22, spine: 16, ...GUARD_ARMS,
});
export const mirrorKeys = (keys: Key[]): Key[] => keys.map(([time, pose]) => [time, mirrorPose(expand(pose))]);

/**
 * Chạy chéo: chậu xoay về hướng chạy còn ngực vẫn nhìn lưới. Vận tốc đúng bằng lúc giữ hai phím
 * (5 m/s tới, 3 m/s lùi, 4 m/s ngang, chia căn hai), nhờ vậy chạy chéo không phải trộn hai dáng
 * vuông góc với nhau làm bước chân ngắn lại.
 */
const DIAGONAL = Math.SQRT1_2;
const runForwardLeft = gait({
  cycle: 0.62, speed: Math.hypot(4, 5) * DIAGONAL, direction: [4 / Math.hypot(4, 5), 5 / Math.hypot(4, 5)], duty: 0.32, halfWidth: 0.075, lift: 0.26, strike: -2, push: 48,
  hipHeight: 0.9, bounce: 0.036, yaw: 30, pelvis: 12, spine: 7, sway: 7, ...RUN_ARMS,
});
const runBackwardLeft = gait({
  cycle: 0.6, speed: Math.hypot(4, 3) * DIAGONAL, direction: [4 / 5, -3 / 5], duty: 0.4, halfWidth: 0.1, lift: 0.17, strike: 22, push: 14,
  hipHeight: 0.88, bounce: 0.03, yaw: 38, pelvis: 13, spine: 9, ...RUN_ARMS,
});

/** Đổi chân tại chỗ để xoay người: từng chân nhấc lên rồi đặt xuống, trọng tâm dồn sang chân trụ. */
const PIVOT_SECONDS = 0.44;
const pivotSteps: Key[] = [0, 1, 2, 3, 4].map((i): Key => {
  const [left, right] = [i === 1 ? 1 : 0, i === 3 ? 1 : 0];
  return [(i / 4) * PIVOT_SECONDS, {
    ...READY,
    hips: [(right - left) * 0.035, 0.8 + (left + right) * 0.012, -0.12],
    footL: [0.27, left * 0.055, 0.17], heelL: 12 + left * 26,
    footR: [-0.27, right * 0.055, 0.05], heelR: 12 + right * 26,
  }];
});

const LANDING_FEET = { footL: [0.18, 0, 0.12], footR: [-0.18, 0, 0.08] } as const;

/** Các khung từ lúc chạm đất tới khi lấy lại thăng bằng, dùng cho mọi cú nhảy. */
export function landing(at: number, feet: Pick<PoseInput, "footL" | "footR"> = LANDING_FEET, recover = 0.55): Key[] {
  return [
    [at, { hips: [0, 0.98, 0], pelvis: [8, 0, 0], spine: [10, 0, 0], ...feet, heel: 34, toe: 8, knee: 8 }],
    [at + 0.05, { ...feet, heel: 0 }],
    [at + 0.17, { hips: [0, 0.68, -0.12], pelvis: [30, 0, 0], spine: [18, 0, 0], head: [2, 0, 0], arm: [0.14, -0.36, 0.26], palm: [-0.7, -0.4, 0.3], curl: 15, flex: 0, knee: 14 }],
    [at + recover, settle(feet)],
  ];
}

/** Khuỵu gối lấy đà rồi bật thẳng lên. */
function standingJump(takeoff: number, land: number): Key[] {
  const feet = { plantL: [0.17, 0, 0.13], plantR: [-0.17, 0, 0.11] } as const;
  return [
    [0, settle(feet)],
    [takeoff - 0.2, { hips: [0, 0.64, -0.14], pelvis: [36, 0, 0], spine: [16, 0, 0], head: [-6, 0, 0], arm: [0.14, -0.4, -0.36], palm: [-0.6, 0, -0.8], ...feet, heel: 0 }],
    // Tay vung xuống qua hông rồi mới lên: đi thẳng từ sau lên trước thì cổ tay lướt sát khớp vai và cả cánh tay lật trong một khung hình.
    [takeoff - 0.12, { arm: [0.14, -0.52, 0], palm: [-0.8, 0, 0.3] }],
    [takeoff - 0.05, { arm: [0.1, -0.12, 0.5], palm: [-0.6, 0, 0.6] }],
    [takeoff, { hips: [0, 1.06, 0.03], pelvis: [2, 0, 0], spine: [-4, 0, 0], arm: [0.08, 0.42, 0.36], palm: [-0.4, 0, 0.9], ...feet, heel: 55, knee: 4 }],
    [(takeoff + land) / 2, { hips: [0, 1, 0], pelvis: [2, 0, 0], spine: [0, 0, 0], head: [-8, 0, 0], arm: [0.1, 0.5, 0.24], footL: [0.12, 0.07, -0.02], footR: [-0.12, 0.1, -0.06], heel: 48 }],
  ];
}

/** Xoay người bằng hai bước nhỏ, chân nào nhấc thì chân kia trụ. */
function turnSteps(start: number, end: number, from: number, to: number): Key[] {
  const middle = (start + end) / 2;
  const place = (side: 1 | -1, degrees: number, up = 0): PoseInput => {
    const angle = (degrees * Math.PI) / 180;
    const [x, z] = [0.24 * side, 0.1];
    const s = side === 1 ? "L" : "R";
    return {
      [`plant${s}`]: [x * Math.cos(angle) + z * Math.sin(angle), up, -x * Math.sin(angle) + z * Math.cos(angle)],
      [`toe${s}`]: 10 + degrees * side,
    };
  };
  const [lead, trail] = to > from ? ([1, -1] as const) : ([-1, 1] as const);
  return [
    [start, { ...place(1, from), ...place(-1, from) }],
    [(start + middle) / 2, place(lead, (from + to) / 2, 0.07)],
    [middle, { ...place(lead, to), ...place(trail, from) }],
    [(middle + end) / 2, place(trail, (from + to) / 2, 0.07)],
    [end, { ...place(1, to), ...place(-1, to) }],
  ];
}

const breathe = (time: number, x: number, rise: number): Key => [
  time,
  { ...STAND, hips: [x, 0.992 - Math.abs(x) * 0.15, 0], pelvis: [0, 0, x * 60], spine: [3 - rise * 2, 0, -x * 80], arm: [0.07 + rise * 0.01, -0.565 + rise * 0.008, 0.08] },
];

/** Khuỷu chĩa ra trước và xuống khi hai tay ôm đầu. Khung nào đặt tay cũng phải nhắc lại, không thì bộ giải tự chọn hướng khuỷu. */
const HEAD_HOLD = { elbow: [0.6, -0.6, 0.8] } as const;

export const COMMON_CLIPS: ClipDef[] = [
  clip({
    id: "A01", name: "Idle", label: "Đứng chờ", group: "common", loop: true, isMvp: true,
    keys: [breathe(0, 0, 0), breathe(1, 0.02, 1), breathe(2, 0, 0), breathe(3, -0.02, 1), breathe(4, 0, 0)],
  }),
  clip({
    id: "A02", name: "Ready Position", label: "Tư thế sẵn sàng", group: "common", loop: true, isMvp: true,
    keys: [
      [0, READY],
      [0.35, { hips: [0.012, 0.775, -0.12], spine: [20, 0, 0], heel: 15, arm: [-0.01, -0.29, 0.385] }],
      [0.7, READY],
      [1.05, { hips: [-0.012, 0.775, -0.12], spine: [20, 0, 0], heel: 15, arm: [-0.01, -0.29, 0.385] }],
      [1.4, READY],
    ],
  }),
  clip({
    id: "A03", name: "Walk Forward", label: "Đi tới", group: "common", loop: true, duration: 1, velocity: [0, 1.4], isMvp: true,
    keys: gait({ cycle: 1, speed: 1.4, direction: [0, 1], duty: 0.58, halfWidth: 0.09, lift: 0.09, strike: -16, push: 42, hipHeight: 0.945, bounce: 0.018, pelvis: 3, spine: 3, ...WALK_ARMS }),
  }),
  clip({
    id: "A04", name: "Walk Backward", label: "Đi lùi", group: "common", loop: true, duration: 1.08, velocity: [0, -1.2],
    keys: gait({ cycle: 1.08, speed: 1.2, direction: [0, -1], duty: 0.6, halfWidth: 0.1, lift: 0.08, strike: 22, push: -6, hipHeight: 0.945, bounce: 0.012, pelvis: 5, spine: 4, ...WALK_ARMS }),
  }),
  clip({
    id: "A05", name: "Run Forward", label: "Chạy tới", group: "common", loop: true, duration: 0.64, velocity: [0, 5], isMvp: true,
    keys: gait({ cycle: 0.64, speed: 5, direction: [0, 1], duty: 0.3, halfWidth: 0.07, lift: 0.3, strike: -2, push: 52, hipHeight: 0.9, bounce: 0.04, pelvis: 12, spine: 6, sway: 9, ...RUN_ARMS }),
  }),
  clip({
    id: "A06", name: "Run Backward", label: "Chạy lùi", group: "common", loop: true, duration: 0.6, velocity: [0, -3],
    keys: gait({ cycle: 0.6, speed: 3, direction: [0, -1], duty: 0.42, halfWidth: 0.11, lift: 0.16, strike: 30, push: 8, hipHeight: 0.875, bounce: 0.03, pelvis: 14, spine: 10, ...RUN_ARMS }),
  }),
  clip({ id: "A07", name: "Run Left", label: "Chạy sang trái", group: "common", loop: true, duration: 0.6, velocity: [4, 0], keys: runSideways }),
  clip({ id: "A08", name: "Run Right", label: "Chạy sang phải", group: "common", loop: true, duration: 0.6, velocity: [-4, 0], keys: mirrorKeys(runSideways) }),
  clip({ id: "A09", name: "Side Shuffle", label: "Di chuyển ngang", group: "common", loop: true, duration: 0.52, velocity: [2.2, 0], isMvp: true, keys: shuffle }),
  clip({
    id: "A10", name: "Turn Left/Right", label: "Xoay người trái, phải", group: "common", isMvp: true, ignoresBall: true,
    turn: [[0, 0], [0.55, 90], [0.9, 90], [1.45, 0], [1.7, 0], [2.25, -90], [2.6, -90], [3.15, 0]],
    keys: [
      [0, { ...settle({}), hips: [0, 0.84, -0.08] }],
      ...turnSteps(0, 0.55, 0, 90), ...turnSteps(0.9, 1.45, 90, 0), ...turnSteps(1.7, 2.25, 0, -90), ...turnSteps(2.6, 3.15, -90, 0),
      [0.2, { spine: [16, 16, 0], head: [2, 34, 0] }], [0.55, { spine: [16, 0, 0], head: [2, 0, 0] }],
      [0.9, { spine: [16, 0, 0], head: [2, 0, 0] }], [1.1, { spine: [16, -16, 0], head: [2, -34, 0] }], [1.45, { spine: [16, 0, 0], head: [2, 0, 0] }],
      [1.7, { spine: [16, 0, 0], head: [2, 0, 0] }], [1.9, { spine: [16, -16, 0], head: [2, -34, 0] }], [2.25, { spine: [16, 0, 0], head: [2, 0, 0] }],
      [2.6, { spine: [16, 0, 0], head: [2, 0, 0] }], [2.8, { spine: [16, 16, 0], head: [2, 34, 0] }],
      [3.15, { ...settle({}), hips: [0, 0.84, -0.08] }],
    ],
  }),
  clip({
    id: "A11", name: "Jump", label: "Nhảy tại chỗ", group: "common", isMvp: true,
    jumps: [{ takeoff: 0.45, land: 1.13 }],
    keys: [...standingJump(0.45, 1.13), ...landing(1.13)],
  }),
  clip({
    id: "A12", name: "Land", label: "Tiếp đất", group: "common", starts: "airborne", isMvp: true,
    jumps: [{ takeoff: -0.32, land: 0.32 }],
    keys: [
      [0, { ...STAND, hips: [0, 1, 0], arm: [0.2, 0.2, 0.34], palm: [-0.4, -0.8, 0.2], footL: [0.13, 0.05, 0.02], footR: [-0.13, 0.07, -0.02], heel: 45 }],
      ...landing(0.32),
    ],
  }),
  clip({
    id: "A13", name: "Fall", label: "Ngã", group: "common", ends: "seated", ignoresBall: true,
    travel: [[0, 0, 0], [0.3, 0, -0.18], [0.75, 0, -0.42]],
    keys: [
      [0, READY],
      [0.22, { hips: [0, 0.84, -0.2], pelvis: [-6, 0, 4], spine: [-8, 0, 6], head: [-6, 0, 0], arm: [0.32, 0.12, 0.36], palm: [0, -0.4, 0.8], plantR: [-0.27, 0, 0.05], heelL: -18, heelR: 0, plantL: [0.26, 0.04, 0.2] }],
      [0.45, { hips: [0, 0.52, -0.38], pelvis: [-26, 0, 2], spine: [18, 0, 2], head: [14, 0, 0], arm: [0.3, -0.16, -0.1], plantL: [0.2, 0.02, 0.12], plantR: [-0.22, 0, 0.0], heelL: -12, palm: [0, -1, 0] }],
      [0.68, { ...SEATED, plantL: [0.2, 0, -0.2], plantR: [-0.2, 0, -0.26], hips: [0, 0.165, -0.42] }],
      [0.8, { hips: [0, 0.18, -0.44], spine: [38, 0, 0], head: [16, 0, 0] }],
      [1.05, { ...SEATED, plantL: [0.2, 0, -0.2], plantR: [-0.2, 0, -0.26] }],
    ],
  }),
  clip({
    id: "A14", name: "Dive", label: "Lao người cứu bóng", group: "common", ends: "prone",
    travel: [[0, 0, 0], [0.24, 0, 0.32], [0.42, 0, 0.95], [0.62, 0, 1.62], [0.9, 0, 2.15], [1.15, 0, 2.3]],
    jumps: [{ takeoff: 0.42, land: 0.64 }],
    keys: [
      [0, READY],
      [0.24, { hips: [0, 0.58, 0.02], pelvis: [48, 0, 0], spine: [16, 0, 0], head: [6, 0, 0], arm: [0.02, -0.3, 0.44], plantR: [-0.16, 0, 0.62], heelR: 0, plantL: [0.24, 0, 0.17], heelL: 45 }],
      [0.42, { hips: [0, 0.5, 0], pelvis: [68, 0, 0], spine: [8, 0, 0], arm: [-0.04, -0.12, 0.54], palm: [0, -0.7, 0.4], plantR: [-0.16, 0, 0.62], heelR: 58, footL: [0.13, 0.28, -0.9], heelL: 110, knee: 4 }],
      [0.56, { hips: [0, 0.38, 0], pelvis: [82, 0, 0], spine: [-6, 0, 0], arm: [-0.02, -0.14, 0.54], palm: [0, -1, 0.1], footR: [-0.13, 0.32, -0.98], footL: [0.13, 0.38, -1.0], heel: 135 }],
      [0.68, { hips: [0, 0.27, 0], pelvis: [88, 0, 0], spine: [-14, 0, 0], arm: [0.06, -0.26, 0.4], palm: [0, -1, 0], flex: -50, curl: 5, footL: [0.13, 0.32, -1.02], footR: [-0.13, 0.27, -1.02], heel: 150 }],
      [0.92, { ...PRONE, footL: [0.12, 0.16, -1.03], footR: [-0.12, 0.12, -1.03] }],
      [1.15, PRONE],
    ],
    station: { at: [6.5, 0] },
  }),
  clip({
    id: "A15", name: "Get Up", label: "Đứng dậy", group: "common", starts: "prone", isMvp: true,
    travel: [[0, 0, 0], [0.45, 0, -0.1], [0.95, 0, 0.12]],
    keys: [
      [0, PRONE],
      [0.34, { hips: [0, 0.36, -0.08], pelvis: [66, 0, 0], spine: [8, 0, 0], head: [10, 0, 0], arm: [0.08, -0.42, 0.06], palm: [0, -1, 0], flex: -70, plantL: [0.13, 0, -0.66], heelL: 70, plantR: [-0.16, 0.1, -0.45], heelR: 60 }],
      [0.58, { hips: [0, 0.44, -0.08], pelvis: [52, 0, 0], spine: [18, 0, 0], arm: [0.08, -0.44, 0.16], flex: -40, plantR: [-0.18, 0, 0.16], heelR: 0, plantL: [0.15, 0, -0.5], heelL: 62 }],
      [0.86, { hips: [0, 0.68, -0.06], pelvis: [38, 0, 0], spine: [18, 0, 0], arm: [0.08, -0.4, 0.26], palm: [-0.6, 0, 0.4], flex: 0, plantR: [-0.22, 0, 0.17], plantL: [0.22, 0.07, -0.1], heelL: 30 }],
      [1.15, settle({ footL: [0.25, 0, 0.12], footR: [-0.22, 0, 0.05] })],
    ],
  }),
  clip({
    id: "A16", name: "Celebrate", label: "Ăn mừng", group: "common", isMvp: true, ignoresBall: true,
    jumps: [{ takeoff: 0.42, land: 0.94 }],
    keys: [
      [0, STAND],
      [0.24, { hips: [0, 0.72, -0.1], pelvis: [26, 0, 0], spine: [16, 0, 0], arm: [0.12, -0.2, 0.2], elbow: [0.4, -0.6, -0.7], palm: [-1, 0, 0], curl: 95 }],
      [0.42, { hips: [0, 1.05, 0], pelvis: [-2, 0, 0], spine: [-8, 0, 0], head: [-14, 0, 0], arm: [0.2, 0.5, 0.12], palm: [-0.4, 0, 0.9], plantL: [0.12, 0, 0.13], plantR: [-0.12, 0, 0.11], heel: 55 }],
      [0.68, { arm: [0.24, 0.56, 0.06], footL: [0.14, 0.26, -0.26], footR: [-0.14, 0.2, -0.2], heel: 60, spine: [-12, 0, 0] }],
      [0.94, { hips: [0, 0.98, 0], pelvis: [6, 0, 0], spine: [2, 0, 0], footL: [0.15, 0, 0.12], footR: [-0.15, 0, 0.1], heel: 30 }],
      [1.1, { hips: [0, 0.78, -0.08], pelvis: [18, 0, 0], spine: [16, 0, 0], head: [0, 0, 0], arm: [0.1, -0.12, 0.26], elbow: [0.5, -0.6, -0.6], heel: 0 }],
      [1.35, { hips: [0, 0.92, -0.02], pelvis: [4, 0, 0], spine: [-4, 0, 0], arm: [0.12, 0.12, 0.26], elbow: [0.6, -0.7, -0.2], palm: [-0.4, 0, -0.9] }],
      [1.55, { arm: [0.1, -0.16, 0.28], elbow: [0.5, -0.6, -0.6], spine: [14, 0, 0], hips: [0, 0.88, -0.04] }],
      [2.1, settle({ footL: [0.15, 0, 0.12], footR: [-0.15, 0, 0.1] }, STAND)],
    ],
  }),
  clip({
    id: "A17", name: "Disappointed", label: "Thất vọng", group: "common", isMvp: true, ignoresBall: true,
    keys: [
      [0, STAND],
      // Tay đi vòng ra trước ngực rồi mới lên đầu: đi thẳng thì cổ tay lướt sát khớp vai và cả cánh tay lật trong một khung hình.
      [0.28, { arm: [0.13, -0.1, 0.3] }],
      // Hai tay ôm hai bên đầu, lòng bàn tay áp lên tóc trên tai, ngón hướng ra sau. Đầu to nên tay phải đi theo từng nhịp ngửa, cúi, lắc của đầu: đứng yên thì ngón cắm vào sọ.
      [0.5, { hips: [0, 0.94, -0.03], pelvis: [6, 0, 0], spine: [-6, 0, 0], head: [-22, 0, 0], ...HEAD_HOLD, arm: [0.019, 0.236, 0.063], palm: [-0.78, 0.07, 0.62], flex: -39, curl: 8 }],
      [0.8, { ...HEAD_HOLD, arm: [0.019, 0.204, 0.115], palm: [-0.85, -0.2, 0.48], flex: -34 }],
      [1.1, { spine: [10, 0, 0], head: [22, 0, 0], ...HEAD_HOLD, arm: [0.019, 0.152, 0.16], palm: [-0.88, -0.44, 0.21], flex: -32 }],
      [1.4, { head: [26, 16, 0], ...HEAD_HOLD, armL: [0.046, 0.139, 0.112], palmL: [-0.71, -0.68, -0.18], flexL: -29, armR: [-0.024, 0.139, 0.228], palmR: [-0.81, -0.49, 0.32], flexR: -46 }],
      [1.55, { ...HEAD_HOLD, arm: [0.019, 0.137, 0.18], palm: [-0.88, -0.42, 0.22], flex: -32 }],
      [1.7, { head: [26, -16, 0], ...HEAD_HOLD, armL: [-0.025, 0.135, 0.237], palmL: [-0.8, -0.49, 0.35], flexL: -47, armR: [0.047, 0.135, 0.122], palmR: [-0.75, -0.64, -0.16], flexR: -26 }],
      [1.92, { arm: [0.13, -0.1, 0.3] }],
      [2.15, { hips: [0, 0.93, -0.03], pelvis: [8, 0, 0], spine: [24, 0, 0], head: [36, 0, 0], arm: [0.08, -0.55, 0.12], elbow: [0.3, -0.5, -0.8], palm: [-1, 0, 0], flex: 5 }],
      [2.7, { spine: [22, 4, 0], head: [34, 8, 0] }],
      [3.2, STAND],
    ],
  }),
  clip({
    id: "A18", name: "Look At Ball", label: "Quan sát bóng", group: "common",
    keys: [
      [0, READY],
      [0.6, { hips: [0, 0.86, -0.08], pelvis: [16, 0, 0], spine: [8, 0, 0], head: [-14, 10, 0], heel: 4 }],
      [1.4, { hips: [0.02, 0.86, -0.08], spine: [6, 6, 0] }],
      [2.2, { hips: [-0.02, 0.84, -0.08], spine: [10, -6, 0], head: [-6, -10, 0] }],
      [2.8, READY],
    ],
    station: { at: [5, 0] },
    ball: { feed: { from: [-7, 1.6, 2.5], to: [8.5, 0.105, -2.5], time: 1.9 } },
  }),
];

/** Ngồi dậy sau khi ngã ngửa; không nằm trong danh sách vì chỉ dùng để nối tiếp A13. */
export const GET_UP_FROM_SEAT = clip({
  id: "A15S", name: "Get Up From Seat", label: "Đứng dậy từ tư thế ngồi", group: "common", starts: "seated",
  travel: [[0, 0, 0], [0.9, 0, 0.18]],
  keys: [
    [0, SEATED],
    [0.3, { hips: [0, 0.24, -0.36], pelvis: [10, 0, 0], spine: [40, 0, 0], arm: [0.1, -0.36, 0.3], palm: [-0.6, -0.6, 0], flex: 0, plantL: [0.2, 0, 0.14], plantR: [-0.2, 0, 0.1], heel: 8 }],
    [0.6, { hips: [0, 0.5, -0.2], pelvis: [42, 0, 0], spine: [24, 0, 0], arm: [0.04, -0.34, 0.42], heel: 14 }],
    [1.0, settle({ plantL: [0.22, 0, 0.2], plantR: [-0.22, 0, 0.16] })],
  ],
});

/** Bước ngang sang phải, bản lật của A09 cho điều khiển tự do. */
export const SHUFFLE_RIGHT = clip({
  id: "A09R", name: "Side Shuffle Right", label: "Di chuyển ngang sang phải", group: "common", loop: true, duration: 0.52, velocity: [-2.2, 0],
  keys: mirrorKeys(shuffle),
});

/**
 * Dáng di chuyển chỉ dùng khi điều khiển tự do, không có trong tài liệu: nước rút, bốn hướng chạy
 * chéo và bước đổi chân khi xoay người tại chỗ. Mã nối tiếp dãy A.
 */
export const LOCOMOTION_CLIPS: ClipDef[] = [
  clip({
    id: "A19", name: "Sprint", label: "Chạy nước rút", group: "common", loop: true, duration: 0.56, velocity: [0, 6.4],
    keys: gait({ cycle: 0.56, speed: 6.4, direction: [0, 1], duty: 0.26, halfWidth: 0.06, lift: 0.36, strike: 4, push: 58, hipHeight: 0.9, bounce: 0.034, pelvis: 19, spine: 11, sway: 12, ...SPRINT_ARMS }),
  }),
  clip({ id: "A20", name: "Run Forward Left", label: "Chạy chéo tới trái", group: "common", loop: true, duration: 0.62, velocity: [4 * DIAGONAL, 5 * DIAGONAL], keys: runForwardLeft }),
  clip({ id: "A21", name: "Run Forward Right", label: "Chạy chéo tới phải", group: "common", loop: true, duration: 0.62, velocity: [-4 * DIAGONAL, 5 * DIAGONAL], keys: mirrorKeys(runForwardLeft) }),
  clip({ id: "A22", name: "Run Backward Left", label: "Chạy chéo lùi trái", group: "common", loop: true, duration: 0.6, velocity: [4 * DIAGONAL, -3 * DIAGONAL], keys: runBackwardLeft }),
  clip({ id: "A23", name: "Run Backward Right", label: "Chạy chéo lùi phải", group: "common", loop: true, duration: 0.6, velocity: [-4 * DIAGONAL, -3 * DIAGONAL], keys: mirrorKeys(runBackwardLeft) }),
  clip({ id: "A24", name: "Pivot Steps", label: "Đổi chân xoay người", group: "common", loop: true, keys: pivotSteps }),
];
