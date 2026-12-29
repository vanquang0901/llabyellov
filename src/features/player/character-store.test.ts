import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CHARACTER, isJerseyNumber, parseCharacter } from "./character-store";
import { AWAY_KIT, DEFAULT_LOOKS, HOME_KIT } from "./look";

const STORAGE_KEY = "llabyellov:character:v1";
type Storage = { getItem(key: string): string | null; setItem(key: string, value: string): void };
const createStorage = (initial?: string) => {
  const data = new Map<string, string>(initial === undefined ? [] : [[STORAGE_KEY, initial]]);
  return { data, getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value) };
};
/** Mở lại trang: nạp lại module với bộ nhớ cho trước. */
const loadModule = async (storage: Partial<Storage> | undefined) => {
  vi.resetModules();
  vi.stubGlobal("localStorage", storage);
  return import("./character-store");
};
afterEach(() => vi.unstubAllGlobals());

describe("đọc nhân vật đã lưu", () => {
  it("mặc định là nhân vật nam áo xanh số 10", () => {
    expect(DEFAULT_CHARACTER).toEqual({ look: DEFAULT_LOOKS.male, kit: HOME_KIT, number: 10 });
    expect(parseCharacter(DEFAULT_CHARACTER)).toEqual(DEFAULT_CHARACTER);
  });

  it("dữ liệu hợp lệ được giữ nguyên", () => {
    const character = { look: { ...DEFAULT_LOOKS.female, hair: "bun", skin: "#a9714b" }, kit: AWAY_KIT, number: 99 };
    expect(parseCharacter(character)).toEqual(character);
  });

  it("dữ liệu hỏng, lạ hoặc bị sửa tay thì phần sai quay về mặc định, phần đúng được giữ", () => {
    for (const raw of [null, undefined, 7, "x", []]) expect(parseCharacter(raw)).toEqual(DEFAULT_CHARACTER);
    expect(parseCharacter({ look: "?", kit: 3, number: "7" })).toEqual(DEFAULT_CHARACTER);
    // Kiểu tóc của nữ trên nhân vật nam, màu không phải #rrggbb, số áo ngoài 1–99.
    expect(parseCharacter({ look: { body: "male", hair: "ponytail", hairColor: "red", skin: "#A9714B", shoes: "#12345" }, kit: { jersey: "#ABCDEF" }, number: 100 })).toEqual({
      look: { ...DEFAULT_LOOKS.male, skin: "#a9714b" }, kit: { jersey: "#abcdef", shorts: HOME_KIT.shorts }, number: 10,
    });
    for (const number of [0, -3, 1.5, 100, Number.NaN, Infinity]) expect(parseCharacter({ ...DEFAULT_CHARACTER, number }).number).toBe(10);
    // Trường thừa không được lọt qua.
    expect(parseCharacter({ ...DEFAULT_CHARACTER, admin: true, look: { ...DEFAULT_LOOKS.male, html: "<b>" } })).toEqual(DEFAULT_CHARACTER);
  });

  it("số áo hợp lệ là số nguyên từ 1 tới 99", () => {
    expect([1, 10, 99].every(isJerseyNumber)).toBe(true);
    expect([0, 100, 2.5, "7", null, Number.NaN].some(isJerseyNumber)).toBe(false);
  });
});

describe("kho nhân vật", () => {
  it("tự sửa dữ liệu hỏng trong bộ nhớ và ghi lại bản sạch ở lần đổi kế tiếp", async () => {
    const storage = createStorage(JSON.stringify({ look: { body: "female", hair: "crew", skin: 5 }, kit: { jersey: "blue", shorts: "#167a50" }, number: 0 }));
    const { characterStore } = await loadModule(storage);
    expect(characterStore.getSnapshot()).toEqual({ look: DEFAULT_LOOKS.female, kit: { jersey: HOME_KIT.jersey, shorts: "#167a50" }, number: 10 });
    characterStore.update({ number: 7 });
    expect(JSON.parse(storage.data.get(STORAGE_KEY)!)).toEqual({ look: DEFAULT_LOOKS.female, kit: { jersey: HOME_KIT.jersey, shorts: "#167a50" }, number: 7 });
  });

  it("bộ nhớ chứa chữ không phải JSON, hoặc trình duyệt chặn bộ nhớ, thì dùng mặc định mà không báo lỗi", async () => {
    expect((await loadModule(createStorage("{oops"))).characterStore.getSnapshot()).toEqual(DEFAULT_CHARACTER);
    const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
    const { characterStore } = await loadModule(blocked);
    expect(characterStore.getSnapshot()).toEqual(DEFAULT_CHARACTER);
    characterStore.update({ number: 3 });
    expect(characterStore.getSnapshot().number).toBe(3);
    expect((await loadModule(undefined)).characterStore.getSnapshot()).toEqual(DEFAULT_CHARACTER);
  });

  it("đổi sang dáng người khác thì kiểu tóc không hợp được thay, các màu đã chọn vẫn giữ", async () => {
    const { characterStore } = await loadModule(createStorage());
    const { look } = characterStore.getSnapshot();
    characterStore.update({ look: { ...look, hairColor: "#c9954f" } });
    characterStore.update({ look: { ...characterStore.getSnapshot().look, body: "female" } });
    expect(characterStore.getSnapshot().look).toEqual({ ...look, body: "female", hair: DEFAULT_LOOKS.female.hair, hairColor: "#c9954f" });
  });

  it("báo cho người đang nghe mỗi lần đổi, thôi nghe thì không báo nữa, lần đổi sai bị sửa chứ không lưu bừa", async () => {
    const { characterStore } = await loadModule(createStorage());
    const listener = vi.fn();
    const stop = characterStore.subscribe(listener);
    characterStore.update({ number: 250 });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(characterStore.getSnapshot().number).toBe(10);
    stop();
    characterStore.update({ number: 5 });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
