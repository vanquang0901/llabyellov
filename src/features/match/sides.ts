import type { Vector3 } from "three";
import type { Placement } from "@/features/gameplay/placement";

/** 0 là đội nhà ở nửa sân +X (gần camera), 1 là đội khách ở nửa sân -X. */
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
