import { STAND, STAND_DEPTH, STAND_FRONT } from "../dimensions";
import type { Point, Transform } from "../geometry";

/** Tường chéo cắt hai đầu khán đài tại khoảng cách này, tính từ gốc của góc. */
const SETBACK = 6.6;

/** Cạnh ô vuông ở góc: từ đầu khán đài tới tường. */
export const CORNER_SIZE = STAND_DEPTH + STAND.cornerInset;

export const PORTAL = {
  setback: SETBACK,
  diagonal: SETBACK * Math.SQRT2,
  halfWidth: 1.25,
  height: 2.45,
  depth: 2.6,
};

export type Corner = { signX: 1 | -1; signZ: 1 | -1; toWorld: Transform };

/** Hệ toạ độ góc: [u, y, v] với u, v là khoảng cách ra ngoài theo X và Z. */
export const CORNERS: Corner[] = ([[1, 1], [1, -1], [-1, 1], [-1, -1]] as const).map(([signX, signZ]) => ({
  signX,
  signZ,
  toWorld: ([u, y, v]) => [
    signX * (STAND_FRONT.x - STAND.cornerInset + u),
    y,
    signZ * (STAND_FRONT.z - STAND.cornerInset + v),
  ],
}));

/** Hệ toạ độ của tường chéo: [a, y, b], a chạy dọc tường từ tâm cửa, b hướng vào trong góc. */
export function portalTransform(corner: Corner): Transform {
  return ([a, y, b]: Point) =>
    corner.toWorld([
      SETBACK / 2 + (a + b) / Math.SQRT2,
      y,
      SETBACK / 2 + (b - a) / Math.SQRT2,
    ]);
}
