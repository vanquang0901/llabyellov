import { describe, expect, it } from "vitest";
import { seededRandom } from "@/lib/random";
import {
  AWAY_KIT, BODY_TYPES, DEFAULT_LOOKS, getColorDistance, getContrastingKit, HAIR_COLORS, HAIR_STYLES, HOME_KIT, KIT_COLORS,
  parseKit, parseLook, randomLook, SHOE_COLORS, SHORTS_COLORS, SKIN_TONES, type Kit,
} from "./look";

const HEX = /^#[0-9a-f]{6}$/;

describe("bảng chọn ngoại hình", () => {
  it("mỗi dáng người có ít nhất ba kiểu tóc, nữ có đuôi ngựa và tóc bob", () => {
    for (const body of BODY_TYPES) expect(HAIR_STYLES[body].length).toBeGreaterThanOrEqual(3);
    expect(HAIR_STYLES.female.map(({ id }) => id)).toEqual(expect.arrayContaining(["ponytail", "bob"]));
    const ids = BODY_TYPES.flatMap((body) => HAIR_STYLES[body].map(({ id }) => id));
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("mọi màu trong bảng đều là #rrggbb chữ thường và có nhãn", () => {
    const swatches = [...HAIR_COLORS, ...SKIN_TONES, ...SHOE_COLORS, ...SHORTS_COLORS, ...KIT_COLORS, ...KIT_COLORS.map(({ kit, label }) => ({ color: kit.shorts, label }))];
    for (const { color, label } of swatches) {
      expect(color).toMatch(HEX);
      expect(label.length).toBeGreaterThan(0);
    }
    // Mỗi bảng là một nhóm lựa chọn trên giao diện nên không màu nào được lặp lại trong cùng một bảng.
    for (const palette of [HAIR_COLORS, SKIN_TONES, SHOE_COLORS, SHORTS_COLORS, KIT_COLORS]) {
      expect(new Set(palette.map(({ color }) => color)).size).toBe(palette.length);
    }
    // Quần của hai bộ đồng phục mặc định có sẵn trong bảng màu quần.
    expect(SHORTS_COLORS.map(({ color }) => color)).toEqual(expect.arrayContaining([HOME_KIT.shorts, AWAY_KIT.shorts]));
  });

  it("ngoại hình mặc định hợp lệ và hai đội mặc định khác màu rõ", () => {
    for (const body of BODY_TYPES) expect(parseLook(DEFAULT_LOOKS[body])).toEqual(DEFAULT_LOOKS[body]);
    expect(getContrastingKit(HOME_KIT, AWAY_KIT)).toBe(HOME_KIT);
    expect(getContrastingKit(AWAY_KIT, HOME_KIT)).toBe(AWAY_KIT);
  });
});

describe("parseLook và parseKit", () => {
  it("giữ nguyên dữ liệu hợp lệ, chuẩn hoá màu về chữ thường", () => {
    const look = { body: "female", hair: "bob", hairColor: "#1F1A1C", skin: "#a9714b", shoes: "#F2A11C" };
    expect(parseLook(look)).toEqual({ ...look, hairColor: "#1f1a1c", shoes: "#f2a11c" });
    expect(parseKit({ jersey: "#ABCDEF", shorts: "#000000" }, HOME_KIT)).toEqual({ jersey: "#abcdef", shorts: "#000000" });
  });

  it("dữ liệu rác không làm ném lỗi mà thành ngoại hình mặc định", () => {
    for (const junk of [undefined, null, 7, "male", [], () => 1, { body: 3, hair: {}, skin: "red", shoes: "#12345", hairColor: "#gggggg" }]) {
      expect(parseLook(junk)).toEqual(DEFAULT_LOOKS.male);
      expect(parseKit(junk, AWAY_KIT)).toEqual(AWAY_KIT);
    }
  });

  it("kiểu tóc không thuộc dáng người thì đổi về kiểu mặc định của dáng đó", () => {
    expect(parseLook({ body: "male", hair: "ponytail" }).hair).toBe(DEFAULT_LOOKS.male.hair);
    expect(parseLook({ body: "female", hair: "crew" }).hair).toBe(DEFAULT_LOOKS.female.hair);
    expect(parseLook({ body: "female", hair: "bun" }).hair).toBe("bun");
  });

  it("sửa từng trường hỏng, giữ các trường còn đúng", () => {
    expect(parseLook({ body: "female", hair: "bob", skin: "#77492f", shoes: 12 })).toEqual({ ...DEFAULT_LOOKS.female, hair: "bob", skin: "#77492f" });
    expect(parseKit({ jersey: "#101010", shorts: "none" }, HOME_KIT)).toEqual({ jersey: "#101010", shorts: HOME_KIT.shorts });
  });
});

describe("randomLook", () => {
  it("cùng seed thì ra cùng một người, khác seed thì ra nhiều người khác nhau", () => {
    const squad = (seed: number) => {
      const random = seededRandom(seed);
      return Array.from({ length: 12 }, (_, i) => randomLook(random, i % 2 ? "female" : "male"));
    };
    expect(squad(11)).toEqual(squad(11));
    expect(squad(11)).not.toEqual(squad(12));
    expect(new Set(squad(11).map((look) => JSON.stringify(look))).size).toBeGreaterThan(8);
  });

  it("cầu thủ máy phần lớn có màu tóc tự nhiên, tóc bạch kim hiếm gặp", () => {
    const random = seededRandom(21);
    const counts = new Map<string, number>();
    const total = 2400;
    for (let i = 0; i < total; i++) {
      const { hairColor } = randomLook(random, i % 2 ? "female" : "male");
      counts.set(hairColor, (counts.get(hairColor) ?? 0) + 1);
    }
    const share = (label: string) => (counts.get(HAIR_COLORS.find((swatch) => swatch.label === label)!.color) ?? 0) / total;
    // Mười hai người trên sân: trung bình chưa tới nửa người tóc bạch kim, còn nâu và đen chiếm phần lớn.
    expect(share("Bạch kim")).toBeLessThan(0.04);
    expect(share("Bạch kim")).toBeGreaterThan(0);
    for (const label of ["Nâu sẫm", "Nâu hạt dẻ", "Đen"]) expect(share(label)).toBeGreaterThan(0.2);
    expect(share("Nâu sẫm") + share("Nâu hạt dẻ") + share("Đen")).toBeGreaterThan(0.68);
    expect(counts.size).toBe(HAIR_COLORS.length);
  });

  it("luôn hợp lệ, kể cả khi số ngẫu nhiên chạm hai đầu mút", () => {
    for (const random of [() => 0, () => 0.999999, () => 1, seededRandom(3)]) {
      for (const body of BODY_TYPES) {
        const look = randomLook(random, body);
        expect(look.body).toBe(body);
        expect(parseLook(look)).toEqual(look);
      }
    }
  });
});

describe("getContrastingKit", () => {
  const isDistinct = (a: Kit, b: Kit) => getColorDistance(a.jersey, b.jersey) >= 230;

  it("trả lại đúng bộ đã chọn khi hai đội đã khác màu", () => {
    for (const { kit } of KIT_COLORS) {
      for (const { kit: other } of KIT_COLORS) if (isDistinct(kit, other)) expect(getContrastingKit(kit, other)).toBe(kit);
    }
  });

  it("hai đội trùng hoặc gần màu thì đổi sang bộ khác hẳn đối thủ", () => {
    const navy: Kit = { jersey: "#1f3270", shorts: "#1f3270" };
    const orange: Kit = { jersey: "#f2791c", shorts: "#23262e" };
    for (const [kit, other] of [[HOME_KIT, HOME_KIT], [AWAY_KIT, AWAY_KIT], [navy, HOME_KIT], [orange, AWAY_KIT], [HOME_KIT, navy]]) {
      const chosen = getContrastingKit(kit, other);
      expect(chosen).not.toBe(kit);
      expect(isDistinct(chosen, other)).toBe(true);
    }
    expect(getContrastingKit(HOME_KIT, HOME_KIT)).toBe(AWAY_KIT);
    expect(getContrastingKit(AWAY_KIT, AWAY_KIT)).toBe(HOME_KIT);
  });

  it("màu đối thủ nào cũng có bộ thay thế đủ khác", () => {
    const random = seededRandom(9);
    for (let i = 0; i < 300; i++) {
      const jersey = `#${Array.from({ length: 3 }, () => Math.floor(random() * 256).toString(16).padStart(2, "0")).join("")}`;
      const other = { jersey, shorts: jersey };
      expect(isDistinct(getContrastingKit(other, other), other), jersey).toBe(true);
    }
  });
});
