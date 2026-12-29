/** Cấp cao nhất của một tài khoản. */
export const MAX_LEVEL = 100;

/**
 * Điểm kinh nghiệm cần để từ cấp `level` lên cấp kế tiếp. Càng lên cao càng cần nhiều: cấp 1 cần 100 điểm,
 * cấp 10 cần 541, cấp 50 cần 4.461, cấp 99 cần 13.624.
 */
export function getXpToNext(level: number) {
  const steps = level - 1;
  return 100 + 40 * steps + steps * steps;
}

/** `TOTALS[level - 1]` là tổng điểm kinh nghiệm phải có để đạt cấp đó; cấp 1 là 0. */
const TOTALS = Array.from({ length: MAX_LEVEL }, () => 0);
for (let level = 2; level <= MAX_LEVEL; level++) TOTALS[level - 1] = TOTALS[level - 2] + getXpToNext(level - 1);

/** Tổng điểm kinh nghiệm phải có để đạt cấp `level` (ghim trong khoảng 1 tới cấp tối đa). */
export function getXpForLevel(level: number) {
  return TOTALS[Math.min(MAX_LEVEL, Math.max(1, Math.floor(level))) - 1];
}

export type Progress = {
  level: number;
  /** Điểm đã có trong cấp hiện tại và điểm cần để lên cấp kế; ở cấp tối đa cả hai là 0. */
  current: number;
  needed: number;
  /** Phần đã đi được của cấp hiện tại, 0–1; cấp tối đa là 1. */
  ratio: number;
  isMax: boolean;
};

/** Cấp và quãng đường tới cấp kế tiếp ứng với tổng điểm kinh nghiệm `xp`. */
export function getProgress(xp: number): Progress {
  const total = Math.max(0, Math.floor(Number.isFinite(xp) ? xp : 0));
  let level = 1;
  while (level < MAX_LEVEL && TOTALS[level] <= total) level++;
  if (level === MAX_LEVEL) return { level, current: 0, needed: 0, ratio: 1, isMax: true };
  const [current, needed] = [total - TOTALS[level - 1], getXpToNext(level)];
  return { level, current, needed, ratio: current / needed, isMax: false };
}
