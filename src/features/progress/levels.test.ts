import { describe, expect, it } from "vitest";
import { getProgress, getXpForLevel, getXpToNext, MAX_LEVEL } from "./levels";

describe("cấp độ", () => {
  it("cấp tối đa là 100", () => {
    expect(MAX_LEVEL).toBe(100);
    expect(getProgress(Number.MAX_SAFE_INTEGER)).toEqual({ level: 100, current: 0, needed: 0, ratio: 1, isMax: true });
  });

  it("càng lên cao càng cần nhiều điểm kinh nghiệm, và mức tăng cũng lớn dần", () => {
    const needs = Array.from({ length: MAX_LEVEL - 1 }, (_, i) => getXpToNext(i + 1));
    for (let i = 1; i < needs.length; i++) expect(needs[i]).toBeGreaterThan(needs[i - 1]);
    for (let i = 2; i < needs.length; i++) expect(needs[i] - needs[i - 1]).toBeGreaterThan(needs[i - 1] - needs[i - 2]);
    expect([needs[0], needs[9], needs[49], needs[98]]).toEqual([100, 541, 4461, 13624]);
  });

  it("tổng điểm để đạt một cấp là tổng các chặng trước đó", () => {
    expect(getXpForLevel(1)).toBe(0);
    expect(getXpForLevel(2)).toBe(100);
    expect(getXpForLevel(10)).toBe(2544);
    expect(getXpForLevel(50)).toBe(89_964);
    expect(getXpForLevel(MAX_LEVEL)).toBe(522_489);
    for (let level = 2; level <= MAX_LEVEL; level++) expect(getXpForLevel(level) - getXpForLevel(level - 1)).toBe(getXpToNext(level - 1));
    // Ngoài khoảng thì ghim về cấp gần nhất.
    expect(getXpForLevel(0)).toBe(0);
    expect(getXpForLevel(250)).toBe(getXpForLevel(MAX_LEVEL));
  });

  it("tính đúng cấp và quãng còn lại ở từng mốc", () => {
    expect(getProgress(0)).toEqual({ level: 1, current: 0, needed: 100, ratio: 0, isMax: false });
    expect(getProgress(99)).toMatchObject({ level: 1, current: 99, needed: 100 });
    expect(getProgress(100)).toMatchObject({ level: 2, current: 0, needed: 141 });
    expect(getProgress(170)).toMatchObject({ level: 2, current: 70, needed: 141, ratio: 70 / 141 });
    for (let level = 2; level < MAX_LEVEL; level++) {
      const total = getXpForLevel(level);
      expect(getProgress(total - 1).level).toBe(level - 1);
      expect(getProgress(total)).toMatchObject({ level, current: 0, isMax: false });
    }
    expect(getProgress(getXpForLevel(MAX_LEVEL) - 1)).toMatchObject({ level: 99, isMax: false });
    expect(getProgress(getXpForLevel(MAX_LEVEL))).toMatchObject({ level: 100, isMax: true });
  });

  it("số điểm hỏng (âm, lẻ, không phải số) không làm vỡ thanh tiến độ", () => {
    expect(getProgress(-50)).toMatchObject({ level: 1, current: 0 });
    expect(getProgress(Number.NaN)).toMatchObject({ level: 1, current: 0 });
    expect(getProgress(150.9)).toMatchObject({ level: 2, current: 50 });
  });
});
