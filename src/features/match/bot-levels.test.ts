import { describe, expect, it } from "vitest";
import { BOT_LEVELS, isEliteLevel, LEVEL_LABELS, type BotLevel, type BotTraits } from "./bot-levels";
import { LEVEL_OPTIONS } from "./match-settings";

/** Từ dễ tới khó. */
const ORDER: BotLevel[] = ["easy", "normal", "hard", "hell"];
const read = (trait: Exclude<keyof BotTraits, "serves">) => ORDER.map((level) => BOT_LEVELS[level][trait]);
const isRising = (values: number[]) => values.every((value, i) => i === 0 || value >= values[i - 1]);
const isFalling = (values: number[]) => values.every((value, i) => i === 0 || value < values[i - 1]);

describe("các cấp độ của máy", () => {
  it("có bốn cấp, xếp từ dễ tới khó trên bảng thiết lập trận, Hell đứng cuối", () => {
    expect(Object.keys(BOT_LEVELS)).toEqual(ORDER);
    expect(LEVEL_OPTIONS.map(({ id }) => id)).toEqual(ORDER);
    expect(LEVEL_OPTIONS.map(({ label }) => label)).toEqual(["Dễ", "Vừa", "Khó", "Hell"]);
    expect(Object.keys(LEVEL_LABELS)).toEqual(ORDER);
  });

  it("cấp càng cao thì phản xạ càng nhanh, canh giờ, ngắm và đoán bóng ra ngoài càng chuẩn", () => {
    for (const trait of ["reaction", "timing", "aim", "judgement"] as const) expect(isFalling(read(trait))).toBe(true);
  });

  it("cấp càng cao thì chạy càng nhanh, nhìn chỗ trống và lên chắn càng nhiều, bám đội hình và tính toán càng kỹ", () => {
    for (const trait of ["pace", "vision", "block", "cover", "craft", "finish", "reflex"] as const) expect(isRising(read(trait))).toBe(true);
  });

  it("các mức là xác suất hoặc tỉ lệ thì nằm trong khoảng 0–1", () => {
    for (const level of ORDER) {
      for (const trait of ["pace", "power", "vision", "block", "cover", "craft", "finish", "quick", "net", "reflex"] as const) {
        expect(BOT_LEVELS[level][trait]).toBeGreaterThanOrEqual(0);
        expect(BOT_LEVELS[level][trait]).toBeLessThanOrEqual(1);
      }
    }
  });

  it("Hell là cấp duy nhất tuyển cầu thủ theo giới hạn chỉ số của người chơi, và luôn bám đội hình, luôn tính toán", () => {
    expect(ORDER.filter(isEliteLevel)).toEqual(["hell"]);
    expect(BOT_LEVELS.hell).toMatchObject({ cover: 1, craft: 1, vision: 1 });
  });

  it("chỉ Hell đọc đường bóng trước khi đập; ba cấp còn lại vẫn chọn hướng theo chỗ người đỡ đang đứng", () => {
    expect(ORDER.filter((level) => BOT_LEVELS[level].finish > 0)).toEqual(["hell"]);
    expect(BOT_LEVELS.hell.finish).toBe(1);
  });

  it("chỉ Hell chơi bài chuyền nhanh; ba cấp còn lại vẫn chờ thấy đường chuyền rồi mới chạy đà", () => {
    expect(ORDER.filter((level) => BOT_LEVELS[level].quick > 0)).toEqual(["hell"]);
  });

  it("chỉ Hell cử người giữ lưới ở sân hai người; ba cấp còn lại vẫn để cả hai lùi sâu", () => {
    expect(ORDER.filter((level) => BOT_LEVELS[level].net > 0)).toEqual(["hell"]);
  });

  it("cấp nào cũng biết đỡ bằng phản xạ cú đập bay thẳng vào người; Khó và Hell lần nào cũng đưa tay, Dễ và Vừa hay bị bất ngờ", () => {
    const [easy, normal, hard, hell] = read("reflex");
    expect(easy).toBeGreaterThan(0);
    expect(normal).toBeGreaterThan(easy);
    expect(hard).toBeGreaterThan(normal);
    expect([hard, hell]).toEqual([1, 1]);
  });

  it("cấp nào cũng biết ít nhất một kiểu phát bóng, và từ Khó trở lên chỉ phát những kiểu khó đỡ", () => {
    for (const level of ORDER) expect(BOT_LEVELS[level].serves.length).toBeGreaterThan(0);
    // `null` là kiểu phát thấp tay đơn giản nhất.
    for (const level of ["hard", "hell"] as const) expect(BOT_LEVELS[level].serves).not.toContain(null);
  });
});
