import { describe, expect, it } from "vitest";
import { AVERAGE_ATTRIBUTES } from "@/features/gameplay/attributes";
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
  it("giao thức đã lên phiên bản mới, để bản cũ chưa có tên cầu thủ bị từ chối ngay từ lời chào", () => {
    expect(PROTOCOL).toBe(4);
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
