import type { BallCue, ClipDef } from "../clip-types";
import type { Key, PoseInput } from "../pose";
import { landing } from "./common";
import { clip, READY, settle } from "./poses";

/** Hai bàn tay mở thành hình cái bát ngay trên trán. */
const HANDS_UP: PoseInput = {
  arm: [-0.08, 0.3, 0.2], elbow: [0.95, -0.25, 0.55], palm: [-0.45, 0.72, 0.5], flex: -38, curl: 22,
};
const FEET = { plantL: [0.16, 0, 0.06], plantR: [-0.16, 0, 0.2] } as const;
const PASS_FROM = [5.2, 0.7, -0.6] as const;

type SetOptions = {
  touch?: PoseInput;
  finish?: PoseInput;
  crouch?: number;
  /** Thời điểm chạm bóng. */
  at?: number;
  end?: number;
};

function standingSet({ touch, finish, crouch = 0.74, at = 0.62, end = 1.45 }: SetOptions = {}): Key[] {
  return [
    [0, settle(FEET)],
    // Lòng bàn tay xoay lên qua phía trong: đi thẳng thì có lúc nó song song cẳng tay và bàn tay lật trong một khung hình.
    [(at - 0.3) / 2, { palm: [-1, 0, 0.5] }],
    // Lúc lấy đà thân còn chúi tới nên mặt ở trước vai hơn lúc chạm bóng: tay phải đón xa hơn kẻo đầu ngón cắm vào cằm.
    [at - 0.3, { hips: [0, crouch, -0.05], pelvis: [16, 0, 0], spine: [6, 0, 0], head: [-26, 0, 0], ...HANDS_UP, arm: [-0.07, 0.2, 0.26], ...FEET, heel: 4 }],
    [at - 0.1, { arm: [-0.08, 0.27, 0.23] }],
    [at, { hips: [0, crouch + 0.13, -0.01], pelvis: [6, 0, 0], spine: [0, 0, 0], head: [-34, 0, 0], ...HANDS_UP, ...FEET, heel: 8, ...touch }],
    [at + 0.16, { hips: [0, 0.98, 0.03], pelvis: [2, 0, 0], spine: [-4, 0, 0], head: [-30, 0, 0], arm: [-0.01, 0.56, 0.24], palm: [-0.2, 0.2, 1], flex: 18, curl: 6, ...FEET, heel: 26, ...finish }],
    // Cổ tay lật hết sau khi tay đã duỗi, giữ dáng một nhịp trên mũi chân rồi khuỷu rơi xuống trước, gối nhún đỡ.
    [at + 0.3, { flex: (typeof finish?.flex === "number" ? finish.flex : 18) + 14, curl: 14, heel: 18 }],
    // Hai tay hạ về trước ngực, lòng bàn tay quay vào nhau: hướng chếch ra trước thì gần song song cẳng tay và bàn tay lật trong một khung hình lúc về thế sẵn sàng.
    [at + 0.52, { hips: finish?.hips ?? [0, 0.9, -0.02], pelvis: [12, 0, 0], spine: [6, 0, 0], head: [-18, 0, 0], arm: [-0.03, 0.14, 0.32], palm: [-1, 0, 0.5], flex: 0, curl: 20, heel: 6 }],
    [end, settle(FEET)],
  ];
}

/** Chuyền từ gần giữa lưới, mặt quay về phía đầu lưới bên trái. */
const STATION = { at: [1.1, -0.9], facing: 90 } as const;
const setBall = (shot: BallCue["shot"], at = 0.62, time = 1.2): BallCue => ({
  feed: { from: PASS_FROM, time },
  contact: { at, by: "palms" },
  shot,
});

const JUMP = { takeoff: 0.36, land: 0.94 };
function jumpSet(touch: PoseInput, finish: PoseInput, at = 0.62): Key[] {
  return [
    [0, settle(FEET)],
    [0.18, { hips: [0, 0.68, -0.1], pelvis: [28, 0, 0], spine: [12, 0, 0], head: [-14, 0, 0], arm: [0.02, -0.16, 0.36], palm: [-1, 0, 1], ...FEET, heel: 0 }],
    [JUMP.takeoff, { hips: [0, 1.05, 0.02], pelvis: [2, 0, 0], spine: [-2, 0, 0], head: [-26, 0, 0], ...HANDS_UP, arm: [-0.05, 0.2, 0.26], ...FEET, heel: 54, knee: 5 }],
    [at, { hips: [0, 1, 0], pelvis: [2, 0, 0], spine: [-2, 0, 0], head: [-32, 0, 0], ...HANDS_UP, footL: [0.12, 0.08, 0.0], footR: [-0.12, 0.12, -0.04], heel: 48, ...touch }],
    [at + 0.14, { arm: [-0.01, 0.56, 0.24], palm: [-0.2, 0.2, 1], flex: 18, curl: 6, ...finish }],
    ...landing(JUMP.land, { footL: [0.16, 0, 0.08], footR: [-0.16, 0, 0.14] }, 0.6),
  ];
}

