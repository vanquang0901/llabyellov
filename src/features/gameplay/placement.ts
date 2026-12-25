import { MathUtils, Vector3 } from "three";
import type { ClipDef, CourtPosition } from "@/features/player/clip-types";

/** Vị trí và hướng của nhân vật trên sân. */
export type Placement = { x: number; z: number; yaw: number };

/** Đội của người chơi đứng ở nửa sân +X nên nhìn về -X; bên trái của họ là +Z. */
export const FACING_NET = -Math.PI / 2;

const DEFAULT_STATION: NonNullable<ClipDef["station"]> = { at: [6, 0] };

export function getStation({ station = DEFAULT_STATION }: Pick<ClipDef, "station">): Placement {
  const { at: [depth, lane], facing = 0 } = station;
  return { x: depth, z: lane, yaw: FACING_NET + MathUtils.degToRad(facing) };
}

/** Đổi điểm từ hệ trục của clip sang hệ trục sân. */
export function toCourt({ x, z, yaw }: Placement, point: Vector3) {
  const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
  return new Vector3(x + point.x * cos + point.z * sin, point.y, z - point.x * sin + point.z * cos);
}

export function compose(origin: Placement, offset: Placement): Placement {
  const { x, z } = toCourt(origin, new Vector3(offset.x, 0, offset.z));
  return { x, z, yaw: origin.yaw + offset.yaw };
}

export const fromCourtPosition = ([depth, height, lane]: CourtPosition) => new Vector3(depth, height, lane);
