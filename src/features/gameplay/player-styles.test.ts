import { describe, expect, it } from "vitest";
import { ATTRIBUTE_BUDGET, ATTRIBUTE_IDS, AVERAGE_ATTRIBUTES, getBudget, isWithinBudget } from "./attributes";
import { DEFAULT_STYLE, getStyle, PLAYER_STYLES, STYLE_IDS } from "./player-styles";

describe("kiểu vận động viên", () => {
  it.each(STYLE_IDS)("%s dùng hết đúng số điểm cho phép và không chỉ số nào hơn chỉ số thấp nhất quá mức", (id) => {
    const { attributes } = PLAYER_STYLES[id];
    const { used, lowest, highest } = getBudget(attributes);
    expect(used).toBe(ATTRIBUTE_BUDGET.total);
    expect(highest - lowest).toBeLessThanOrEqual(ATTRIBUTE_BUDGET.spread);
    expect(isWithinBudget(attributes)).toBe(true);
  });

  it("kiểu nào cũng có mặt mạnh riêng, trừ kiểu cân bằng", () => {
    for (const id of STYLE_IDS) {
      const values = new Set(ATTRIBUTE_IDS.map((attribute) => PLAYER_STYLES[id].attributes[attribute]));
      if (id === "balanced") expect(values.size).toBe(1);
      else expect(values.size).toBeGreaterThan(2);
    }
  });

  it("nhận lại đúng kiểu từ chỉ số, kể cả khi số đã đi qua thanh trượt", () => {
    for (const id of STYLE_IDS) {
      const { attributes } = PLAYER_STYLES[id];
      expect(getStyle(attributes)).toBe(id);
      expect(getStyle({ ...attributes, power: Math.round(attributes.power * 100) / 100 + 1e-12 })).toBe(id);
    }
    expect(getStyle(PLAYER_STYLES[DEFAULT_STYLE].attributes)).toBe("balanced");
    // Mức trung bình của bảng kỹ năng (60 điểm mỗi chỉ số) không còn là kiểu nào: người chơi được 65 điểm mỗi chỉ số.
    expect(getStyle(AVERAGE_ATTRIBUTES)).toBeNull();
  });

  it("chỉnh lệch một điểm thì không còn thuộc kiểu nào", () => {
    expect(getStyle({ ...PLAYER_STYLES.attacker.attributes, speed: 0.64 })).toBeNull();
  });
});
