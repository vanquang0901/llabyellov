import type { ClipDef } from "../clip-types";
import type { Key } from "../pose";
import { HIT, launchKeys, spike, TAKEOFF } from "./attack";
import { landing } from "./common";
import { clip, footsteps, READY, settle, STAND } from "./poses";

const FEET = { footL: [0.15, 0, 0.12], footR: [-0.15, 0, 0.1] } as const;
const FIST_IN = [-1, 0.2, 0.1] as const;
const ATTACK_JUMP = { takeoff: TAKEOFF, land: 1.04 };

/** Chạy sang vị trí kế tiếp theo hướng bất kỳ rồi quay lại mặt lưới. */
function rotateTo(x: number, z: number): Pick<ClipDef, "keys" | "travel" | "turn"> {
  const distance = Math.hypot(x, z);
  const yaw = Math.atan2(x, z);
  const turnTo = (yaw * 180) / Math.PI;
  const at = (along: number, side: 1 | -1) =>
    [Math.sin(yaw) * along + Math.cos(yaw) * 0.08 * side, Math.cos(yaw) * along - Math.sin(yaw) * 0.08 * side + 0.08] as const;
  const [d1, d2, d3, d4] = [0.18, 0.43, 0.68, 0.9].map((part) => part * distance);
  const travelled: [number, number][] = [[0, 0], [0.3, 0.1], [0.56, 0.33], [0.82, 0.6], [1.08, 0.84], [1.34, 0.98], [1.5, 1]];
  const arms = (time: number, isLeftForward: boolean): Key => [time, {
    hips: [0, 0.9, 0], pelvis: [12, 0, 0], spine: [8, isLeftForward ? -8 : 8, 0], head: [0, 0, 0],
    armL: isLeftForward ? [-0.03, -0.18, 0.34] : [0.14, -0.34, -0.18],
    armR: isLeftForward ? [0.14, -0.34, -0.18] : [-0.03, -0.18, 0.34],
    palm: [-1, 0, 0.2], curl: 45, knee: 5,
  }];
  return {
    travel: travelled.map(([time, part]) => [time, x * part, z * part] as const),
    turn: [[0, 0], [0.12, 0], [0.42, turnTo], [1.1, turnTo], [1.5, 0]],
    keys: [
      [0, settle({ plantL: [0.24, 0, 0.12], plantR: [-0.24, 0, 0.06] })],
      ...footsteps("R", [{ land: 0, lift: 0.06, at: [-0.24, 0.06] }, { land: 0.32, lift: 0.48, at: at(d1, -1), toe: -turnTo }, { land: 0.84, lift: 1.0, at: at(d3, -1), toe: -turnTo }, { land: 1.5, lift: 1.7, at: [x - 0.24, z + 0.06] }], { height: 0.15 }),
      ...footsteps("L", [{ land: 0, lift: 0.3, at: [0.24, 0.12] }, { land: 0.58, lift: 0.72, at: at(d2, 1), toe: turnTo }, { land: 1.08, lift: 1.12, at: at(d4, 1), toe: turnTo * 0.7 }, { land: 1.36, lift: 1.7, at: [x + 0.24, z + 0.12] }], { height: 0.15 }),
      arms(0.32, false), arms(0.58, true), arms(0.84, false), arms(1.1, true),
      [1.75, settle({ plantL: [x + 0.24, 0, z + 0.12], plantR: [x - 0.24, 0, z + 0.06] })],
    ],
  };
}

const HUG_RADIUS = 1.05;
const huddle = Array.from({ length: 5 }, (_, i) => {
  const angle = ((i + 1) / 6) * Math.PI * 2;
  // Mọi người đứng thành vòng tròn, mặt quay vào tâm.
  return {
    clip: "E07", delay: 0.04 * ((i * 2) % 5),
    offset: [Math.sin(angle) * HUG_RADIUS, HUG_RADIUS - Math.cos(angle) * HUG_RADIUS] as const,
    yaw: (-angle * 180) / Math.PI,
  };
});