export const SETTING_CLIPS: ClipDef[] = [
  clip({ id: "S01", name: "Overhead Set", label: "Chuyền cao tay", group: "set", keys: standingSet(), station: STATION, ball: setBall({ to: [0.9, 3.2], toHeight: 2.9, apex: 4.6 }), isMvp: true, roles: ["setter"] }),
  clip({
    id: "S02", name: "Low Set", label: "Chuyền thấp", group: "set", station: STATION, roles: ["setter"],
    keys: standingSet({ crouch: 0.46, touch: { hips: [0, 0.54, -0.04], pelvis: [14, 0, 0], spine: [2, 0, 0], heelL: 40, heelR: 6 }, finish: { hips: [0, 0.8, 0.02], heelL: 30, heelR: 6 } }),
    ball: { ...setBall({ to: [0.9, 3.0], toHeight: 2.9, apex: 4.2 }), feed: { from: [4.8, 0.6, 0.4], time: 0.85 } },
  }),
  clip({ id: "S03", name: "Jump Set", label: "Nhảy chuyền", group: "set", jumps: [JUMP], keys: jumpSet({}, {}), station: STATION, ball: setBall({ to: [0.9, 2.9], toHeight: 2.9, apex: 4.3 }, 0.62, 1.25), roles: ["setter"] }),
  clip({
    id: "S04", name: "Back Set", label: "Chuyền ngược phía sau", group: "set", station: STATION, roles: ["setter"],
    keys: standingSet({
      touch: { pelvis: [-2, 0, 0], spine: [-10, 0, 0], arm: [-0.08, 0.36, 0.12], palm: [-0.4, 0.95, 0.05], head: [-42, 0, 0], flex: -48 },
      // Lòng bàn tay lúc đẩy xong ngửa lên và hơi ra ngoài, lệch hẳn khỏi trục cẳng tay đang dựng đứng, để cổ tay không vặn ngược trong một khung hình.
      finish: { pelvis: [-8, 0, 0], spine: [-24, 0, 0], arm: [0, 0.58, -0.08], palm: [0.6, 0.7, -0.35], flex: -25, head: [-48, 0, 0] },
    }),
    ball: setBall({ to: [0.9, -3.6], toHeight: 2.9, apex: 4.4 }),
  }),
  clip({
    id: "S05", name: "Front Set", label: "Chuyền phía trước", group: "set", roles: ["setter"], station: { at: [1.1, -1.8], facing: 90 },
    keys: standingSet({
      touch: { pelvis: [10, 0, 0], arm: [-0.08, 0.27, 0.25], palm: [-0.4, 0.5, 0.75] },
      finish: { hips: [0, 0.97, 0.1], pelvis: [10, 0, 0], spine: [4, 0, 0], arm: [0, 0.46, 0.4], palm: [-0.2, -0.1, 1], heelL: 45, heelR: 10 },
    }),
    ball: setBall({ to: [1.0, 2], toHeight: 2.9, apex: 3.7 }),
  }),
  clip({
    id: "S06", name: "Quick Set", label: "Chuyền nhanh", group: "set", station: { at: [0.9, -0.6], facing: 90 }, roles: ["setter"], isMvp: false,
    keys: standingSet({ crouch: 0.84, at: 0.42, end: 1.05, finish: { arm: [-0.03, 0.46, 0.24], hips: [0, 0.97, 0] } }),
    ball: setBall({ to: [0.8, 0.5], toHeight: 2.95, apex: 3.0 }, 0.42, 1.0),
  }),
  clip({
    id: "S07", name: "High Set", label: "Chuyền bóng cao", group: "set", station: STATION, roles: ["setter"],
    keys: standingSet({ crouch: 0.6, at: 0.72, end: 1.7, touch: { hips: [0, 0.76, -0.02], pelvis: [10, 0, 0] }, finish: { hips: [0, 1.04, 0.03], heel: 48, arm: [-0.02, 0.62, 0.14], palm: [-0.2, 0.5, 0.9] } }),
    ball: setBall({ to: [1.3, 3.6], toHeight: 2.9, apex: 6.6 }, 0.72),
  }),
  clip({
    id: "S08", name: "One-Hand Set", label: "Chuyền một tay", group: "set", station: { at: [0.75, -0.6], facing: 90 }, roles: ["setter"], jumps: [JUMP],
    keys: jumpSet(
      { armR: [0.0, 0.56, 0.12], elbowR: [0.6, -0.1, 0.6], palmR: [-0.1, 0.85, 0.35], flexR: -35, curlR: 24, armL: [0.16, -0.1, 0.3], palmL: [-0.6, -0.5, 0.3], flexL: 0, spine: [-4, -10, -10] },
      { armR: [0.0, 0.64, 0.16], palmR: [-0.1, 0.3, 0.95], flexR: 10, armL: [0.18, -0.2, 0.22], flexL: 0, palmL: [-0.6, -0.5, 0.3] },
    ),
    ball: { feed: { from: PASS_FROM, time: 1.2 }, contact: { at: 0.62, by: "rightFingers" }, shot: { to: [0.8, 1.0], toHeight: 2.9, apex: 3.45 } },
  }),
  clip({
    id: "S09", name: "Emergency Set", label: "Chuyền cứu bóng", group: "set", station: { at: [3.6, -1.6], facing: 60 }, roles: ["setter"],
    travel: [[0, 0, 0], [0.3, 0, 0.55], [0.6, 0, 1.15], [0.8, 0, 1.25]],
    keys: [
      [0, READY],
      [0.16, { plantL: [0.18, 0.1, 0.35], heelL: 20, plantR: [-0.27, 0, 0.05], heelR: 30, hips: [0, 0.72, -0.05], pelvis: [30, 0, 0], spine: [10, 0, 0], arm: [0.02, -0.1, 0.42], palm: [-1, 0, 1] }],
      [0.3, { plantL: [0.14, 0, 0.75], heelL: 0, plantR: [-0.27, 0, 0.05], heelR: 52, hips: [0, 0.6, -0.05], pelvis: [26, 0, 0], ...HANDS_UP, arm: [-0.06, 0.14, 0.3] }],
      [0.46, { plantL: [0.14, 0, 0.75], heelL: 6, plantR: [-0.2, 0.12, 0.7], heelR: 30, hips: [0, 0.5, -0.04] }],
      [0.56, { arm: [-0.08, 0.28, 0.24] }],
      [0.62, { plantL: [0.14, 0, 0.75], heelL: 62, plantR: [-0.18, 0, 1.5], heelR: 0, hips: [0, 0.44, 0], pelvis: [10, 0, 0], spine: [-4, 0, 0], head: [-36, 0, 0], ...HANDS_UP, arm: [-0.08, 0.3, 0.18] }],
      [0.8, { plantL: [0.14, 0, 0.75], heelL: 66, plantR: [-0.18, 0, 1.5], hips: [0, 0.52, 0.04], pelvis: [6, 0, 0], arm: [-0.01, 0.54, 0.26], palm: [-0.2, 0.3, 1], flex: 15, curl: 6 }],
      [1.15, { hips: [0, 0.62, 0], pelvis: [22, 0, 0], spine: [12, 0, 0], head: [-6, 0, 0], arm: [0.06, -0.1, 0.4], plantL: [0.16, 0, 0.8], heelL: 50, plantR: [-0.18, 0, 1.5] }],
      [1.4, { plantL: [0.2, 0.08, 1.1], heelL: 24 }],
      [1.65, settle({ footL: [0.24, 0, 0.12], plantR: [-0.18, 0, 1.5] })],
    ],
    ball: { feed: { from: [7.4, 0.6, -3], time: 1.1 }, contact: { at: 0.62, by: "palms" }, shot: { to: [1.4, 3.3], toHeight: 2.8, apex: 5 } },
  }),
  clip({
    id: "S10", name: "Setter Dump", label: "Bỏ bóng qua lưới", group: "set", station: { at: [0.7, -0.4], facing: 90 }, roles: ["setter"], jumps: [JUMP],
    keys: jumpSet(
      // Giả chuyền hai tay, phút chót gạt bằng tay phải vì đó là tay gần lưới.
      { armR: [0.12, 0.56, 0.08], elbowR: [0.6, -0.1, 0.5], palmR: [0.85, 0.05, 0.3], flexR: -5, curlR: 18, armL: [-0.04, 0.24, 0.26], palmL: [-0.45, 0.6, 0.5], flexL: -25, spine: [0, -14, 8] },
      { armR: [0.4, 0.42, 0.1], palmR: [0.8, -0.6, 0.2], flexR: 30, armL: [0.1, 0.0, 0.32], flexL: 0, spine: [4, -26, 12] },
    ),
    ball: { feed: { from: PASS_FROM, time: 1.2 }, contact: { at: 0.62, by: "rightFingers" }, shot: { to: [-3.2, -1.4], apex: 3.1 } },
  }),
];

