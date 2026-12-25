import { describe, expect, it } from "vitest";
import { AVERAGE_ATTRIBUTES, getModifiers } from "./attributes";
import { findSkill } from "./skills";
import { getScatterRadius, scatterShot } from "./targeting";
import { seededRandom } from "@/lib/random";

describe("độ lệch của cú đánh", () => {
  const average = { power: 0.5, grade: "perfect" as const, modifiers: getModifiers(AVERAGE_ATTRIBUTES), fatigue: 0 };
  const SKILLS = {
    "chuyền": findSkill("ground", "primary", "Q")!,
    "đỡ": findSkill("ground", "primary", null)!,
    "phát": findSkill("holding", "primary", null)!,
    "đập": findSkill("air", "primary", null)!,
  };

  it.each(Object.entries(SKILLS))("%s đúng nhịp, lực vừa phải, chỉ số trung bình: bóng rơi lệch chỗ ngắm tới nửa mét", (_name, skill) => {
    const radius = getScatterRadius(skill, average);
    expect(radius).toBeCloseTo(0.5, 5);
    const random = seededRandom(7);
    const gaps = Array.from({ length: 400 }, () => {
      const { to } = scatterShot({ to: [-6, 1] }, radius, random);
      return Math.hypot(to[0] + 6, to[1] - 1);
    });
    // Không cú nào lệch quá nửa mét, nhưng cũng không phải lúc nào cũng trúng: phần lớn lệch hơn một gang tay.
    expect(Math.max(...gaps)).toBeLessThanOrEqual(0.5);
    expect(Math.max(...gaps)).toBeGreaterThan(0.45);
    expect(gaps.filter((gap) => gap > 0.2).length / gaps.length).toBeGreaterThan(0.7);
  });

  it("lệch nhịp, quá tay, mệt hay kém chính xác thì lệch nhiều hơn mức nửa mét đó; chính xác cao thì lệch ít hơn", () => {
    const skill = SKILLS["đập"];
    const base = getScatterRadius(skill, average);
    expect(getScatterRadius(skill, { ...average, grade: "good" })).toBeGreaterThan(base);
    expect(getScatterRadius(skill, { ...average, grade: "late" })).toBeGreaterThan(getScatterRadius(skill, { ...average, grade: "good" }));
    expect(getScatterRadius(skill, { ...average, power: 1 })).toBeGreaterThan(base);
    expect(getScatterRadius(skill, { ...average, fatigue: 1 })).toBeGreaterThan(base);
    expect(getScatterRadius(skill, { ...average, modifiers: getModifiers({ ...AVERAGE_ATTRIBUTES, accuracy: 0 }) })).toBeGreaterThan(base);
    expect(getScatterRadius(skill, { ...average, modifiers: getModifiers({ ...AVERAGE_ATTRIBUTES, accuracy: 1 }) })).toBeLessThan(base);
  });
});
