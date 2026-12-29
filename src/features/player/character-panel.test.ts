import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CharacterPanel } from "./character-panel";
import { DEFAULT_CHARACTER } from "./character-store";
import { BODY_LABELS, HAIR_COLORS, HAIR_STYLES, KIT_COLORS, SHOE_COLORS, SHORTS_COLORS, SKIN_TONES } from "./look";

/** Ngoài trình duyệt thì bảng hiện nhân vật mặc định. */
const html = renderToStaticMarkup(createElement(CharacterPanel));
const read = (tag: string, attribute: string) => new RegExp(` ${attribute}="([^"]*)"`).exec(tag)?.[1];
const groups = [...html.matchAll(/<fieldset[^>]*><legend[^>]*>([^<]*)<\/legend>(.*?)<\/fieldset>/g)].map(([, legend, body]) => ({
  legend,
  radios: [...body.matchAll(/<label[^>]*>(<input[^>]*\/>)(<span aria-hidden="true"[^>]*><\/span>)?([^<]+)<\/label>/g)]
    .filter(([, input]) => read(input, "type") === "radio")
    .map(([, input, chip, label]) => ({
      name: read(input, "name"), value: read(input, "value"), isChecked: read(input, "checked") !== undefined,
      color: chip && /background-color:(#[0-9a-f]{6})/.exec(chip)?.[1], label,
    })),
}));
const getGroup = (legend: string) => groups.find((group) => group.legend === legend)!;

describe("bảng chọn nhân vật", () => {
  it("mỗi nhóm là một fieldset có tên, gồm các nút radio thật cùng tên nhóm và đúng một nút đang chọn", () => {
    expect(groups.map(({ legend }) => legend)).toEqual(["Nhân vật", "Kiểu tóc", "Màu tóc", "Màu da", "Màu áo", "Màu quần", "Màu nhấn trên giày"]);
    for (const { radios } of groups) {
      expect(radios.length).toBeGreaterThanOrEqual(2);
      expect(new Set(radios.map(({ name }) => name)).size).toBe(1);
      expect(radios.filter(({ isChecked }) => isChecked)).toHaveLength(1);
    }
    // Hai nhóm khác nhau không dùng chung tên, kẻo mũi tên nhảy từ nhóm này sang nhóm kia.
    expect(new Set(groups.map(({ radios }) => radios[0].name)).size).toBe(groups.length);
  });

  it("đủ lựa chọn nam, nữ và kiểu tóc của dáng đang chọn, đang chọn đúng nhân vật đã lưu", () => {
    expect(getGroup("Nhân vật").radios.map(({ label }) => label)).toEqual([BODY_LABELS.male, BODY_LABELS.female]);
    expect(getGroup("Nhân vật").radios.find(({ isChecked }) => isChecked)?.value).toBe(DEFAULT_CHARACTER.look.body);
    expect(getGroup("Kiểu tóc").radios.map(({ value }) => value)).toEqual(HAIR_STYLES[DEFAULT_CHARACTER.look.body].map(({ id }) => id));
    expect(getGroup("Kiểu tóc").radios.find(({ isChecked }) => isChecked)?.value).toBe(DEFAULT_CHARACTER.look.hair);
    expect(getGroup("Màu áo").radios.find(({ isChecked }) => isChecked)?.value).toBe(DEFAULT_CHARACTER.kit.jersey);
    expect(getGroup("Màu quần").radios.find(({ isChecked }) => isChecked)?.value).toBe(DEFAULT_CHARACTER.kit.shorts);
  });

  it.each([
    ["Màu tóc", HAIR_COLORS], ["Màu da", SKIN_TONES], ["Màu áo", KIT_COLORS], ["Màu quần", SHORTS_COLORS], ["Màu nhấn trên giày", SHOE_COLORS],
  ])("%s: thêm một màu vào bảng trong look.ts là có ngay một ô, và ô màu nào cũng kèm tên bằng chữ", (legend, palette) => {
    expect(getGroup(legend).radios.map(({ value, color, label }) => ({ value, color, label })))
      .toEqual(palette.map(({ color, label }) => ({ value: color, color, label })));
  });

  it("số áo là ô nhập số có nhãn, giới hạn 1–99 và lời giải thích đi kèm", () => {
    const [, id] = /<label for="([^"]*)"[^>]*>Số áo<\/label>/.exec(html)!;
    const [input] = /<input[^>]*type="number"[^>]*>/.exec(html)!;
    expect(input).toContain(`id="${id}"`);
    expect(input).toContain('min="1"');
    expect(input).toContain('max="99"');
    expect(input).toContain(`value="${DEFAULT_CHARACTER.number}"`);
    expect(input).toContain('aria-invalid="false"');
    expect(html).toContain(`id="${/aria-describedby="([^"]*)"/.exec(input)![1]}"`);
  });
});