export const SPECIAL_CLIPS: ClipDef[] = [
  clip({
    id: "E01", name: "Fake Spike", label: "Giả đập bóng", group: "special", starts: "planted", jumps: [ATTACK_JUMP], leadIn: "O02", station: { at: [1.55, 0.6] }, roles: ["middle"],
    travel: [[0, 0, 0], [TAKEOFF, 0, 0.1], [1.04, 0, 0.45]],
    keys: [
      ...launchKeys(),
      [0.44, { hips: [0, 1, 0.02], pelvis: [-8, -20, 0], spine: [-12, -24, 4], head: [-4, 10, 0], armL: [0.06, 0.48, 0.3], armR: [0.16, 0.2, -0.1], elbowR: [0.75, 0.25, -0.6], palmR: [0.2, 0.3, 0.9], footL: [0.12, 0.16, -0.18], footR: [-0.13, 0.26, -0.3], heel: 60 }],
      // Vung hụt: tay hạ xuống trước người, không vươn lên chạm bóng.
      [0.62, { pelvis: [2, 0, 0], spine: [12, 6, 0], armR: [0.04, 0.16, 0.42], palmR: [0, -0.5, 0.9], armL: [0.1, -0.1, 0.3], footL: [0.12, 0.12, -0.05], footR: [-0.12, 0.13, -0.1] }],
      [0.8, { armR: [0.04, -0.2, 0.4], armL: [0.1, -0.24, 0.26], head: [-4, 40, 0] }],
      ...landing(1.04),
    ],
    ball: { feed: { from: [1.0, 2.1, -0.6], time: 1.2 }, shot: { to: [-6, -1.2], speed: 21, topspin: 30 } },
    partners: [{ clip: "O07", offset: [2.75, 0], delay: 0.55, hitsBall: true }, { clip: "S05", offset: [-1.3, 0.55], yaw: 90, delay: -0.65 }],
  }),
  clip({
    id: "E02", name: "Fake Set", label: "Giả chuyền bóng", group: "special", jumps: [{ takeoff: 0.36, land: 0.94 }], station: { at: [1.0, -1.3], facing: 90 }, roles: ["setter"],
    keys: [
      [0, settle({ plantL: [0.16, 0, 0.06], plantR: [-0.16, 0, 0.2] })],
      [0.18, { hips: [0, 0.68, -0.1], pelvis: [28, 0, 0], spine: [12, 0, 0], head: [-14, 0, 0], arm: [0.02, -0.16, 0.36], palm: [-1, 0, 1], heel: 0 }],
      [0.36, { hips: [0, 1.05, 0.02], pelvis: [2, 0, 0], spine: [-2, 0, 0], head: [-26, 0, 0], arm: [-0.06, 0.24, 0.26], elbow: [0.95, -0.25, 0.55], palm: [-0.45, 0.72, 0.5], flex: -38, curl: 22, plantL: [0.16, 0, 0.06], plantR: [-0.16, 0, 0.2], heel: 54 }],
      [0.52, { hips: [0, 1, 0], arm: [-0.07, 0.36, 0.24], footL: [0.12, 0.08, 0], footR: [-0.12, 0.12, -0.04], heel: 48 }],
      // Rút tay ra, để bóng bay qua đầu tới người phía sau.
      [0.7, { arm: [0.16, 0.0, 0.28], palm: [-0.5, -0.6, 0.4], flex: 0, curl: 15, spine: [8, 0, 0] }],
      ...landing(0.94, { footL: [0.16, 0, 0.08], footR: [-0.16, 0, 0.14] }, 0.6),
    ],
    ball: { feed: { from: [5.4, 0.8, -3.2], time: 1.25 }, shot: { to: [1.0, 3.6], toHeight: 2.9, apex: 4.4 } },
    partners: [{ clip: "S01", offset: [-0.1, 2.0], delay: 0.1, hitsBall: true }],
  }),
  clip({
    id: "E03", name: "Quick Attack", label: "Tấn công nhanh", group: "special", ...spike({ cocked: { spine: [-10, -18, 4], armR: [0.15, 0.26, -0.06] }, drift: 0.4 }), leadIn: "O02", station: { at: [1.45, 0.5] }, roles: ["middle"],
    ball: { feed: { from: [0.95, 2.1, -0.7], time: 0.42 }, contact: { at: HIT, by: "rightPalm" }, shot: { to: [-4.6, 1.8], speed: 20, topspin: 26 } },
    partners: [{ clip: "S06", offset: [-1.15, 0.5], yaw: 90, delay: -0.22 }],
  }),
  clip({
    id: "E04", name: "Combination Attack", label: "Tấn công phối hợp", group: "special", ...spike(), leadIn: "O03", station: { at: [1.62, 3.1], facing: -12 }, roles: ["outside", "opposite"],
    ball: { feed: { from: [0.95, 2.1, -0.9], time: 1.25 }, contact: { at: HIT, by: "rightPalm" }, shot: { to: [-5.6, -2.6], speed: 21, topspin: 32 } },
    partners: [{ clip: "E01", offset: [-2.6, 0], yaw: 12, delay: -0.6 }, { clip: "S05", offset: [-4, 0], yaw: 102, delay: -1.25 }],
  }),
  clip({
    id: "E05", name: "Save Teammate", label: "Cứu bóng cho đồng đội", group: "special", station: { at: [4.4, 1], facing: 172 }, roles: ["libero", "outside"],
    // Quay lưng về lưới đuổi theo bóng rồi hất ngược qua đầu.
    travel: [[0, 0, 0], [0.26, 0, 0.36], [0.5, 0, 1.12], [0.74, 0, 1.94], [1.02, 0, 2.75], [1.4, 0, 3.1], [1.75, 0, 3.15]],
    keys: [
      [0, READY],
      ...footsteps("L", [{ land: 0, lift: 0.04, at: [0.27, 0.17] }, { land: 0.26, lift: 0.5, at: [0.09, 0.6] }, { land: 0.76, lift: 1.12, at: [0.12, 2.2] }, { land: 1.5, lift: 1.9, at: [0.27, 3.32] }], { height: 0.2 }),
      ...footsteps("R", [{ land: 0, lift: 0.24, at: [-0.27, 0.05] }, { land: 0.52, lift: 0.72, at: [-0.09, 1.4] }, { land: 1.02, lift: 1.9, at: [-0.22, 3.2] }], { height: 0.2 }),
      [0.26, { hips: [0, 0.86, 0], pelvis: [22, 0, 0], spine: [10, 0, 0], head: [-12, 0, 0], armL: [0.12, -0.36, -0.2], armR: [0.0, -0.2, 0.36], palm: [-1, 0, 0.2], curl: 45 }],
      [0.52, { armL: [0.0, -0.2, 0.36], armR: [0.12, -0.36, -0.2] }],
      [0.82, { hips: [0, 0.74, 0], pelvis: [32, 0, 0], spine: [14, 0, 0], arm: [-0.14, -0.38, 0.4], palm: [-0.55, 0.8, 0], elbow: [0.2, -1, 0], curl: 65 }],
      [1.06, { hips: [0, 0.56, 0.02], pelvis: [30, 0, 0], spine: [10, 0, 0], head: [-16, 0, 0], arm: [-0.165, -0.24, 0.52], heelL: 58 }],
      [1.24, { hips: [0, 0.66, 0.06], pelvis: [6, 0, 0], spine: [-14, 0, 0], head: [-36, 0, 0], arm: [-0.165, 0.42, 0.4] }],
      [1.5, { hips: [0, 0.74, 0], pelvis: [16, 0, 0], spine: [4, 0, 0], arm: [-0.04, 0.0, 0.42], palm: [-1, 0, 0], curl: 30 }],
      [1.9, settle({ plantL: [0.27, 0, 3.32], plantR: [-0.22, 0, 3.2] })],
    ],
    ball: { feed: { from: [3.4, 0.8, -1.4], time: 1.5 }, contact: { at: 1.06, by: "forearms" }, shot: { to: [2.2, 0.4], toHeight: 1.2, apex: 5.2 } },
    partners: [{ clip: "D02", offset: [2.2, -1.5], yaw: 180, delay: -0.99 }],
  }),
  clip({
    id: "E06", name: "High Five", label: "Đập tay đồng đội", group: "special", ignoresBall: true, station: { at: [5, 0], facing: 90 },
    keys: [
      [0, STAND],
      [0.34, { hips: [0, 0.96, 0], pelvis: [0, -10, 0], spine: [-2, -14, 0], armR: [0.12, 0.2, 0.06], elbowR: [0.8, -0.4, -0.5], palmR: [0, 0, 1], flexR: -15, curlR: 4 }],
      [0.56, { hips: [0, 0.98, 0.06], pelvis: [2, 6, 0], spine: [4, 10, 0], armR: [-0.13, 0.32, 0.48], palmR: [0, 0, 1], flexR: -4, heelR: 24 }],
      [0.62, { armR: [-0.13, 0.31, 0.48] }],
      [0.86, { spine: [2, 0, 0], armR: [0.06, 0.0, 0.34], palmR: [-0.6, -0.4, 0.5] }],
      [1.3, STAND],
    ],
    partners: [{ clip: "E06", offset: [0.27, 1.19], yaw: 180 }],
  }),
  clip({
    id: "E07", name: "Team Celebration", label: "Ăn mừng tập thể", group: "special", ignoresBall: true, station: { at: [6, 0] },
    jumps: [{ takeoff: 0.42, land: 0.86 }, { takeoff: 1.16, land: 1.6 }],
    keys: [
      [0, STAND],
      ...[0, 0.74].flatMap((start): Key[] => [
        [start + 0.24, { hips: [0, 0.76, -0.08], pelvis: [22, 0, 0], spine: [14, 0, 0], arm: [0.1, -0.1, 0.3], palm: [-0.8, 0, 0.4], curl: 60, footL: FEET.footL, footR: FEET.footR, heel: 0 }],
        [start + 0.42, { hips: [0, 1.04, 0], pelvis: [2, 0, 0], spine: [-4, 0, 0], head: [-10, 0, 0], arm: [0.12, 0.5, 0.2], palm: [-0.2, 0, 1], curl: 10, footL: FEET.footL, footR: FEET.footR, heel: 54 }],
        [start + 0.64, { arm: [0.1, 0.56, 0.2], footL: [0.13, 0.1, 0], footR: [-0.13, 0.14, -0.04], heel: 50 }],
        [start + 0.86, { hips: [0, 0.98, 0], pelvis: [6, 0, 0], spine: [4, 0, 0], arm: [0.14, 0.4, 0.24], footL: FEET.footL, footR: FEET.footR, heel: 30 }],
      ]),
      [1.76, { hips: [0, 0.82, -0.06], pelvis: [18, 0, 0], spine: [14, 0, 0], head: [4, 0, 0], arm: [0.16, 0.06, 0.4], heel: 0 }],
      [2.5, settle(FEET, STAND)],
    ],
    partners: huddle,
  }),
  clip({
    id: "E08", name: "Point Celebration", label: "Ăn mừng ghi điểm", group: "special", ignoresBall: true, station: { at: [4, 0] },
    keys: [
      [0, STAND],
      [0.3, { hips: [0, 0.84, -0.06], pelvis: [16, -14, 0], spine: [10, -18, 0], head: [4, 0, 0], armR: [0.12, 0.1, 0.18], elbowR: [0.7, -0.6, -0.3], palmR: [-0.3, 0, -0.9], curlR: 100, armL: [0.1, -0.36, 0.2], footL: [0.22, 0, 0.26], heel: 0 }],
      [0.48, { hips: [0, 0.76, -0.04], pelvis: [22, 8, 0], spine: [18, 14, 0], armR: [0.02, -0.28, 0.3], elbowR: [0.5, -0.4, -0.9], palmR: [-0.6, 0.6, -0.4] }],
      [0.72, { hips: [0, 0.82, -0.04], spine: [6, 0, 0], head: [-10, 0, 0], armR: [0.06, -0.1, 0.34] }],
      [0.9, { hips: [0, 0.76, -0.04], spine: [20, 12, 0], head: [2, 0, 0], armR: [0.02, -0.3, 0.3] }],
      [1.3, { hips: [0, 0.94, 0], pelvis: [2, 0, 0], spine: [-6, 0, 0], head: [-10, 0, 0], armR: [0.16, 0.5, 0.16], elbowR: [0.7, -0.2, 0.4], palmR: [-0.4, 0, 0.9], armL: [0.14, -0.4, 0.14] }],
      [1.6, { armR: [0.16, 0.52, 0.14] }],
      [2.1, settle({ footL: [0.22, 0, 0.26], footR: STAND.footR }, STAND)],
    ],
  }),
  clip({
    id: "E09", name: "Apologize", label: "Xin lỗi đồng đội", group: "special", ignoresBall: true, station: { at: [5, 0], facing: 150 },
    keys: [
      [0, STAND],
      // Lòng bàn tay xoay ra trước rồi úp vào ngực đều qua phía dưới: nội suy thẳng giữa hai hướng ngược nhau thì bàn tay lật trong một khung hình.
      [0.2, { palmR: [-0.85, -0.5, 0.2] }],
      [0.4, { spine: [6, 0, 0], head: [6, 0, 0], armR: [0.06, 0.06, 0.4], elbowR: [0.7, -0.7, -0.1], palmR: [0, 0.1, 1], flexR: -20, curlR: 4 }],
      [0.75, { armR: [0.08, 0.08, 0.4], palmR: [0, 0.1, 1], head: [4, 0, 0] }],
      [0.92, { palmR: [-0.5, -0.85, 0.1] }],
      [1.1, { armR: [-0.16, -0.12, 0.2], elbowR: [0.9, -0.4, 0], palmR: [-0.2, 0, -1], flexR: 0, curlR: 10 }],
      [1.45, { hips: [0, 0.985, -0.06], pelvis: [16, 0, 0], spine: [20, 0, 0], head: [32, 0, 0], armR: [-0.16, -0.12, 0.22] }],
      [1.75, { hips: [0, 0.985, -0.06], pelvis: [16, 0, 0], head: [32, 0, 0] }],
      [2.4, STAND],
    ],
  }),
  clip({
    id: "E10", name: "Rotate Position", label: "Di chuyển xoay vòng", group: "special", ...rotateTo(3, 0), ignoresBall: true, station: { at: [6.6, -3] },
    // Cả đội xoay một vị trí theo chiều kim đồng hồ: 1 → 6 → 5 → 4 → 3 → 2 → 1.
    partners: [
      { clip: "E10", offset: [3, 0] }, { clip: "E10F", offset: [6, 0] },
      { clip: "E10R", offset: [6, 3.8] }, { clip: "E10R", offset: [3, 3.8] }, { clip: "E10B", offset: [0, 3.8] },
    ],
  }),
  clip({
    id: "E11", name: "Substitute", label: "Thay người", group: "special", ignoresBall: true, station: { at: [4.6, -2.6], facing: -90 },
    travel: [[0, 0, 0], [0.3, 0, 0.3], [0.56, 0, 0.98], [0.82, 0, 1.76], [1.08, 0, 2.5], [1.36, 0, 2.98], [1.6, 0, 3.1]],
    keys: [
      [0, STAND],
      ...footsteps("L", [{ land: 0, lift: 0.04, at: [0.12, 0.13] }, { land: 0.3, lift: 0.52, at: [0.09, 0.55] }, { land: 0.82, lift: 1.04, at: [0.09, 2.0] }, { land: 1.36, lift: 1.9, at: [0.12, 3.23] }], { height: 0.15 }),
      ...footsteps("R", [{ land: 0, lift: 0.26, at: [-0.12, 0.11] }, { land: 0.56, lift: 0.78, at: [-0.09, 1.25] }, { land: 1.08, lift: 1.3, at: [-0.09, 2.72] }, { land: 1.6, lift: 1.9, at: [-0.12, 3.21] }], { height: 0.15 }),
      [0.3, { hips: [0, 0.92, 0], pelvis: [10, 0, 0], spine: [6, 6, 0], armL: [0.12, -0.36, -0.16], armR: [0.0, -0.2, 0.32], curl: 40 }],
      [0.56, { hips: [0, 0.92, 0], spine: [6, -8, 0], armL: [0.0, -0.2, 0.32], armR: [0.2, 0.02, 0.1], elbowR: [0.7, -0.6, -0.4], palmR: [0, 0, 1], curlR: 6 }],
      [0.8, { spine: [4, 2, 0], armR: [0.3, 0.2, 0.42], palmR: [0.1, 0, 1], flexR: -6, armL: [0.1, -0.34, -0.12] }],
      [1.08, { hips: [0, 0.92, 0], spine: [6, 6, 0], armR: [0.24, -0.2, -0.12], palmR: [-1, 0, 0.2], flexR: 0, armL: [0.0, -0.2, 0.32] }],
      [1.36, { hips: [0, 0.93, -0.02], pelvis: [4, 0, 0], arm: [0.08, -0.46, 0.18] }],
      [1.9, settle({ plantL: [0.12, 0, 3.23], plantR: [-0.12, 0, 3.21] }, STAND)],
    ],
    partners: [{ clip: "E11", offset: [-0.99, 4.14], yaw: 180 }],
  }),
  clip({
    id: "E12", name: "Match Victory", label: "Ăn mừng chiến thắng", group: "special", ignoresBall: true, station: { at: [4.5, 0] },
    jumps: [{ takeoff: 0.42, land: 1.06 }, { takeoff: 1.4, land: 1.9 }],
    keys: [
      [0, STAND],
      [0.22, { hips: [0, 0.68, -0.12], pelvis: [30, 0, 0], spine: [18, 0, 0], arm: [0.2, -0.38, -0.3], palm: [-0.6, 0, -0.8], curl: 90, footL: FEET.footL, footR: FEET.footR, heel: 0 }],
      // Tay vung xuống qua hông rồi ra trước mới lên: đi thẳng từ sau lên thì cổ tay lướt sát khớp vai và cả cánh tay lật trong một khung hình.
      [0.28, { arm: [0.2, -0.52, 0], palm: [-0.8, 0, 0.3] }],
      [0.34, { arm: [0.22, -0.1, 0.48], palm: [-0.6, 0, 0.6] }],
      [0.42, { hips: [0, 1.05, 0], pelvis: [0, 0, 0], spine: [-8, 0, 0], head: [-16, 0, 0], arm: [0.26, 0.46, 0.14], palm: [-0.3, 0, 0.9], footL: FEET.footL, footR: FEET.footR, heel: 55 }],
      [0.74, { spine: [-16, 0, 0], arm: [0.32, 0.52, 0.04], footL: [0.18, 0.34, -0.34], footR: [-0.18, 0.34, -0.34], heel: 74, knee: 16 }],
      [1.06, { hips: [0, 0.98, 0], pelvis: [6, 0, 0], spine: [0, 0, 0], arm: [0.28, 0.4, 0.14], footL: FEET.footL, footR: FEET.footR, heel: 32, knee: 8 }],
      // Nắm tay kéo về trước ngực thì lòng bàn tay quay vào trong: để nguyên hướng ra trước thì nó song song cẳng tay và bàn tay lật trong một khung hình.
      [1.22, { hips: [0, 0.74, -0.1], pelvis: [26, 0, 0], spine: [14, 0, 0], arm: [0.16, 0.02, 0.3], palm: FIST_IN, heel: 0 }],
      [1.4, { hips: [0, 1.05, 0], pelvis: [0, -8, 0], spine: [-6, -10, 0], armR: [0.16, 0.56, 0.12], palmR: [-0.3, 0, 0.9], armL: [0.12, 0.06, 0.32], footL: FEET.footL, footR: FEET.footR, heel: 55 }],
      [1.65, { armR: [0.14, 0.58, 0.12], footL: [0.13, 0.16, 0.06], footR: [-0.13, 0.3, -0.3], heel: 60 }],
      [1.9, { hips: [0, 0.98, 0], pelvis: [6, 0, 0], spine: [2, 0, 0], armR: [0.16, 0.44, 0.16], footL: FEET.footL, footR: FEET.footR, heel: 32 }],
      [2.08, { hips: [0, 0.8, -0.06], pelvis: [16, 0, 0], spine: [10, 0, 0], arm: [0.14, 0.0, 0.32], palm: FIST_IN, heel: 0 }],
      [2.4, { hips: [0, 0.97, 0], pelvis: [-2, 0, 0], spine: [-14, 0, 0], head: [-26, 0, 0], arm: [0.42, 0.34, 0.06], palm: [-0.2, 0.8, 0.4], curl: 20 }],
      [2.9, { spine: [-15, 0, 0], arm: [0.43, 0.36, 0.04] }],
      [3.5, settle(FEET, STAND)],
    ],
  }),
  clip({
    id: "E13", name: "Match Defeat", label: "Phản ứng khi thua", group: "special", ignoresBall: true, station: { at: [4.5, 0] },
    keys: [
      [0, STAND],
      [0.5, { hips: [0, 0.92, -0.04], pelvis: [8, 0, 0], spine: [16, 0, 0], head: [30, 0, 0], arm: [0.08, -0.54, 0.12] }],
      [1.0, { hips: [0, 0.6, -0.06], pelvis: [12, 0, 0], spine: [22, 0, 0], head: [32, 0, 0], footL: [0.14, 0, 0.2], footR: [-0.14, 0, -0.42], heelR: 66, arm: [0.1, -0.46, 0.24], palm: [-0.7, -0.5, 0] }],
      // Quỳ hai gối, tay chống đùi.
      [1.45, { hips: [0, 0.5, -0.08], pelvis: [10, 0, 0], spine: [30, 0, 0], head: [42, 0, 0], footL: [0.14, 0.0, -0.48], footR: [-0.14, 0, -0.48], heel: 70, arm: [0.0, -0.44, 0.04], palm: [-0.2, -1, 0], elbow: [0.8, -0.3, -0.4] }],
      [2.0, { hips: [0, 0.42, -0.2], pelvis: [22, 0, 0], spine: [40, 0, 0], head: [58, 0, 0], arm: [-0.02, -0.45, -0.08] }],
      [2.7, { hips: [0, 0.42, -0.2], spine: [38, 0, 0], head: [54, 0, 0], footL: [0.14, 0.0, -0.48], heel: 70 }],
      [3.15, { hips: [0, 0.56, -0.08], pelvis: [22, 0, 0], spine: [22, 0, 0], head: [20, 0, 0], footL: [0.16, 0, 0.22], heelL: 0, footR: [-0.14, 0, -0.48], heelR: 66, arm: [0.0, -0.36, 0.34] }],
      [3.8, settle({ footL: [0.16, 0, 0.22], footR: [-0.14, 0, 0.1] }, STAND)],
    ],
  }),
  clip({
    id: "E14", name: "Ball Pickup", label: "Nhặt bóng", group: "special", station: { at: [6, 0] },
    keys: [
      [0, STAND],
      [0.45, { hips: [0, 0.52, -0.16], pelvis: [44, 0, 0], spine: [28, 0, 0], head: [34, 0, 0], arm: [-0.05, -0.5, 0.2], palm: [-1, 0.1, 0], elbow: [0.6, -0.4, -0.6], curl: 18, footL: [0.17, 0, 0.2], footR: [-0.17, 0, -0.08], heelL: 0, heelR: 32 }],
      [0.62, { hips: [0, 0.46, -0.16], pelvis: [48, 0, 0], spine: [32, 0, 0], handL: [0.118, 0.13, 0.42], handR: [-0.118, 0.13, 0.42], palm: [-1, 0.12, 0], flex: 0, curl: 22, footL: [0.17, 0, 0.2], footR: [-0.17, 0, -0.08], heelR: 40 }],
      [1.05, { hips: [0, 0.82, -0.06], pelvis: [18, 0, 0], spine: [12, 0, 0], head: [16, 0, 0], arm: [-0.075, -0.32, 0.36], palm: [-1, 0.12, 0], elbow: [0.7, -0.7, -0.3], heelR: 14 }],
      [1.5, { ...STAND, arm: [-0.075, -0.22, 0.36], palm: [-1, 0.12, 0], elbow: [0.7, -0.8, -0.2], curl: 22, plantL: [0.17, 0, 0.2], plantR: [-0.17, 0, -0.08] }],
    ],
    ball: { onFloor: true, contact: { at: 0.62, by: "palms" } },
  }),
];

/** Các hướng xoay vòng còn lại, chỉ dành cho đồng đội trong E10. */
export const ROTATION_CLIPS: ClipDef[] = [
  clip({ id: "E10F", name: "Rotate Forward", label: "Xoay vòng lên trước", group: "special", ...rotateTo(0, 3.8) }),
  clip({ id: "E10R", name: "Rotate Right", label: "Xoay vòng sang phải", group: "special", ...rotateTo(-3, 0) }),
  clip({ id: "E10B", name: "Rotate Back", label: "Xoay vòng ra sau", group: "special", ...rotateTo(0, -3.8) }),
];
