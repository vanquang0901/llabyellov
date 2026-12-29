import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ACTION_LABELS, DEFAULT_BINDINGS, DEFAULT_CONTROL_SETTINGS, getLoudness } from "./bindings";
import { ControlsPanel } from "./controls-panel";
import { ACTION_IDS, getKeyLabel, getKeyProblem, parseSettings, rebind } from "./settings-store";

const getAllKeys = (bindings: typeof DEFAULT_BINDINGS) => ACTION_IDS.flatMap((id) => bindings[id]);

describe("bảng phím mặc định", () => {
  it("không có phím nào bị dùng hai lần và phím nào cũng có tên hiện được", () => {
    const keys = getAllKeys(DEFAULT_BINDINGS);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.filter((code) => code !== "Escape" && getKeyProblem(code))).toEqual([]);
    expect(["Space", "ShiftLeft", "ControlLeft", "ArrowUp", "KeyW", "Escape"].map(getKeyLabel)).toEqual(["Cách", "Shift trái", "Ctrl", "↑", "W", "Esc"]);
  });

  it("chặn các phím đã có việc khác hoặc thuộc về máy", () => {
    const blocked = ["Digit0", "Numpad7", "MetaLeft", "AltRight", "F5", "F12", "Enter", "NumpadEnter", "Escape", "CapsLock", ""];
    expect(blocked.filter((code) => !getKeyProblem(code))).toEqual([]);
  });
});

describe("đổi phím", () => {
  it("lấy phím khỏi hành động cũ khi hành động đó còn phím khác", () => {
    const next = rebind(DEFAULT_BINDINGS, "jump", 0, "KeyA");
    expect(next.jump).toEqual(["KeyA"]);
    expect(next.left).toEqual(["ArrowLeft"]);
  });

  it("hành động sắp hết phím thì nhận lại phím vừa được thay ra", () => {
    const next = rebind(DEFAULT_BINDINGS, "skillQ", 0, "Space");
    expect(next.skillQ).toEqual(["Space"]);
    expect(next.jump).toEqual(["KeyQ"]);
  });

  it("không cướp phím duy nhất của hành động khác khi chẳng có gì để đổi lại", () => {
    expect(rebind(DEFAULT_BINDINGS, "skillQ", 1, "Space")).toBe(DEFAULT_BINDINGS);
  });

  it("thêm được phím phụ và đổi chỗ hai phím của cùng một hành động", () => {
    expect(rebind(DEFAULT_BINDINGS, "jump", 1, "KeyZ").jump).toEqual(["Space", "KeyZ"]);
    expect(rebind(DEFAULT_BINDINGS, "forward", 0, "ArrowUp").forward).toEqual(["ArrowUp", "KeyW"]);
    expect(rebind(DEFAULT_BINDINGS, "jump", 1, "Space")).toBe(DEFAULT_BINDINGS);
  });

  it("sau nhiều lần đổi bất kỳ vẫn không trùng phím và không hành động nào mất phím", () => {
    const codes = [...getAllKeys(DEFAULT_BINDINGS).filter((code) => code !== "Escape"), "KeyZ", "KeyV", "Slash"];
    let bindings = DEFAULT_BINDINGS;
    for (let i = 0; i < 2000; i++) {
      const action = ACTION_IDS[(i * 7) % ACTION_IDS.length];
      bindings = rebind(bindings, action, i % 2, codes[(i * 13) % codes.length]);
    }
    const keys = getAllKeys(bindings);
    expect(new Set(keys).size).toBe(keys.length);
    expect(ACTION_IDS.filter((id) => bindings[id].length === 0 || bindings[id].length > 2)).toEqual([]);
  });
});

