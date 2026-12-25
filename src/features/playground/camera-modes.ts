import type { CameraShot } from "@/features/arena/create-stage";
import type { Placement } from "@/features/gameplay/placement";

type CameraMode = { label: string; follows: boolean; position: CameraShot["position"]; target: CameraShot["target"]; fov: number };

/** Các góc đi theo nhân vật dùng toạ độ tính từ chỗ nhân vật đang đứng. */
export const CAMERA_MODES = {
  behind: { label: "Sau lưng", follows: true, position: [4.6, 2.5, -2.4], target: [-1.6, 1.35, 0], fov: 50 },
  side: { label: "Bên cạnh", follows: true, position: [-0.4, 1.7, -5.6], target: [-0.4, 1.35, 0], fov: 46 },
  front: { label: "Trước mặt", follows: true, position: [-4.4, 1.9, -1.8], target: [0, 1.25, 0], fov: 46 },
  court: { label: "Toàn sân", follows: false, position: [14.6, 6.6, -9.4], target: [0.6, 0.9, 0.4], fov: 50 },
} satisfies Record<string, CameraMode>;

export type CameraModeId = keyof typeof CAMERA_MODES;
export const CAMERA_IDS = Object.keys(CAMERA_MODES) as CameraModeId[];
export const DEFAULT_CAMERA: CameraModeId = "behind";

export function getCameraShot(mode: CameraModeId, { x, z }: Pick<Placement, "x" | "z">): CameraShot {
  const { follows, position, target, fov } = CAMERA_MODES[mode];
  if (!follows) return { position, target, fov };
  return { position: [position[0] + x, position[1], position[2] + z], target: [target[0] + x, target[1], target[2] + z], fov };
}
