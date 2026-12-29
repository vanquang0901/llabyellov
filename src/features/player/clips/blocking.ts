import type { BallCue, ClipDef } from "../clip-types";
import { expand, mirrorPose, type Key, type PoseInput } from "../pose";
import { landing } from "./common";
import { BLOCK_READY, clip, footsteps, READY, settle } from "./poses";

const TAKEOFF = 0.34;
const LAND = 1.04;
const HIT = 0.64;
const JUMP = { takeoff: TAKEOFF, land: LAND };

/** Tay vươn qua mép lưới, lòng bàn tay úp xuống sân đối phương. */
const REACH: PoseInput = {
  hips: [0, 1, 0], pelvis: [6, 0, 0], spine: [4, 0, 0], head: [-12, 0, 0],
  arm: [-0.09, 0.55, 0.34], elbow: [0.8, -0.2, 0.3], palm: [0, -0.45, 1], flex: 6, curl: 4,
  footL: [0.12, 0.08, -0.12], footR: [-0.12, 0.1, -0.16], heel: 50, knee: 4,
};

const LANDING_FEET = { footL: [0.2, 0, 0.12], footR: [-0.2, 0, 0.1] } as const;

/** Tiếp đất lúc `land` rồi đưa tay về thế chờ chắn. */
function recover(land: number): Key[] {
  return [
    ...landing(land, LANDING_FEET, 0.42),
    // Lòng bàn tay xoay ra trước qua phía trong: đi thẳng thì có lúc nó song song cẳng tay và cẳng tay lật trong một khung hình.
    [land + 0.56, { palm: [-1, 0, 0.5] }],
    [land + 0.7, settle(LANDING_FEET, BLOCK_READY)],
  ];
}

/** Khuỵu gối, bật thẳng đứng rồi vươn tay. Bắt đầu tại `start`, hai chân đã đặt xong. */
function blockJump(reach: PoseInput = {}, feet: PoseInput = { plantL: [0.2, 0, 0.12], plantR: [-0.2, 0, 0.12] }, start = 0): Key[] {
  const keys: Key[] = [
    [TAKEOFF - 0.17, { hips: [0, 0.66, -0.1], pelvis: [24, 0, 0], spine: [8, 0, 0], head: [-10, 0, 0], arm: [0.0, 0.04, 0.28], palm: [0, 0.1, 1], ...feet, heel: 0 }],
    [TAKEOFF, { hips: [0, 1.05, 0.0], pelvis: [2, 0, 0], spine: [0, 0, 0], arm: [-0.02, 0.4, 0.26], palm: [0, 0, 1], ...feet, heel: 54, knee: 4 }],
    [HIT - 0.12, { ...REACH, ...reach }],
    [HIT, { ...REACH, ...reach }],
    [HIT + 0.12, { ...REACH, ...reach, arm: [-0.06, 0.5, 0.32] }],
    [LAND - 0.12, { arm: [0.02, 0.24, 0.28], palm: [0, 0, 1] }],
    ...recover(LAND),
  ];
  return keys.map(([time, pose]) => [time + start, pose]);
}

const standing = (reach?: PoseInput): Key[] => [[0, BLOCK_READY], ...blockJump(reach)];

/** Đối phương đập từ sau vạch 3 m, có đường chuyền treo trước. */
const spikeAt = (lane: number, shot: BallCue["shot"] = { to: [-2.4, lane + 0.3], speed: 8 }, at = HIT): BallCue => ({
  feed: { from: [-3.6, 3.2, lane + 0.2], time: 0.2, setUp: { from: [-1.1, 2.1, lane - 1.8], time: 1.05 } },
  contact: { at, by: "palms" },
  shot,
});
const NET_STATION = { at: [0.46, 0.4] } as const;

