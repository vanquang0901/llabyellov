import type { BallCue, ClipDef } from "../clip-types";
import { expand, mirrorPose, type Key, type PoseInput } from "../pose";
import { clip, PLATFORM, PRONE, READY, SEATED, settle } from "./poses";

/** Bóng một được đưa về vị trí chuyền hai, sát lưới lệch phải. */
const TO_SETTER = { to: [1.3, -0.8], toHeight: 2.3 } as const;
const SERVE = { from: [-9.2, 2.4, 0.6], time: 1.15 } as const;
/** Cú đập của đối phương, có đường chuyền treo trước để kịp nhìn. */
const spikeFeed = (lane: number, time = 0.42) =>
  ({ from: [-1.2, 3.0, lane], time, setUp: { from: [-1, 2, lane - 1.8], time: 0.95 } }) as const;

const forearms = (at: number, feed: NonNullable<BallCue["feed"]>, apex = 4.6): BallCue => ({
  feed, contact: { at, by: "forearms" }, shot: { ...TO_SETTER, apex },
});

const LOW: PoseInput = { hips: [0, 0.56, -0.16], pelvis: [40, 0, 0], spine: [14, 0, 0], head: [-6, 0, 0], heel: 24, knee: 18 };

/** Lao sang trái; bản sang phải là ảnh lật. */
const sideDiveTravel = [[0, 0, 0], [0.24, 0.42, 0.06], [0.44, 1.05, 0.12], [0.66, 1.6, 0.16], [0.95, 1.95, 0.18]] as const;
const sideDive: Key[] = [
  [0, READY],
  [0.24, { hips: [0.02, 0.56, 0], pelvis: [40, 20, -22], spine: [14, 10, -12], head: [0, 20, 0], arm: [-0.12, -0.3, 0.44], palm: [-0.5, 0.8, 0], plantL: [0.74, 0, 0.22], heelL: 0, toeL: 40, plantR: [-0.27, 0, 0.05], heelR: 48, curl: 40 }],
  [0.44, { hips: [0, 0.44, 0], pelvis: [58, 52, -20], spine: [6, 14, -10], head: [-4, 40, 0], ...PLATFORM, arm: [-0.15, -0.24, 0.52], plantL: [0.74, 0, 0.22], heelL: 60, toeL: 46, footR: [-0.72, 0.24, -0.3], heelR: 105, toeR: -50, knee: 6 }],
  [0.58, { hips: [0, 0.3, 0], pelvis: [76, 70, -8], spine: [-4, 6, 0], arm: [-0.1, -0.14, 0.54], palm: [-0.4, -0.6, 0], footL: [-0.86, 0.3, -0.12], heelL: 140, toeL: 72, footR: [-0.9, 0.26, -0.44], heelR: 145, toeR: -72 }],
  [0.72, { hips: [0, 0.19, 0], pelvis: [84, 78, 0], spine: [-14, 0, 0], arm: [0.06, -0.12, 0.34], palm: [0, -1, 0], flex: -40, elbow: [0.7, 0.4, -0.4], curl: 5, footL: [-0.98, 0.2, -0.08], footR: [-1.0, 0.16, -0.34], heel: 160 }],
  [0.95, { hips: [0, 0.14, 0], pelvis: [86, 90, 0], spine: [-14, 0, 0], head: [6, 90, 0], arm: [0.2, -0.13, 0.14], palm: [0, -1, 0], elbow: [1, 0.1, -0.7], flex: -25, footL: [-1.04, 0.06, -0.12], footR: [-1.04, 0.06, 0.12], heel: 165, toeL: 90, toeR: -90, knee: 4 }],
];
const mirrored = (keys: Key[]): Key[] => keys.map(([time, pose]) => [time, mirrorPose(expand(pose))]);

