import { describe, expect, it } from "vitest";
import { ATTRIBUTE_IDS, AVERAGE, AVERAGE_ATTRIBUTES } from "./attributes";
import { DEFAULT_STYLE, getStyle, PLAYER_STYLES, STYLE_IDS } from "./player-styles";

describe("kiểu vận động viên", () => {
  it.each(STYLE_IDS)("%s có tổng chỉ số bằng các kiểu khác và không chỉ số nào quá lệch", (id) => {
    const values = ATTRIBUTE_IDS.map((attribute) => PLAYER_STYLES[id].attributes[attribute]);
    expect(values.reduce((sum, value) => sum + value, 0)).toBeCloseTo(ATTRIBUTE_IDS.length * AVERAGE, 9);
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0.3);
    expect(Math.max(...values)).toBeLessThanOrEqual(0.95);
  });

  it("nhận lại đúng kiểu từ chỉ số, kể cả khi số đã đi qua thanh trượt", () => {
    for (const id of STYLE_IDS) {
      const { attributes } = PLAYER_STYLES[id];
      expect(getStyle(attributes)).toBe(id);
      expect(getStyle({ ...attributes, power: Math.round(attributes.power * 100) / 100 + 1e-12 })).toBe(id);
    }
    expect(getStyle(AVERAGE_ATTRIBUTES)).toBe(DEFAULT_STYLE);
  });

  it("chỉnh lệch một điểm thì không còn thuộc kiểu nào", () => {
    expect(getStyle({ ...PLAYER_STYLES.attacker.attributes, speed: 0.56 })).toBeNull();
  });
});