/** Hai bước đổi chân sang trái rồi nhảy chắn; bên phải là ảnh lật. */
const MOVE_TIME = 0.62;
const MOVE = 1.55;
const moveTravel = [[0, 0, 0], [0.2, 0.34, 0], [0.42, 1.02, 0], [MOVE_TIME, 1.46, 0], [MOVE_TIME + TAKEOFF - 0.1, MOVE, 0]] as const;
const moveLeft: Key[] = [
  [0, BLOCK_READY],
  ...footsteps("L", [{ land: 0, lift: 0.04, at: [0.2, 0.12] }, { land: 0.22, lift: 0.4, at: [0.85, 0.12], toe: 20 }, { land: 0.62, lift: MOVE_TIME + TAKEOFF, at: [MOVE + 0.2, 0.12] }], { height: 0.07, strike: 2, push: 20 }),
  ...footsteps("R", [{ land: 0, lift: 0.18, at: [-0.2, 0.12] }, { land: 0.44, lift: MOVE_TIME + TAKEOFF, at: [MOVE - 0.2, 0.12] }], { height: 0.08, strike: 2, push: 24 }),
  [0.22, { hips: [0.05, 0.84, -0.06], pelvis: [14, 14, 0], spine: [6, -10, 0], arm: [0.0, 0.06, 0.3] }],
  [0.44, { hips: [0, 0.8, -0.08], pelvis: [16, 6, 0], spine: [6, -4, 0], arm: [0.0, 0.06, 0.3] }],
  ...blockJump({}, { plantL: [MOVE + 0.2, 0, 0.12], plantR: [MOVE - 0.2, 0, 0.12] }, MOVE_TIME),
];
const mirrored = (keys: Key[]): Key[] => keys.map(([time, pose]) => [time, mirrorPose(expand(pose))]);
const MOVE_JUMP = { takeoff: TAKEOFF + MOVE_TIME, land: LAND + MOVE_TIME };

