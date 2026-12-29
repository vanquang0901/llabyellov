import { describe, expect, it } from "vitest";
import { AVERAGE_ATTRIBUTES, type Attributes } from "@/features/gameplay/attributes";
import { PLAYER_STYLES, STYLE_IDS } from "@/features/gameplay/player-styles";
import { AWAY_KIT, DEFAULT_LOOKS, KIT_COLORS, type Look } from "@/features/player/look";
import { seededRandom } from "@/lib/random";
import { buildLineup } from "../lineup";
import { parseMessage, PROTOCOL } from "./messages";

const envelope = { f: "mayso0001", m: 1 };
const look: Look = { ...DEFAULT_LOOKS.female, hair: "bob", hairColor: "#c9954f" };
const lineup = buildLineup(3, seededRandom(4), { number: 99, role: "auto", attributes: AVERAGE_ATTRIBUTES, look });
const join = { t: "join", lineup, kit: KIT_COLORS[4].kit, ...envelope };
const begin = { t: "begin", to: "mayso0002", serve: 1, lineup, kit: AWAY_KIT, ...envelope };
/** Tin đi qua mạng dưới dạng JSON, nên thử đúng đường đó. */
const overWire = (message: unknown) => parseMessage(JSON.parse(JSON.stringify(message)));
const withName = (name: unknown) => ({ ...join, lineup: [{ ...lineup[0], name }, ...lineup.slice(1)] });
const withLook = (change: object) => ({ ...join, lineup: [{ ...lineup[0], look: { ...lineup[0].look, ...change } }, ...lineup.slice(1)] });

describe("đội hình gửi qua mạng", () => {
  it("giao thức đã lên phiên bản mới, để bản cũ (chưa có cấp Hell, hoặc Hell chưa đọc đường bóng, chưa chuyền nhanh, chưa giữ lưới, hoặc chưa cấp nào đỡ bằng phản xạ) bị từ chối ngay từ lời chào", () => {
    // Hai máy cùng mô phỏng cầu thủ máy: khác cách chơi là hai màn hình ra hai trận khác nhau.
    expect(PROTOCOL).toBe(14);
  });

  describe("chỉ số của người chơi phải nằm trong giới hạn chung", () => {
    const human = lineup.findIndex(({ isHuman }) => isHuman);
    const withAttributes = (index: number, change: Partial<Attributes>) => ({ ...join, lineup: lineup.map((member, i) => (i === index ? { ...member, attributes: { ...member.attributes, ...change } } : member)) });

    it("các kiểu có sẵn và bộ tự chỉnh hợp lệ thì đi qua nguyên vẹn", () => {
      for (const id of STYLE_IDS) {
        const sent = withAttributes(human, PLAYER_STYLES[id].attributes);
        expect(overWire(sent)).toEqual(sent);
      }
      expect(overWire(withAttributes(human, { power: 0.7, defense: 0.5 }))).not.toBeNull();
    });

    it.each([
      ["tổng quá 520 điểm", { power: 0.8, accuracy: 0.8, jump: 0.8, speed: 0.8, reaction: 0.8, technique: 0.8, stamina: 0.8, defense: 0.8 }],
      ["một chỉ số hơn chỉ số thấp nhất quá 20 điểm", { power: 0.81 }],
      ["một chỉ số thấp hơn các chỉ số khác quá 20 điểm", { defense: 0.39 }],
      ["điểm lẻ để lách tổng", { power: 0.654, accuracy: 0.654, jump: 0.654, speed: 0.654, reaction: 0.654, technique: 0.654, stamina: 0.654, defense: 0.654 }],
    ])("bỏ đội hình có người chơi %s", (_, change) => {
      expect(overWire(withAttributes(human, change))).toBeNull();
    });

    it("cầu thủ máy được tuyển ngẫu nhiên nên không bị giới hạn này", () => {
      const bot = lineup.findIndex(({ isHuman }) => !isHuman);
      expect(overWire(withAttributes(bot, { power: 1, defense: 0.4 }))).not.toBeNull();
    });
  });

  it("tên từng cầu thủ máy đi và về nguyên vẹn, người chơi thì chưa có tên", () => {
    const names = lineup.map(({ name }) => name);
    expect(names.filter((name) => name !== "")).toHaveLength(2);
    expect(lineup.find(({ isHuman }) => isHuman)!.name).toBe("");
    expect(overWire(join)).toMatchObject({ lineup: names.map((name) => ({ name })) });
    expect(overWire(withName("Mỹ Linh"))).toMatchObject({ lineup: [{ name: "Mỹ Linh" }, ...names.slice(1).map((name) => ({ name }))] });
  });

  it("ngoại hình từng người và đồng phục đi và về nguyên vẹn", () => {
    expect(overWire(join)).toEqual(join);
    expect(overWire(begin)).toEqual(begin);
    expect(lineup.map(({ look: { body } }) => body)).toEqual(["female", "female", "female"]);
  });

  it("màu viết hoa được đưa về chữ thường, trường thừa bị bỏ lại", () => {
    const loud = { ...join, kit: { jersey: "#F2B61C", shorts: "#1D2F6B", logo: "x" }, lineup: lineup.map((member) => ({ ...member, look: { ...member.look, skin: member.look.skin.toUpperCase(), html: "<b>" } })) };
    expect(overWire(loud)).toEqual({ ...join, kit: { jersey: "#f2b61c", shorts: "#1d2f6b" } });
  });

  it.each([
    ["đội hình của bản cũ, chưa có ngoại hình", { ...join, lineup: lineup.map(({ number, role, isHuman, attributes }) => ({ number, role, isHuman, attributes })) }],
    ["thiếu đồng phục", { t: "join", lineup, ...envelope }],
    ["ngoại hình không phải object", { ...join, lineup: [{ ...lineup[0], look: "female" }, ...lineup.slice(1)] }],
    ["dáng người lạ", withLook({ body: "robot" })],
    ["kiểu tóc của dáng người khác", withLook({ hair: "crew" })],
    ["màu không phải #rrggbb", withLook({ skin: "red" })],
    ["màu chứa mã lạ", withLook({ hairColor: "#fff\"><script>" })],
    ["màu là số", withLook({ shoes: 0xffffff })],
    ["đồng phục thiếu màu quần", { ...join, kit: { jersey: "#2456d6" } }],
    ["đồng phục là chuỗi", { ...join, kit: "#2456d6" }],
    ["đội hình của bản cũ, chưa có tên", { ...join, lineup: lineup.map(({ number, role, isHuman, attributes, look }) => ({ number, role, isHuman, attributes, look })) }],
    ["tên chứa mã lạ", withName("<b>An</b>")],
    ["tên dài quá mức", withName("Nguyễn Văn An Bình")],
    ["tên có khoảng trắng thừa", withName(" An ")],
    ["tên có ký tự xuống dòng", withName("An\nBình")],
    ["tên là số", withName(7)],
    ["số áo 0", { ...join, lineup: [{ ...lineup[0], number: 0 }, ...lineup.slice(1)] }],
    ["số áo 100", { ...begin, lineup: [{ ...lineup[0], number: 100 }, ...lineup.slice(1)] }],
  ])("bỏ tin hỏng: %s", (_, raw) => {
    expect(overWire(raw)).toBeNull();
  });
});