export const RECEIVE_CLIPS: ClipDef[] = [
  clip({
    id: "D01", name: "Receive Ready", label: "Sẵn sàng đỡ bóng", group: "receive", loop: true, station: { at: [6.6, 0] }, roles: ["libero", "outside"],
    keys: [
      [0, { ...READY, ...LOW, hips: [0, 0.7, -0.14], arm: [0.0, -0.36, 0.42], palm: [-0.6, 0.7, 0.2] }],
      [0.4, { hips: [0.03, 0.67, -0.14], heelR: 32, heelL: 18 }],
      [0.8, { hips: [0, 0.7, -0.14], heel: 24 }],
      [1.2, { hips: [-0.03, 0.67, -0.14], heelL: 32, heelR: 18 }],
      [1.6, { ...READY, ...LOW, hips: [0, 0.7, -0.14], arm: [0.0, -0.36, 0.42], palm: [-0.6, 0.7, 0.2] }],
    ],
  }),
  clip({
    id: "D02", name: "Forearm Pass", label: "Đệm bóng", group: "receive", station: { at: [6.6, 0.4], facing: -4 }, isMvp: true, roles: ["libero", "outside"],
    keys: [
      [0, READY],
      [0.34, { hips: [0, 0.68, -0.14], pelvis: [34, 0, 0], spine: [16, 0, 0], head: [2, 0, 0], ...PLATFORM, arm: [-0.165, -0.38, 0.42], heel: 14 }],
      [0.55, { hips: [0, 0.76, -0.08], pelvis: [30, 0, 0], spine: [14, 0, 0], ...PLATFORM, heel: 16 }],
      // Chân đạp lên trước, hai tay đưa theo bóng sau một nhịp; mắt dõi theo bóng rồi mới buông tay về thế chờ.
      [0.66, { hips: [0, 0.84, -0.03], pelvis: [24, 0, 0], spine: [10, 0, 0], head: [-8, 0, 0], arm: [-0.165, -0.21, 0.54], heel: 26 }],
      [0.82, { hips: [0, 0.88, 0], pelvis: [18, 0, 0], spine: [7, 0, 0], head: [-16, 0, 0], arm: [-0.165, -0.11, 0.55], heel: 30 }],
      [1.02, { hips: [0, 0.84, -0.06], pelvis: [22, 0, 0], spine: [14, 0, 0], head: [-8, 0, 0], arm: [-0.09, -0.22, 0.47], palm: [-0.6, 0.7, 0.2], curl: 36, heel: 14 }],
      [1.3, READY],
    ],
    ball: forearms(0.55, SERVE),
  }),
  clip({
    id: "D03", name: "Low Dig", label: "Cứu bóng thấp", group: "receive", station: { at: [5.6, 1.4], facing: -8 }, roles: ["libero"],
    keys: [
      [0, READY],
      [0.24, { ...LOW, hips: [0, 0.46, -0.14], pelvis: [46, 0, 0], ...PLATFORM, arm: [-0.165, -0.42, 0.4], footL: [0.36, 0, 0.26], footR: [-0.32, 0, -0.06], heelR: 46, heelL: 6 }],
      [0.4, { ...LOW, hips: [0, 0.4, -0.1], pelvis: [48, 0, 0], ...PLATFORM, arm: [-0.165, -0.36, 0.45], footL: [0.36, 0, 0.26], footR: [-0.32, 0, -0.06], heelR: 54, heelL: 6 }],
      // Sau khi chạm, người trôi tiếp về phía chân trước rồi mới dựng dậy; đầu ngẩng theo bóng.
      [0.56, { hips: [0, 0.45, -0.04], pelvis: [42, 0, 0], head: [-14, 0, 0], arm: [-0.165, -0.22, 0.53], heelR: 62 }],
      [0.85, { hips: [0, 0.54, -0.08], pelvis: [36, 0, 0], head: [-10, 0, 0], arm: [-0.1, -0.25, 0.48], palm: [-0.6, 0.7, 0.2], curl: 40, heelR: 40 }],
      [1.3, settle({ footL: [0.36, 0, 0.26], footR: [-0.32, 0, -0.06] })],
    ],
    ball: forearms(0.4, spikeFeed(1.6, 0.44), 4.4),
  }),
  clip({
    id: "D04", name: "High Dig", label: "Cứu bóng cao", group: "receive", station: { at: [7.2, 0], facing: 0 }, roles: ["libero"],
    keys: [
      [0, READY],
      // Lòng bàn tay xoay lên rồi xoay về đều qua phía trong, kẻo có lúc nó song song cẳng tay và bàn tay lật trong một khung hình.
      [0.1, { palm: [-1, 0, 0.5] }],
      [0.22, { hips: [0, 0.84, -0.12], pelvis: [6, 0, 0], spine: [0, 0, 0], head: [-10, 0, 0], arm: [-0.1, 0.18, 0.26], elbow: [0.9, -0.4, 0.4], palm: [-0.2, 0.35, 1], flex: -20, curl: 14 }],
      [0.38, { hips: [0, 0.88, -0.14], pelvis: [-2, 0, 0], spine: [-6, 0, 0], arm: [-0.1, 0.28, 0.26], palm: [-0.2, 0.45, 1], flex: -22, heel: 4 }],
      [0.52, { hips: [0, 0.94, -0.12], pelvis: [2, 0, 0], arm: [-0.06, 0.44, 0.34], palm: [-0.1, 0.2, 1], flex: 0 }],
      [0.8, { palm: [-1, 0, 0.5] }],
      [1.05, READY],
    ],
    ball: { feed: spikeFeed(0.4, 0.5), contact: { at: 0.38, by: "palms" }, shot: { ...TO_SETTER, apex: 4.6 } },
  }),
  clip({
    id: "D05", name: "Left Dive", label: "Lao người sang trái", group: "receive", ends: "prone", keys: sideDive, travel: sideDiveTravel,
    station: { at: [6.4, 0.2] }, isMvp: true, roles: ["libero"],
    ball: { feed: spikeFeed(1.4, 0.46), contact: { at: 0.46, by: "forearms" }, shot: { ...TO_SETTER, apex: 4.2 } },
  }),
  clip({
    id: "D06", name: "Right Dive", label: "Lao người sang phải", group: "receive", ends: "prone", keys: mirrored(sideDive), travel: sideDiveTravel.map(([time, x, z]) => [time, -x, z] as const),
    station: { at: [6.4, -0.2] }, isMvp: true, roles: ["libero"],
    ball: { feed: spikeFeed(-1.0, 0.46), contact: { at: 0.46, by: "forearms" }, shot: { ...TO_SETTER, apex: 4.2 } },
  }),
  clip({
    id: "D07", name: "Forward Dive", label: "Lao người về trước", group: "receive", ends: "prone", station: { at: [6.8, 0] }, roles: ["libero"],
    travel: [[0, 0, 0], [0.24, 0, 0.34], [0.42, 0, 0.92], [0.62, 0, 1.5], [0.95, 0, 2.0], [1.15, 0, 2.1]],
    keys: [
      [0, READY],
      [0.24, { hips: [0, 0.56, 0], pelvis: [50, 0, 0], spine: [16, 0, 0], head: [2, 0, 0], ...PLATFORM, arm: [-0.15, -0.36, 0.42], plantR: [-0.16, 0, 0.62], heelR: 0, plantL: [0.24, 0, 0.17], heelL: 46 }],
      [0.44, { hips: [0, 0.4, 0], pelvis: [68, 0, 0], spine: [6, 0, 0], ...PLATFORM, arm: [-0.165, -0.2, 0.54], plantR: [-0.16, 0, 0.62], heelR: 62, footL: [0.13, 0.2, -0.86], heelL: 112, knee: 5 }],
      [0.58, { hips: [0, 0.3, 0], pelvis: [80, 0, 0], spine: [-6, 0, 0], arm: [-0.14, -0.08, 0.57], footR: [-0.13, 0.24, -0.98], footL: [0.13, 0.32, -0.99], heel: 140 }],
      [0.74, { hips: [0, 0.19, 0], pelvis: [86, 0, 0], spine: [-14, 0, 0], arm: [0.06, -0.12, 0.36], palm: [0, -1, 0], elbow: [0.7, 0.4, -0.4], flex: -40, curl: 5, footL: [0.13, 0.26, -1.02], footR: [-0.13, 0.2, -1.03], heel: 155 }],
      [0.95, { ...PRONE, footL: [0.12, 0.12, -1.04], footR: [-0.12, 0.09, -1.04] }],
      [1.15, PRONE],
    ],
    ball: { feed: { from: [-1.6, 2.7, 0.2], time: 0.8, setUp: { from: [-1.4, 1.9, -1.4], time: 0.8 } }, contact: { at: 0.44, by: "forearms" }, shot: { ...TO_SETTER, apex: 3.8 } },
  }),
  clip({
    id: "D08", name: "Sliding Save", label: "Trượt cứu bóng", group: "receive", ends: "seated", station: { at: [6.6, 0.6] }, roles: ["libero"],
    // Trượt trên hông trái, chân phải duỗi về trước.
    travel: [[0, 0, 0], [0.22, 0, 0.5], [0.42, 0, 1.25], [0.75, 0, 2.05], [1.05, 0, 2.3]],
    keys: [
      [0, READY],
      [0.22, { hips: [0, 0.6, -0.1], pelvis: [22, 0, -8], spine: [20, 0, 0], ...PLATFORM, arm: [-0.15, -0.34, 0.44], plantL: [0.16, 0, 0.6], heelL: 0, footR: [-0.16, 0.08, 0.1], heelR: 20 }],
      [0.42, { hips: [0, 0.24, -0.3], pelvis: [-8, 0, -16], spine: [34, 0, 8], head: [0, 0, 0], ...PLATFORM, arm: [-0.165, -0.24, 0.52], footL: [0.32, 0.03, -0.12], heelL: 70, toeL: 60, kneeL: 55, footR: [-0.14, 0.02, 0.5], heelR: -22, kneeR: 4 }],
      [0.6, { hips: [0, 0.16, -0.38], pelvis: [-14, 0, -14], spine: [30, 0, 8], arm: [-0.165, -0.06, 0.58], footL: [0.34, 0.03, -0.12], heelL: 72, footR: [-0.13, 0.03, 0.48], heelR: -24 }],
      [0.85, { hips: [0, 0.165, -0.42], pelvis: [-18, 0, -6], spine: [30, 0, 4], armL: [0.2, -0.38, -0.16], armR: [0.1, -0.1, 0.4], palm: [0, -1, 0], elbow: [0.4, -0.4, -0.8], curl: 8, flex: -30, footL: [0.26, 0.02, 0.0], heelL: 40, toeL: 30, kneeL: 30, footR: [-0.18, 0, 0.3], heelR: -6 }],
      [1.1, SEATED],
    ],
    ball: { feed: spikeFeed(0.4, 0.5), contact: { at: 0.44, by: "forearms" }, shot: { ...TO_SETTER, apex: 3.8 } },
  }),
  clip({
    id: "D09", name: "Pancake Save", label: "Cứu bóng bằng mu bàn tay", group: "receive", ends: "prone", station: { at: [6.8, 0.4] }, roles: ["libero"],
    travel: [[0, 0, 0], [0.24, 0, 0.36], [0.42, 0, 0.95], [0.62, 0, 1.55], [0.95, 0, 1.95], [1.2, 0, 2.0]],
    keys: [
      [0, READY],
      [0.24, { hips: [0, 0.54, 0], pelvis: [50, 0, 0], spine: [16, 0, 0], head: [2, 0, 0], arm: [0.02, -0.34, 0.44], plantL: [0.16, 0, 0.62], heelL: 0, plantR: [-0.24, 0, 0.05], heelR: 48 }],
      [0.42, { hips: [0, 0.34, 0], pelvis: [70, 0, 0], spine: [6, -6, 0], armR: [0, -0.3, 0.5], armL: [0.2, -0.34, 0.24], palm: [0, -1, 0], flex: -20, curl: 4, plantL: [0.16, 0, 0.62], heelL: 64, footR: [-0.13, 0.2, -0.88], heelR: 115, knee: 5 }],
      [0.6, { hips: [0, 0.17, 0], pelvis: [84, 0, 0], spine: [-6, -8, 0], handR: [-0.2, 0.05, 2.62], armL: [0.22, -0.12, 0.08], palm: [0, -1, 0], flexR: -24, flexL: -40, elbowR: [0.6, 0.5, -0.4], elbowL: [0.5, 1, -0.4], footL: [0.13, 0.24, -1.0], footR: [-0.13, 0.28, -1.0], heel: 150 }],
      [0.8, { hips: [0, 0.14, 0], pelvis: [86, 0, 0], handR: [-0.2, 0.05, 2.72], flexR: -24, footL: [0.13, 0.12, -1.03], footR: [-0.13, 0.14, -1.03], heel: 160 }],
      [1.2, PRONE],
    ],
    ball: { feed: { from: [-1.6, 2.7, 0], time: 0.95, setUp: { from: [-1.4, 1.9, -1.4], time: 0.8 } }, contact: { at: 0.64, by: "rightHandBack" }, shot: { to: [2.6, 0.2], toHeight: 0.6, apex: 1.9 } },
  }),
  clip({
    id: "D10", name: "One-Hand Save", label: "Cứu bóng một tay", group: "receive", station: { at: [6.4, 0.6] }, roles: ["libero"],
    travel: [[0, 0, 0], [0.4, -0.5, 0.42], [0.7, -0.6, 0.5]],
    keys: [
      [0, READY],
      [0.18, { hips: [-0.04, 0.64, -0.06], pelvis: [32, -12, 8], spine: [12, -8, 6], plantL: [0.27, 0, 0.17], heelL: 20, plantR: [-0.62, 0.1, 0.4], heelR: 10, armR: [0.16, -0.2, 0.36], armL: [0.2, -0.2, 0.2] }],
      [0.42, { hips: [-0.06, 0.48, -0.02], pelvis: [44, -22, 14], spine: [12, -10, 10], head: [0, -16, 0], plantL: [0.27, 0, 0.17], heelL: 62, plantR: [-0.94, 0, 0.72], heelR: 0, toeR: 30, armR: [0.16, -0.3, 0.48], palmR: [-0.2, 1, 0.3], flexR: 8, curlR: 70, armL: [0.34, 0.12, -0.2], palmL: [0, -1, 0], knee: 10 }],
      [0.6, { hips: [-0.06, 0.52, 0], armR: [0.12, 0.02, 0.58], armL: [0.36, 0.02, -0.2] }],
      [0.95, { hips: [0, 0.66, -0.06], pelvis: [32, -8, 4], spine: [14, -4, 2], armR: [0.06, -0.2, 0.42], armL: [0.12, -0.24, 0.3], palmL: [-0.6, 0.6, 0.4], curlR: 25, plantR: [-0.94, 0, 0.72], plantL: [0.0, 0.08, 0.4], heelL: 30 }],
      [1.3, settle({ footL: [0.22, 0, 0.1], plantR: [-0.94, 0, 0.72] })],
    ],
    ball: { feed: spikeFeed(-0.6, 0.46), contact: { at: 0.42, by: "rightPalm" }, shot: { ...TO_SETTER, apex: 4.2 } },
  }),
  clip({
    id: "D11", name: "Kneeling Receive", label: "Đỡ bóng tư thế quỳ", group: "receive", station: { at: [6.2, 0.4], facing: -4 }, roles: ["libero"],
    keys: [
      [0, READY],
      [0.3, { hips: [0, 0.5, -0.12], pelvis: [22, 0, 0], spine: [18, 0, 0], ...PLATFORM, arm: [-0.165, -0.36, 0.44], footL: [0.2, 0, 0.34], heelL: 0, footR: [-0.18, 0, -0.4], heelR: 66, kneeR: 6 }],
      [0.48, { hips: [0, 0.47, -0.06], pelvis: [18, 0, 0], spine: [16, 0, 0], ...PLATFORM, arm: [-0.165, -0.3, 0.48] }],
      [0.64, { hips: [0, 0.49, -0.02], pelvis: [12, 0, 0], spine: [12, 0, 0], arm: [-0.165, -0.14, 0.55] }],
      [0.95, { hips: [0, 0.48, -0.06], arm: [-0.14, -0.24, 0.5], footL: [0.2, 0, 0.34], footR: [-0.18, 0, -0.4], heelR: 66, curl: 40 }],
      [1.2, { hips: [0, 0.66, -0.06], pelvis: [30, 0, 0], footR: [-0.22, 0.06, -0.18], heelR: 34 }],
      [1.45, settle({ footL: [0.2, 0, 0.34], footR: [-0.25, 0, 0.0] })],
    ],
    ball: forearms(0.48, SERVE, 4.4),
  }),
  clip({
    id: "D12", name: "Emergency Receive", label: "Đỡ bóng khẩn cấp", group: "receive", ends: "seated", station: { at: [6.4, 1.2] }, roles: ["libero", "opposite"],
    // Bóng dội thẳng vào người: vừa ngả ra sau vừa hất bóng lên rồi ngồi xuống.
    travel: [[0, 0, 0], [0.36, 0, -0.2], [0.75, 0, -0.55], [1.0, 0, -0.62]],
    keys: [
      [0, READY],
      [0.2, { hips: [0, 0.76, -0.16], pelvis: [8, 14, -6], spine: [8, 12, -8], ...PLATFORM, arm: [-0.15, -0.24, 0.4], elbow: [0.6, -0.8, -0.2], plantL: [0.27, 0, 0.17], plantR: [-0.28, 0.06, -0.12], heelR: 10 }],
      [0.36, { hips: [0, 0.68, -0.2], pelvis: [-4, 18, -10], spine: [6, 16, -10], head: [0, 0, 0], ...PLATFORM, arm: [-0.16, -0.12, 0.5], plantL: [0.27, 0, 0.17], heelL: -6, plantR: [-0.28, 0, -0.32], heelR: 0 }],
      [0.52, { hips: [0, 0.48, -0.26], pelvis: [-16, 12, -6], spine: [20, 10, -4], arm: [-0.14, 0.06, 0.54], plantL: [0.26, 0.06, 0.14], heelL: -20 }],
      [0.76, { hips: [0, 0.165, -0.4], pelvis: [-24, 0, 0], spine: [34, 0, 0], arm: [0.16, -0.38, -0.2], palm: [0, -1, 0], elbow: [0.4, -0.4, -0.8], flex: -50, curl: 5, footL: [0.2, 0, 0.32], footR: [-0.2, 0, 0.22], heel: 0 }],
      [1.05, SEATED],
    ],
    ball: forearms(0.36, spikeFeed(1.2, 0.4), 4.4),
  }),
];