export const BLOCKING_CLIPS: ClipDef[] = [
  clip({
    id: "B01", name: "Block Ready", label: "Chuẩn bị chắn bóng", group: "block", loop: true, station: NET_STATION, roles: ["middle", "opposite", "outside"],
    keys: [
      [0, BLOCK_READY],
      [0.45, { hips: [0.02, 0.86, -0.06], arm: [0.0, 0.12, 0.3], heelL: 2, heelR: 9 }],
      [0.9, BLOCK_READY],
      [1.35, { hips: [-0.02, 0.86, -0.06], arm: [0.0, 0.12, 0.3], heelL: 9, heelR: 2 }],
      [1.8, BLOCK_READY],
    ],
  }),
  clip({ id: "B02", name: "Block Jump", label: "Nhảy chắn", group: "block", jumps: [JUMP], keys: standing(), station: NET_STATION, isMvp: true, roles: ["middle", "opposite", "outside"] }),
  clip({ id: "B03", name: "Single Block", label: "Chắn bóng một người", group: "block", jumps: [JUMP], keys: standing(), station: NET_STATION, ball: spikeAt(0.4), roles: ["middle", "opposite", "outside"] }),
  clip({
    id: "B04", name: "Double Block", label: "Chắn bóng hai người", group: "block", jumps: [JUMP], station: NET_STATION, roles: ["middle", "opposite", "outside"],
    keys: standing({ armL: [-0.02, 0.57, 0.32] }),
    ball: spikeAt(0.5, { to: [-2.2, 0.2], speed: 9 }),
    partners: [{ clip: "B02", offset: [0.62, 0] }],
  }),
  clip({
    id: "B05", name: "Triple Block", label: "Chắn bóng ba người", group: "block", jumps: [JUMP], station: NET_STATION, roles: ["middle"],
    keys: standing({ arm: [-0.05, 0.57, 0.32] }),
    ball: spikeAt(0.4, { to: [-2, 0.4], speed: 9 }),
    partners: [{ clip: "B02", offset: [0.62, 0] }, { clip: "B02", offset: [-0.62, 0] }],
  }),
  clip({
    id: "B06", name: "Block Left", label: "Di chuyển và chắn bên trái", group: "block", jumps: [MOVE_JUMP], travel: moveTravel, keys: moveLeft, station: { at: [0.46, 0.8] },
    ball: spikeAt(2.35, { to: [-2.4, 1.9], speed: 8 }, HIT + MOVE_TIME), roles: ["middle"],
  }),
  clip({
    id: "B07", name: "Block Right", label: "Di chuyển và chắn bên phải", group: "block", jumps: [MOVE_JUMP], travel: moveTravel.map(([time, x, z]) => [time, -x, z] as const), keys: mirrored(moveLeft), station: { at: [0.46, -0.8] },
    ball: spikeAt(-2.35, { to: [-2.4, -1.9], speed: 8 }, HIT + MOVE_TIME), roles: ["middle"],
  }),
  clip({
    id: "B08", name: "Block Landing", label: "Tiếp đất sau chắn", group: "block", starts: "airborne", jumps: [{ takeoff: -0.35, land: 0.35 }], station: NET_STATION, isMvp: true, roles: ["middle", "opposite"],
    keys: [
      [0, { ...BLOCK_READY, ...REACH }],
      [0.24, { arm: [0.02, 0.24, 0.28], palm: [0, 0, 1] }],
      ...recover(0.35),
    ],
  }),
  clip({
    id: "B09", name: "Soft Block", label: "Chắn giảm lực bóng", group: "block", jumps: [JUMP], station: { at: [0.62, 0.4] }, roles: ["middle", "opposite"],
    // Lòng bàn tay ngửa ra sau để bóng nảy lên cao về sân mình.
    keys: standing({ arm: [-0.09, 0.6, 0.12], palm: [0, 0.55, 0.85], flex: -18, spine: [-4, 0, 0] }),
    ball: spikeAt(0.4, { to: [4.6, 0], toHeight: 0.9, apex: 4.7 }),
  }),
  clip({
    id: "B10", name: "Block Recovery", label: "Phục hồi vị trí sau chắn", group: "block", starts: "airborne", jumps: [{ takeoff: -0.35, land: 0.35 }], station: NET_STATION, roles: ["middle", "outside"],
    travel: [[0, 0, 0], [0.55, 0, 0], [0.86, 0.1, -0.6], [1.16, 0.25, -1.4], [1.45, 0.3, -1.95], [1.65, 0.3, -2.05]],
    keys: [
      [0, { ...BLOCK_READY, ...REACH }],
      [0.24, { arm: [0.02, 0.24, 0.28], palm: [0, 0, 1] }],
      [0.35, { hips: [0, 0.98, 0], pelvis: [8, 0, 0], spine: [8, 0, 0], heel: 34 }],
      ...footsteps("L", [{ land: 0.35, lift: 0.62, at: [0.2, 0.12] }, { land: 0.88, lift: 1.12, at: [0.24, -0.78] }, { land: 1.4, lift: 1.65, at: [0.57, -1.88] }], { height: 0.12, strike: 24, push: 10 }),
      ...footsteps("R", [{ land: 0.35, lift: 0.86, at: [-0.2, 0.1] }, { land: 1.12, lift: 1.38, at: [0.05, -1.6] }, { land: 1.6, lift: 1.65, at: [0.03, -2.0] }], { height: 0.12, strike: 24, push: 10 }),
      [0.52, { hips: [0, 0.7, -0.1], pelvis: [26, 0, 0], spine: [16, 0, 0], head: [0, 0, 0], arm: [0.12, -0.26, 0.28], palm: [-0.7, -0.2, 0.3] }],
      [0.86, { hips: [0, 0.84, 0], pelvis: [14, 0, 0], spine: [12, 0, 0], armL: [0.1, -0.34, -0.1], armR: [0.02, -0.22, 0.34], curl: 35 }],
      [1.12, { armL: [0.02, -0.22, 0.34], armR: [0.1, -0.34, -0.1] }],
      [1.65, settle({ plantL: [0.57, 0, -1.88], plantR: [0.03, 0, -2.0] }, READY)],
    ],
  }),
];
