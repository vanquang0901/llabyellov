import type { CourtRole, TeamSize } from "./lineup";

/** Toạ độ theo hệ trục của đội: x là khoảng cách tới lưới, z dương là bên trái khi nhìn lên lưới. */
export type Spot = { x: number; z: number };

/**
 * Vị trí xoay vòng, đếm từ 0: 0 là người phát (góc phải cuối sân), 1 là người phát
 * kế tiếp, tức ngược chiều kim đồng hồ trên sân.
 */
export const getSlot = (order: number, rotation: number, size: TeamSize) => (((order - rotation) % size) + size) % size;

/** Hàng trước được đập và chắn sát lưới. Đội hai người thì ai cũng lên lưới được. */
export const isFrontRow = (slot: number, size: TeamSize) => (size === 2 ? true : size === 6 ? slot >= 1 && slot <= 3 : slot >= 1);

/** Chỗ đứng khi chờ đối phương phát bóng, theo vị trí xoay vòng. */
const RECEIVE: Record<TeamSize, readonly Spot[]> = {
  2: [{ x: 6, z: -2.1 }, { x: 6, z: 2.1 }],
  3: [{ x: 6.6, z: 0 }, { x: 5, z: -2.8 }, { x: 5, z: 2.8 }],
  4: [{ x: 7, z: 0 }, { x: 5.2, z: -3 }, { x: 3.4, z: 0 }, { x: 5.2, z: 3 }],
  6: [{ x: 6.6, z: -2.9 }, { x: 3.6, z: -3.2 }, { x: 3, z: 0 }, { x: 3.6, z: 3.2 }, { x: 6.6, z: 2.9 }, { x: 7, z: 0 }],
};
/** Chuyền hai đứng chờ ở lưới để không phải đỡ quả phát, khi đội đủ đông. */
export const SETTER_SPOT: Spot = { x: 1.7, z: -0.7 };

/** Chỗ phòng thủ khi bóng ở sân bên kia. Từ bốn người trở lên thì mỗi vai có một khu riêng. */
const DEFENCE: Record<Exclude<TeamSize, 6>, readonly Spot[]> = {
  2: [{ x: 5.6, z: -2 }, { x: 5.6, z: 2 }],
  3: [{ x: 6.4, z: 0 }, { x: 3.4, z: -2.4 }, { x: 3.4, z: 2.4 }],
  4: [{ x: 6.9, z: 0 }, { x: 3.6, z: -2.9 }, { x: 1.6, z: 0 }, { x: 3.6, z: 2.9 }],
};
const FRONT_LANES: Record<CourtRole, number> = { outside: 2.8, middle: 0, opposite: -2.8, setter: -2.8 };
const BACK_SPOTS: Record<CourtRole, Spot> = {
  outside: { x: 7.2, z: 0 }, middle: { x: 6.2, z: 3 }, opposite: { x: 6.2, z: -3 }, setter: { x: 6.2, z: -3 },
};

export type Station = { role: CourtRole; slot: number };

export function getReceiveSpot({ role, slot }: Station, size: TeamSize): Spot {
  if (role === "setter" && size >= 4) return isFrontRow(slot, size) ? SETTER_SPOT : { x: 3.2, z: -1.6 };
  return RECEIVE[size][slot];
}

/** Sau khi bóng đã được phát, mọi người chuyển về khu quen thuộc của vai mình. */
export function getDefenceSpot({ role, slot }: Station, size: TeamSize): Spot {
  if (size !== 6) return DEFENCE[size][slot];
  return isFrontRow(slot, size) ? { x: 1.5, z: FRONT_LANES[role] } : BACK_SPOTS[role];
}

/** Làn tấn công của từng vai: đích của đường chuyền hai, tính tới lúc bóng chạm sàn. */
export function getAttackLane({ role, slot }: Station, size: TeamSize): number {
  if (size <= 3) return slot === 0 ? 0 : slot === 1 ? -2.6 : 2.6;
  return { outside: 3.3, middle: 0.6, opposite: -3.3, setter: -2.4 }[role];
}
