import type { CameraShot } from "@/features/arena/create-stage";
import { getHalfWidth } from "@/features/arena/fit-fov";
import type { TeamId } from "./sides";

type CameraMode = CameraShot & {
  label: string;
  /** Camera dời theo người chơi bao nhiêu phần quãng đường, theo từng trục sân. */
  follow: { x: number; z: number };
  /** Người chơi lùi quá chỗ này (lúc ra phát bóng) thì camera lùi theo để họ không khuất dưới mép màn hình. */
  backOffFrom?: number;
};

/**
 * Mọi góc nhìn đều tính theo hệ trục của đội đang được xem, nửa sân của đội là +X, nên phím W luôn là chạy lên
 * lưới trừ góc truyền hình. Đội 1 đứng ở nửa sân -X thì đưa qua `turnShot` để đặt camera về phía họ.
 */
export const CAMERA_MODES = {
  baseline: { label: "Sau sân", position: [17.4, 7.6, 0], target: [1.6, 0.5, 0], fov: 43, follow: { x: 0, z: 0.35 }, backOffFrom: 8.6 },
  behind: { label: "Sau lưng", position: [5.4, 3.1, -1.6], target: [-3.2, 1.3, 0], fov: 54, follow: { x: 1, z: 1 } },
  broadcast: { label: "Truyền hình", position: [2.2, 8.2, 16.4], target: [0, 1, -0.4], fov: 42, follow: { x: 0, z: 0 } },
  top: { label: "Từ trên cao", position: [9.6, 9.3, 0], target: [0.4, 0, 0], fov: 66, follow: { x: 0, z: 0 } },
} satisfies Record<string, CameraMode>;
export type CameraModeId = keyof typeof CAMERA_MODES;
export const CAMERA_IDS = Object.keys(CAMERA_MODES) as CameraModeId[];

/**
 * Cận cảnh để xem nhân vật vừa chỉnh ở màn hình thiết lập: camera đứng chếch phía trước mặt, ngang tầm người.
 * Số đo lấy theo góc "Trước mặt" của sân thử.
 */
const PORTRAIT = {
  ahead: 4.4,
  height: 1.9,
  aim: 1.25,
  fov: 46,
  distance: Math.hypot(4.4, 1.8),
  /** Camera không tới gần mặt lưới hơn mức này: nó luôn ở nửa sân nhà, và ngoài tầm 0,9 m mà lưới bị ẩn đi. */
  minX: 1.2,
};

/** Khung hình dành cho cận cảnh: tỉ lệ của vùng 3D và phần bề ngang (0–1) bị bảng thiết lập che ở mép trái. */
export type PortraitView = { aspect: number; inset: number };

/**
 * Góc máy cận cảnh người đứng ở `spot` của đội nhà. Camera không bao giờ sang nửa sân bên kia nên không
 * nhìn xuyên lưới: người càng gần lưới thì camera càng dạt sang ngang, từ trước mặt thành nhìn nghiêng,
 * khoảng cách giữ nguyên. Camera quay lệch sang trái vừa đủ để nhân vật nằm giữa phần màn hình còn trống
 * bên phải bảng thiết lập.
 */
export function getPortraitShot({ x, z }: { x: number; z: number }, { aspect, inset }: PortraitView): CameraShot {
  const { ahead, height, aim, fov, distance, minX } = PORTRAIT;
  const cameraX = Math.max(minX, x - ahead);
  const cameraZ = z - Math.sqrt(Math.max(0, distance ** 2 - (x - cameraX) ** 2));
  const [dx, dz] = [x - cameraX, z - cameraZ];
  // Góc quay ngang đưa điểm nhìn cũ tới đúng `inset` (toạ độ màn hình từ -1 tới 1), có tính tới việc camera đang chúc xuống.
  const tilt = Math.atan2(height - aim, distance);
  const shift = inset * getHalfWidth(fov, aspect);
  const turn = Math.atan(shift * Math.cos(tilt)) + Math.asin((shift * Math.tan(tilt) * Math.sin(tilt)) / Math.hypot(1, shift * Math.cos(tilt)));
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  return { position: [cameraX, height, cameraZ], target: [cameraX + dx * cos + dz * sin, aim, cameraZ + dz * cos - dx * sin], fov };
}

/**
 * Bảng thiết lập che bao nhiêu phần bề ngang của vùng 3D, tính từ mép trái. Trả về null khi bảng phủ kín
 * bề ngang (khoảng trống bên phải nó không rộng hơn lề bên trái): lúc đó không còn chỗ cho cận cảnh.
 */
export function getPanelInset(panel: { left: number; right: number }, area: { left: number; right: number }) {
  return area.right - panel.right > panel.left - area.left ? (panel.right - area.left) / (area.right - area.left) : null;
}

/**
 * Đổi góc máy từ hệ trục của `team` sang hệ trục sân: đội 1 thì xoay nửa vòng quanh tâm sân, nên họ nhìn
 * sân từ phía mình y như đội 0 nhìn từ phía đội 0, còn quả bóng và mọi người vẫn ở đúng chỗ trên sân.
 */
export function turnShot(shot: CameraShot, team: TeamId): CameraShot {
  if (team === 0) return shot;
  const { position: [px, py, pz], target: [tx, ty, tz], fov } = shot;
  return { position: [-px, py, -pz], target: [-tx, ty, -tz], fov };
}

/** `spot` là chỗ đang được camera bám theo. */
export function getCameraShot(mode: CameraModeId, spot: { x: number; z: number }): CameraShot {
  const { position: [px, py, pz], target: [tx, ty, tz], fov, follow, backOffFrom = Infinity }: CameraMode = CAMERA_MODES[mode];
  const [dx, dz] = [spot.x * follow.x + Math.max(0, spot.x - backOffFrom), spot.z * follow.z];
  return { position: [px + dx, py, pz + dz], target: [tx + dx, ty, tz + dz], fov };
}
