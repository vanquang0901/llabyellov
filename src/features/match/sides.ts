import type { Vector3 } from "three";
import type { Placement } from "@/features/gameplay/placement";

/**
 * 0 là đội ở nửa sân +X, 1 là đội ở nửa sân -X. Số đội và hệ trục sân không phụ thuộc ai đang ngồi trước máy:
 * đấu với máy thì người chơi là đội 0; đấu qua mạng thì chủ phòng là đội 0, khách là đội 1 trên cả hai máy,
 * mỗi máy chỉ đặt camera về phía đội của mình.
 */
export type TeamId = 0 | 1;
export const TEAMS = [0, 1] as const;

export const getOpponent = (team: TeamId): TeamId => (team === 0 ? 1 : 0);
/** Nửa sân chứa toạ độ x của hệ trục sân. */
export const getSide = (x: number): TeamId => (x >= 0 ? 0 : 1);

/**
 * Mỗi đội tính toạ độ theo hệ trục riêng, nửa sân nhà luôn là +X. Đổi qua lại với
 * hệ trục sân chỉ là xoay nửa vòng quanh trục đứng nên hai chiều dùng chung một hàm.
 */
export function turn(vector: Vector3, team: TeamId): Vector3 {
  if (team === 1) vector.set(-vector.x, vector.y, -vector.z);
  return vector;
}

export function turnPlacement({ x, z, yaw }: Placement, team: TeamId): Placement {
  return team === 0 ? { x, z, yaw } : { x: -x, z: -z, yaw: yaw + Math.PI };
}

/** Như `turn`, cho một điểm hay một hướng trên sàn. Trả về bản mới, không sửa `point`. */
export function turnPoint<T extends { x: number; z: number }>(point: T, team: TeamId): T {
  return team === 0 ? point : { ...point, x: -point.x, z: -point.z };
}
