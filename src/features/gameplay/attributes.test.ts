import { describe, expect, it } from "vitest";
import { seededRandom } from "@/lib/random";
import { ATTRIBUTE_BUDGET, ATTRIBUTE_IDS, AVERAGE_ATTRIBUTES, getBudget, getPointRange, isWithinBudget, setAttribute, type Attributes } from "./attributes";

const even = (points: number): Attributes => Object.fromEntries(ATTRIBUTE_IDS.map((id) => [id, points / 100])) as Attributes;

describe("giới hạn chỉ số của người chơi", () => {
  it("tổng tám chỉ số tối đa 520 điểm", () => {
    expect(ATTRIBUTE_BUDGET).toEqual({ total: 520, spread: 20 });
    expect(getBudget(even(65))).toEqual({ used: 520, left: 0, lowest: 65, highest: 65 });
    expect(isWithinBudget(even(65))).toBe(true);
    expect(isWithinBudget(AVERAGE_ATTRIBUTES)).toBe(true);
    // Thừa đúng một điểm là quá.
    expect(isWithinBudget({ ...even(65), power: 0.66 })).toBe(false);
    expect(isWithinBudget(even(66))).toBe(false);
  });

  it("không chỉ số nào được cao hơn chỉ số thấp nhất quá 20 điểm", () => {
    const wide = { ...even(60), power: 0.75, defense: 0.55 };
    expect(getBudget(wide)).toMatchObject({ used: 490, lowest: 55, highest: 75 });
    expect(isWithinBudget(wide)).toBe(true);
    expect(isWithinBudget({ ...wide, power: 0.76 })).toBe(false);
    expect(isWithinBudget({ ...wide, defense: 0.54 })).toBe(false);
  });

  it("chỉ nhận số điểm nguyên từ 0 đến 100, để không ai lách bằng số lẻ", () => {
    expect(isWithinBudget({ ...even(65), power: 0.654 })).toBe(false);
    expect(isWithinBudget({ ...even(10), power: -0.01 })).toBe(false);
    expect(isWithinBudget({ ...even(65), power: Number.NaN })).toBe(false);
    // Sai số của phép chia 100 thì vẫn là số nguyên.
    expect(isWithinBudget({ ...even(65), power: 0.55 + 0.1 })).toBe(true);
  });

  it("khoảng còn kéo được của một chỉ số tính từ các chỉ số còn lại", () => {
    // Hết điểm: chỉ kéo xuống được, tới mức thấp hơn chỉ số cao nhất 20 điểm.
    expect(getPointRange(even(65), "power")).toEqual({ min: 45, max: 65 });
    // Còn dư 10 điểm: lên được 10 điểm, vừa bằng mức hơn chỉ số thấp nhất 20 điểm.
    const spare = { ...even(65), defense: 0.55 };
    expect(getPointRange(spare, "power")).toEqual({ min: 45, max: 75 });
    expect(getPointRange(spare, "defense")).toEqual({ min: 45, max: 65 });
    // Dư nhiều điểm thì mức chênh 20 điểm mới là thứ chặn lại.
    expect(getPointRange(even(40), "jump")).toEqual({ min: 20, max: 60 });
    expect(getPointRange(even(5), "jump")).toEqual({ min: 0, max: 25 });
  });

  it("đặt một chỉ số quá giới hạn thì dừng ở mức gần nhất còn được phép", () => {
    const spare = { ...even(65), defense: 0.55 };
    expect(setAttribute(spare, "power", 100).power).toBe(0.75);
    expect(setAttribute(spare, "power", 0).power).toBe(0.45);
    expect(setAttribute(spare, "power", 70).power).toBe(0.7);
    expect(setAttribute(spare, "power", 70.4).power).toBe(0.7);
    expect(setAttribute(spare, "power", 70)).toMatchObject({ defense: 0.55, jump: 0.65 });
  });

  it("kéo loạn các thanh trượt bao nhiêu lần thì bộ chỉ số vẫn luôn hợp lệ", () => {
    const random = seededRandom(7);
    let attributes = even(65);
    let [lowest, highest] = [100, 0];
    for (let i = 0; i < 4000; i++) {
      const id = ATTRIBUTE_IDS[Math.floor(random() * ATTRIBUTE_IDS.length)];
      attributes = setAttribute(attributes, id, Math.round(random() * 100));
      expect(isWithinBudget(attributes)).toBe(true);
      const budget = getBudget(attributes);
      [lowest, highest] = [Math.min(lowest, budget.lowest), Math.max(highest, budget.highest)];
    }
    // Và vẫn tới được cả những bộ chỉ số rất thấp lẫn rất cao.
    expect(lowest).toBeLessThan(40);
    expect(highest).toBeGreaterThan(75);
  });
});