describe("đọc lại cài đặt đã lưu", () => {
  it.each([null, 3, "abc", [], {}])("dữ liệu lạ %j thì dùng mặc định", (raw) => {
    expect(parseSettings(raw)).toEqual(DEFAULT_CONTROL_SETTINGS);
  });

  it("giữ phần đúng, thay phần sai bằng mặc định", () => {
    const parsed = parseSettings({
      aimSpeed: 0.5, orbitSpeed: 99, zoomSpeed: "1", volume: Number.NaN, isMouseSwapped: "có", isMuted: "có",
      bindings: { jump: ["KeyZ"], fly: ["KeyV"], sprint: ["Digit1", 5, "ShiftLeft"], camera: "KeyC", left: ["KeyA", "ArrowLeft", "KeyB"] },
    });
    expect(parsed).toEqual({
      ...DEFAULT_CONTROL_SETTINGS, aimSpeed: 0.5,
      bindings: { ...DEFAULT_BINDINGS, jump: ["KeyZ"], sprint: ["ShiftLeft"] },
    });
  });

  it("cài đặt lưu từ trước khi có nút tắt tiếng thì đọc ra là đang có tiếng, và phím tắt tiếng nhận phím mặc định", () => {
    const { mute, ...before } = DEFAULT_BINDINGS;
    const parsed = parseSettings({ volume: 0.3, bindings: before });
    expect(parsed).toMatchObject({ volume: 0.3, isMuted: false });
    expect(parsed.bindings.mute).toEqual(mute);
    expect(parseSettings({ isMuted: true }).isMuted).toBe(true);
    expect(getLoudness({ volume: 0.3, isMuted: true })).toBe(0);
    expect(getLoudness({ volume: 0.3, isMuted: false })).toBe(0.3);
  });

  it("phím bị lưu trùng chỉ thuộc về một hành động", () => {
    const { bindings } = parseSettings({ bindings: { jump: ["KeyC"], camera: ["KeyC"], skillQ: ["KeyW"], forward: ["KeyW"] } });
    const keys = getAllKeys(bindings);
    expect(new Set(keys).size).toBe(keys.length);
    expect(ACTION_IDS.filter((id) => bindings[id].length === 0)).toEqual([]);
  });

  it("phím mặc định của hành động bị thiếu không giành mất phím người chơi đã chọn", () => {
    const { bindings } = parseSettings({ bindings: { jump: ["ArrowUp"] } });
    expect(bindings.jump).toEqual(["ArrowUp"]);
    expect(bindings.forward).toEqual(["KeyW"]);
  });

  it("hành động bị thiếu mà phím mặc định đã có chủ thì chỉ đòi lại đúng phím đó, các phím khác giữ nguyên", () => {
    const custom = { forward: ["KeyI"], left: ["KeyJ"], back: ["KeyK"], right: ["KeyL"], jump: ["KeyC"] };
    for (const stored of [custom, { ...custom, camera: [42] }]) {
      const { bindings } = parseSettings({ bindings: stored });
      expect(bindings).toEqual({ ...DEFAULT_BINDINGS, ...custom, camera: ["KeyC"], jump: ["Space"] });
    }
    // Chủ cũ còn phím khác thì giữ phím đó, không cần quay về mặc định.
    expect(parseSettings({ bindings: { ...custom, jump: ["KeyC", "KeyZ"] } }).bindings).toMatchObject({ ...custom, camera: ["KeyC"], jump: ["KeyZ"] });
  });

  it("đòi lại phím theo dây chuyền vẫn không trùng phím và không hành động nào mất phím", () => {
    const { bindings } = parseSettings({ bindings: { forward: ["KeyI"], jump: ["KeyC"], skillQ: ["Space"], skillE: ["KeyQ"] } });
    expect(bindings).toEqual({ ...DEFAULT_BINDINGS, forward: ["KeyI"], camera: ["KeyC"], jump: ["Space"], skillQ: ["KeyQ"], skillE: ["KeyE"] });
    const keys = getAllKeys(bindings);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe("kho cài đặt", () => {
  const loadStore = async (storage: Partial<Storage> | undefined) => {
    vi.resetModules();
    vi.stubGlobal("localStorage", storage);
    return (await import("./settings-store")).controlSettings;
  };
  afterEach(() => vi.unstubAllGlobals());

  it("lưu lại, báo cho nơi đang nghe và đọc lại được ở lần mở sau", async () => {
    const data = new Map<string, string>();
    const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value) };
    const store = await loadStore(storage);
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    store.update({ volume: 0.2, bindings: rebind(DEFAULT_BINDINGS, "jump", 0, "KeyZ") });
    unsubscribe();
    store.update({ isMouseSwapped: true });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toBe(store.getSnapshot());

    const reopened = await loadStore(storage);
    expect(reopened.getSnapshot()).toMatchObject({ volume: 0.2, isMouseSwapped: true, bindings: { jump: ["KeyZ"] } });
  });

  it("tắt tiếng được nhớ lại ở lần mở sau, và âm lượng vẫn giữ nguyên để bật lại là về mức cũ", async () => {
    const data = new Map<string, string>();
    const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value) };
    const store = await loadStore(storage);
    expect(store.getSnapshot().isMuted).toBe(false);
    store.update({ volume: 0.35 });
    const listener = vi.fn();
    store.subscribe(listener);
    store.toggleMuted();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()).toMatchObject({ isMuted: true, volume: 0.35 });
    expect(getLoudness(store.getSnapshot())).toBe(0);

    const reopened = await loadStore(storage);
    expect(reopened.getSnapshot()).toMatchObject({ isMuted: true, volume: 0.35 });
    reopened.toggleMuted();
    expect(reopened.getSnapshot().isMuted).toBe(false);
    expect(getLoudness(reopened.getSnapshot())).toBe(0.35);
  });

  it("vẫn chạy khi trình duyệt chặn bộ nhớ hoặc dữ liệu không đọc được", async () => {
    const deny = () => {
      throw new Error("SecurityError");
    };
    const store = await loadStore({ getItem: deny, setItem: deny });
    expect(store.getSnapshot()).toEqual(DEFAULT_CONTROL_SETTINGS);
    store.update({ volume: 0 });
    expect(store.getSnapshot().volume).toBe(0);
    expect((await loadStore({ getItem: () => "{hỏng" })).getSnapshot()).toEqual(DEFAULT_CONTROL_SETTINGS);
  });
});

describe("bảng cài đặt", () => {
  const html = renderToStaticMarkup(createElement(ControlsPanel));

  it("hiện đủ hành động, mỗi ô phím có tên cho trình đọc màn hình", () => {
    expect(ACTION_IDS.filter((id) => !html.includes(`>${ACTION_LABELS[id]}</th>`))).toEqual([]);
    expect(html).toContain('aria-label="Nhảy, phím chính: Cách"');
    expect(html).toContain('aria-label="Nhảy, phím phụ: Trống"');
    // Lời nhắc phải kể đủ các tổ hợp trình duyệt giữ riêng và khuyên dùng phím thay thế cho mọi tổ hợp.
    for (const combo of ["Ctrl + W", "Ctrl + T ", "Ctrl + Tab"]) expect(html).toContain(combo);
    expect(html).toContain("Hãy dùng phím X để hạ thấp người mỗi khi bấm kèm phím khác.");
  });

  it("Esc luôn là phím tạm dừng nên không có nút để đổi", () => {
    expect(html).not.toContain("phím chính: Esc");
    expect(html).toContain('aria-label="Tạm dừng, phím phụ: P"');
  });
});
