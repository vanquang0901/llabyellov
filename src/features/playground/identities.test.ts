import { describe, expect, it } from "vitest";
import { DEFAULT_CHARACTER, type Character } from "@/features/player/character-store";
import { DEFAULT_LOOKS, getColorDistance, HAIR_STYLES, KIT_COLORS, parseLook } from "@/features/player/look";
import { getIdentities } from "./identities";
import { MAX_PARTNERS } from "./playground-world";

const dress = (change: Partial<Character> = {}) => getIdentities({ ...DEFAULT_CHARACTER, ...change });

describe("ngoại hình trên sân thử", () => {
  it("người chơi đứng đầu với đúng nhân vật đã chọn, theo sau là các đồng đội rồi một đối thủ", () => {
    const character: Character = { look: { ...DEFAULT_LOOKS.female, hair: "bob" }, kit: KIT_COLORS[5].kit, number: 23 };
    const identities = getIdentities(character);
    expect(identities).toHaveLength(MAX_PARTNERS + 2);
    expect(identities[0]).toEqual(character);
  });

  it.each(["male", "female"] as const)("ai cũng là %s như người chơi, ngoại hình hợp lệ và lần nào cũng như nhau", (body) => {
    const identities = dress({ look: DEFAULT_LOOKS[body] });
    for (const { look } of identities) {
      expect(look.body).toBe(body);
      expect(parseLook(look)).toEqual(look);
    }
    expect(dress({ look: DEFAULT_LOOKS[body] })).toEqual(identities);
    // Mỗi người một vẻ chứ không phải sáu bản sao.
    expect(new Set(identities.map(({ look }) => JSON.stringify(look))).size).toBeGreaterThan(3);
  });

  it.each(["male", "female"] as const)("đồng đội %s: kiểu tóc nào cũng có người để, và không có hai người giống hệt nhau cả tóc, màu tóc lẫn màu da", (body) => {
    const partners = dress({ look: DEFAULT_LOOKS[body] }).slice(1, -1).map(({ look }) => look);
    expect(partners).toHaveLength(MAX_PARTNERS);
    expect(new Set(partners.map(({ hair }) => hair))).toEqual(new Set(HAIR_STYLES[body].map(({ id }) => id)));
    // Không kiểu tóc nào chiếm quá nửa số đồng đội.
    for (const { id } of HAIR_STYLES[body]) expect(partners.filter(({ hair }) => hair === id).length).toBeLessThanOrEqual(Math.ceil(MAX_PARTNERS / 2));
    expect(new Set(partners.map(({ hair, hairColor, skin }) => [hair, hairColor, skin].join())).size).toBe(MAX_PARTNERS);
  });

  it.each([1, 7, 4, 12, 9, 10, 8, 55])("người chơi mang số %i thì không đồng đội nào trùng số", (number) => {
    const team = dress({ number }).slice(0, -1).map((identity) => identity.number);
    expect(team[0]).toBe(number);
    expect(new Set(team).size).toBe(team.length);
  });

  it.each(KIT_COLORS)("người chơi chọn áo $label: đồng đội mặc y hệt, đối thủ mặc màu khác hẳn", ({ kit }) => {
    const identities = dress({ kit: { ...kit, shorts: "#f4f5f7" } });
    for (const partner of identities.slice(1, -1)) expect(partner.kit).toEqual(identities[0].kit);
    expect(getColorDistance(identities.at(-1)!.kit.jersey, kit.jersey)).toBeGreaterThanOrEqual(230);
  });

  it("đổi tóc hay số áo của người chơi không làm đổi ngoại hình của ai khác, nên chỉ một người phải dựng lại", () => {
    const before = dress();
    const after = dress({ look: { ...DEFAULT_CHARACTER.look, hair: "crew", skin: "#77492f" }, number: 55 });
    expect(after.slice(1)).toEqual(before.slice(1));
    expect(after[0]).not.toEqual(before[0]);
  });
});
