import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AUTO_MAX_PIXELS, AUTO_STEPS, BACKDROP_FPS, DEFAULT_GRAPHICS, FRAME_RATES, getAthleteDetail, getFrameCap, getPixelRatio, GRAPHICS_LEVELS,
  GRAPHICS_QUALITIES, parseGraphics, type GraphicsProfile,
} from "./graphics-settings";

const STORAGE_KEY = "llabyellov:graphics:v1";
type Storage = { getItem(key: string): string | null; setItem(key: string, value: string): void };
const createStorage = (initial?: string) => {
  const data = new Map<string, string>(initial === undefined ? [] : [[STORAGE_KEY, initial]]);
  return { data, getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value) };
};
/** Mở lại trang: nạp lại module với bộ nhớ cho trước. */
const loadModule = async (storage: Partial<Storage> | undefined) => {
  vi.resetModules();
  vi.stubGlobal("localStorage", storage);
  return import("./graphics-settings");
};
afterEach(() => vi.unstubAllGlobals());

describe("đọc cài đặt đồ hoạ đã lưu", () => {
  it("mặc định là tự động, nhiều nhất 60 khung hình mỗi giây; cảnh làm nền thì 30", () => {
    expect(DEFAULT_GRAPHICS).toEqual({ quality: "auto", frameRate: 60 });
    expect(GRAPHICS_QUALITIES).toEqual(["auto", "low", "medium", "high"]);
    expect(FRAME_RATES).toEqual([30, 60, "display"]);
    expect(FRAME_RATES.map(getFrameCap)).toEqual([30, 60, null]);
    expect(BACKDROP_FPS).toBe(30);
  });

  it("giá trị hỏng, lạ hoặc bị sửa tay thì phần sai quay về mặc định, phần đúng được giữ", () => {
    expect(parseGraphics({ quality: "low", frameRate: 30 })).toEqual({ quality: "low", frameRate: 30 });
    expect(parseGraphics({ quality: "high", frameRate: "display" })).toEqual({ quality: "high", frameRate: "display" });
    for (const raw of [null, undefined, 3, "high", [], {}]) expect(parseGraphics(raw)).toEqual(DEFAULT_GRAPHICS);
    expect(parseGraphics({ quality: "ultra", frameRate: 30 })).toEqual({ quality: "auto", frameRate: 30 });
    expect(parseGraphics({ quality: "medium", frameRate: "yes" })).toEqual({ quality: "medium", frameRate: 60 });
    expect(parseGraphics({ quality: 2, frameRate: 120 })).toEqual(DEFAULT_GRAPHICS);
    // Trường thừa (bậc tự động của lần chơi trước, thông số bị chèn vào) không được lọt qua.
    expect(parseGraphics({ quality: "high", autoStep: 5, profile: { pixelRatio: 99 } })).toEqual({ quality: "high", frameRate: 60 });
  });

  it("bản cũ lưu ô giới hạn khung hình: dù đã tích hay chưa thì nay đều về 60 khung hình mỗi giây", () => {
    for (const isFrameCapped of [true, false]) {
      expect(parseGraphics({ quality: "medium", isFrameCapped })).toEqual({ quality: "medium", frameRate: 60 });
    }
  });

  it("kho tự sửa dữ liệu hỏng trong bộ nhớ và ghi lại bản sạch ở lần đổi kế tiếp", async () => {
    for (const stored of ["{hỏng", "null", '"high"', '{"quality":"siêu nét","frameRate":"nhanh"}', '{"quality":"low","profile":{"pixelRatio":9}}']) {
      const storage = createStorage(stored);
      const { graphicsSettings } = await loadModule(storage);
      const { quality, frameRate, autoStep, profile } = graphicsSettings.getSnapshot();
      expect(GRAPHICS_QUALITIES).toContain(quality);
      expect(frameRate).toBe(60);
      expect(autoStep).toBe(0);
      expect(profile.pixelRatio).toBeLessThanOrEqual(2);
      graphicsSettings.update({ frameRate: 30 });
      expect(JSON.parse(storage.data.get(STORAGE_KEY)!)).toEqual({ quality, frameRate: 30 });
    }
  });

  it("lưu lại, báo cho nơi đang nghe và đọc lại được ở lần mở sau", async () => {
    const storage = createStorage();
    const { graphicsSettings } = await loadModule(storage);
    const listener = vi.fn();
    const unsubscribe = graphicsSettings.subscribe(listener);
    graphicsSettings.update({ quality: "medium" });
    graphicsSettings.update({ frameRate: 30 });
    unsubscribe();
    graphicsSettings.update({ quality: "low" });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(graphicsSettings.getSnapshot()).toBe(graphicsSettings.getSnapshot());

    const reopened = (await loadModule(storage)).graphicsSettings.getSnapshot();
    expect(reopened).toMatchObject({ quality: "low", frameRate: 30, autoStep: 0 });
    expect(reopened.profile).toEqual(GRAPHICS_LEVELS.low);
  });

  it("vẫn chạy khi trình duyệt chặn bộ nhớ hoặc không có bộ nhớ", async () => {
    const deny = () => {
      throw new Error("SecurityError");
    };
    for (const storage of [{ getItem: deny, setItem: deny }, undefined]) {
      const { graphicsSettings } = await loadModule(storage);
      expect(graphicsSettings.getSnapshot()).toMatchObject(DEFAULT_GRAPHICS);
      graphicsSettings.update({ quality: "high" });
      expect(graphicsSettings.getSnapshot().quality).toBe("high");
    }
  });
});

describe("các mức đồ hoạ", () => {
  const COST = (profile: GraphicsProfile) => ({
    pixels: (profile.pixelRatio * profile.resolutionScale) ** 2,
    shadows: profile.shadowMapSize,
    maxPixels: profile.maxPixels,
    effects: ["off", "low", "medium", "high", "ultra"].indexOf(profile.effects),
    anisotropy: profile.anisotropy,
    athleteShadows: Number(profile.athleteShadows),
    athleteDetail: ["far", "byDistance", "near"].indexOf(profile.athleteDetail),
  });
  const isNoHeavier = (light: GraphicsProfile, heavy: GraphicsProfile) => {
    const [a, b] = [COST(light), COST(heavy)];
    return (Object.keys(a) as (keyof typeof a)[]).every((key) => a[key] <= b[key]);
  };

  it("mức cao giữ đúng hình ảnh trước đây: pixel ratio tới 2, không có trần điểm ảnh, shadow map 2048, khử răng cưa, không giới hạn hiệu ứng", () => {
    expect(GRAPHICS_LEVELS.high).toEqual({
      pixelRatio: 2, resolutionScale: 1, maxPixels: Infinity, shadowMapSize: 2048, anisotropy: 8, effects: "ultra", antialias: true,
      athleteShadows: true, athleteDetail: "near",
    });
  });

  it("thấp nhẹ hơn vừa, vừa nhẹ hơn cao ở mọi mặt; chỉ mức thấp tắt bóng đổ và khử răng cưa", () => {
    const { low, medium, high } = GRAPHICS_LEVELS;
    expect(isNoHeavier(low, medium)).toBe(true);
    expect(isNoHeavier(medium, high)).toBe(true);
    expect(COST(low).pixels).toBeLessThan(COST(medium).pixels);
    expect(COST(medium).pixels).toBeLessThan(COST(high).pixels);
    expect([low, medium, high].map(({ shadowMapSize }) => shadowMapSize)).toEqual([0, 1024, 2048]);
    expect([low, medium, high].map(({ antialias }) => antialias)).toEqual([false, true, true]);
    expect([low, medium, high].map(({ athleteShadows }) => athleteShadows)).toEqual([false, true, true]);
    expect([low, medium, high].map(({ athleteDetail }) => athleteDetail)).toEqual(["far", "byDistance", "near"]);
  });

  it("tự động bắt đầu ở mức cao kèm trần điểm ảnh, và mỗi bậc chỉ nhẹ đi: độ phân giải trước, rồi bóng đổ, rồi hiệu ứng", () => {
    expect(AUTO_STEPS[0]).toEqual({ ...GRAPHICS_LEVELS.high, maxPixels: AUTO_MAX_PIXELS });
    expect(AUTO_STEPS.every(({ maxPixels }) => maxPixels === AUTO_MAX_PIXELS)).toBe(true);
    // Các mức cố định thì người chơi đã tự chọn độ nét, nên không có trần.
    expect(Object.values(GRAPHICS_LEVELS).every(({ maxPixels }) => maxPixels === Infinity)).toBe(true);
    AUTO_STEPS.slice(1).forEach((step, i) => {
      expect(isNoHeavier(step, AUTO_STEPS[i]), `bậc ${i + 1}`).toBe(true);
      expect(step).not.toEqual(AUTO_STEPS[i]);
    });
    const firstChange = (read: (profile: GraphicsProfile) => unknown) => AUTO_STEPS.findIndex((step) => read(step) !== read(AUTO_STEPS[0]));
    const [resolution, shadows, effects] = [
      firstChange(({ resolutionScale }) => resolutionScale),
      firstChange(({ shadowMapSize }) => shadowMapSize),
      firstChange(({ effects: level }) => level),
    ];
    expect(resolution).toBe(1);
    expect(shadows).toBeGreaterThan(resolution);
    expect(effects).toBeGreaterThan(shadows);
    // Độ phân giải không xuống dưới 70 %: thấp hơn thì chữ số áo và vạch sân nhoè thấy rõ.
    expect(Math.min(...AUTO_STEPS.map(({ resolutionScale }) => resolutionScale))).toBe(0.7);
    // Khử răng cưa chỉ đổi được khi tải lại trang nên chế độ tự động không đụng tới.
    expect(AUTO_STEPS.every(({ antialias }) => antialias)).toBe(true);
    // Bậc nào tắt bóng đổ thì người cũng thôi đổ bóng.
    for (const { shadowMapSize, athleteShadows } of AUTO_STEPS) expect(athleteShadows).toBe(shadowMapSize > 0);
  });

  it("pixel ratio không vượt mật độ điểm ảnh của màn hình và nhân với độ phân giải của bậc tự động", () => {
    expect(getPixelRatio(GRAPHICS_LEVELS.high, 1)).toBe(1);
    expect(getPixelRatio(GRAPHICS_LEVELS.high, 3)).toBe(2);
    expect(getPixelRatio(GRAPHICS_LEVELS.medium, 2)).toBe(1.5);
    expect(getPixelRatio(GRAPHICS_LEVELS.low, 2)).toBe(1);
    expect(getPixelRatio(AUTO_STEPS[1], 2)).toBeCloseTo(1.7);
    expect(getPixelRatio(AUTO_STEPS[2], 1)).toBeCloseTo(0.7);
  });

  it("tự động không vẽ quá trần điểm ảnh: cửa sổ kín màn hình Retina hạ mật độ xuống quanh 1,5, cửa sổ nhỏ thì giữ nguyên", () => {
    const [top] = AUTO_STEPS;
    // Cửa sổ nhỏ: 746 × 960 ở mật độ 2 là 2,9 triệu điểm ảnh, dưới trần.
    expect(getPixelRatio(top, 2, 746, 960)).toBe(2);
    // Kín màn hình laptop 14 inch: 1512 × 982 ở mật độ 2 là 5,9 triệu điểm ảnh.
    const ratio = getPixelRatio(top, 2, 1512, 982);
    expect(ratio).toBeCloseTo(1.513, 3);
    expect(1512 * 982 * ratio ** 2).toBeCloseTo(AUTO_MAX_PIXELS, 0);
    // Bậc hạ độ phân giải nhân thêm vào sau trần, nên bậc nào cũng nhẹ hơn bậc trước nó.
    expect(getPixelRatio(AUTO_STEPS[1], 2, 1512, 982)).toBeCloseTo(ratio * 0.85);
    expect(getPixelRatio(AUTO_STEPS[2], 2, 1512, 982)).toBeCloseTo(ratio * 0.7);
  });

  it("trần điểm ảnh không làm nhoè hình: không hạ dưới một điểm ảnh cho mỗi điểm CSS, và các mức cố định không bị hạ", () => {
    const [top] = AUTO_STEPS;
    // Màn hình thường, mật độ 1, dù to tới 4K.
    expect(getPixelRatio(top, 1, 3840, 2160)).toBe(1);
    // Màn hình rất to ở mật độ 2: hạ tới đúng 1 rồi thôi.
    expect(getPixelRatio(top, 2, 3840, 2160)).toBe(1);
    expect(getPixelRatio(GRAPHICS_LEVELS.high, 2, 1512, 982)).toBe(2);
    expect(getPixelRatio(GRAPHICS_LEVELS.medium, 2, 3840, 2160)).toBe(1.5);
    // Khung chưa có kích thước (trang vừa dựng) thì chưa có gì để hạ.
    expect(getPixelRatio(top, 2, 0, 0)).toBe(2);
  });
});

describe("bậc của chế độ tự động trong kho", () => {
  it("đổi bậc thì thông số đổi theo và nơi đang nghe được báo đúng một lần; bậc không được lưu lại", async () => {
    const storage = createStorage();
    const { graphicsSettings, AUTO_STEPS: steps } = await loadModule(storage);
    const listener = vi.fn();
    graphicsSettings.subscribe(listener);
    graphicsSettings.setAutoStep(2);
    graphicsSettings.setAutoStep(2);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(graphicsSettings.getSnapshot()).toMatchObject({ quality: "auto", autoStep: 2 });
    expect(graphicsSettings.getSnapshot().profile).toBe(steps[2]);
    expect(storage.data.size).toBe(0);

    // Lựa chọn khác của người chơi không làm mất bậc đang dùng.
    graphicsSettings.update({ frameRate: 30 });
    expect(graphicsSettings.getSnapshot()).toMatchObject({ autoStep: 2, frameRate: 30 });
    expect(JSON.parse(storage.data.get(STORAGE_KEY)!)).toEqual({ quality: "auto", frameRate: 30 });
    expect((await loadModule(storage)).graphicsSettings.getSnapshot().autoStep).toBe(0);
  });

  it("bậc ngoài khoảng bị kẹp lại; ở mức cố định thì không có tác dụng", async () => {
    const { graphicsSettings, GRAPHICS_LEVELS: levels } = await loadModule(createStorage());
    graphicsSettings.setAutoStep(99);
    expect(graphicsSettings.getSnapshot().autoStep).toBe(AUTO_STEPS.length - 1);
    graphicsSettings.setAutoStep(-4);
    expect(graphicsSettings.getSnapshot().autoStep).toBe(0);

    graphicsSettings.setAutoStep(3);
    graphicsSettings.update({ quality: "high" });
    const listener = vi.fn();
    graphicsSettings.subscribe(listener);
    graphicsSettings.setAutoStep(4);
    expect(listener).not.toHaveBeenCalled();
    expect(graphicsSettings.getSnapshot()).toMatchObject({ quality: "high", autoStep: 0 });
    expect(graphicsSettings.getSnapshot().profile).toBe(levels.high);
    // Quay lại tự động thì bắt đầu lại từ bậc cao nhất.
    graphicsSettings.update({ quality: "auto" });
    expect(graphicsSettings.getSnapshot().autoStep).toBe(0);
  });

  it("mức cho phép đã học được giữ tới khi đóng trang, không báo cho ai, và bị bỏ khi người chơi chọn mức khác hoặc đổi trần khung hình", async () => {
    const storage = createStorage();
    const { graphicsSettings } = await loadModule(storage);
    expect(graphicsSettings.getAutoBudget()).toBeUndefined();
    const listener = vi.fn();
    graphicsSettings.subscribe(listener);
    graphicsSettings.setAutoBudget(20);
    expect(graphicsSettings.getAutoBudget()).toBe(20);
    expect(listener).not.toHaveBeenCalled();
    expect(storage.data.size).toBe(0);

    // Đổi trần khung hình thì nhịp đo được từ nay khác đi, nên mức đã học cũng bỏ.
    graphicsSettings.update({ frameRate: 30 });
    expect(graphicsSettings.getAutoBudget()).toBeUndefined();
    graphicsSettings.setAutoBudget(20);
    // Chọn lại đúng lựa chọn đang dùng thì giữ nguyên.
    graphicsSettings.update({ frameRate: 30 });
    expect(graphicsSettings.getAutoBudget()).toBe(20);
    graphicsSettings.update({ quality: "high" });
    expect(graphicsSettings.getAutoBudget()).toBeUndefined();
    graphicsSettings.setAutoBudget(33);
    graphicsSettings.update({ quality: "auto" });
    expect(graphicsSettings.getAutoBudget()).toBeUndefined();
    expect((await loadModule(storage)).graphicsSettings.getAutoBudget()).toBeUndefined();
  });
});

describe("mức chi tiết của vận động viên", () => {
  it("mức cố định thì không phụ thuộc khoảng cách", () => {
    for (const distance of [1, 14, 60]) {
      expect(getAthleteDetail("near", distance)).toBe("near");
      expect(getAthleteDetail("far", distance)).toBe("far");
    }
  });

  it("theo khoảng cách: xa hơn 15 m thì giảm, phải lại gần dưới 13 m mới tăng lại, nên đứng ở ranh giới không nhấp nháy", () => {
    expect(getAthleteDetail("byDistance", 8)).toBe("near");
    expect(getAthleteDetail("byDistance", 15.1)).toBe("far");
    let detail = getAthleteDetail("byDistance", 12);
    const seen = [14, 14.9, 15.2, 14.9, 14, 13.1, 12.9, 14.5].map((distance) => (detail = getAthleteDetail("byDistance", distance, detail)));
    expect(seen).toEqual(["near", "near", "far", "far", "far", "far", "near", "near"]);
  });
});

describe("mục đồ hoạ trong bảng cài đặt", () => {
  const render = async (stored?: string, autoStep = 0) => {
    // Trên máy chủ bảng luôn hiện mặc định; đọc bằng `getSnapshot` để xem được lựa chọn đã lưu.
    vi.doMock("react", async (importOriginal) => {
      const react = await importOriginal<typeof import("react")>();
      return { ...react, useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot() };
    });
    (await loadModule(createStorage(stored))).graphicsSettings.setAutoStep(autoStep);
    const { ControlsPanel } = await import("./input/controls-panel");
    const html = renderToStaticMarkup(createElement(ControlsPanel));
    vi.doUnmock("react");
    return html;
  };
  /** Lựa chọn đang được tích ở từng nhóm: mức đồ hoạ rồi tới khung hình mỗi giây. */
  const getChecked = (html: string) => [...html.matchAll(/<label[^>]*><input type="radio"[^>]*checked=""[^>]*\/><span>([^<]+)</g)].map((match) => match[1]);

  it("bốn mức đồ hoạ và ba trần khung hình, mỗi lựa chọn một dòng giải thích", async () => {
    const html = await render();
    expect(html).toContain(">Đồ hoạ</h2>");
    expect(html).toContain("Khung hình mỗi giây, nhiều nhất");
    expect(html.match(/type="radio"/g)).toHaveLength(7);
    for (const label of ["Tự động", "Thấp", "Vừa", "Cao", "30", "60", "Theo màn hình"]) {
      expect(html).toMatch(new RegExp(`<span>${label}<span class="[^"]*">[^<]{15,}</span>`));
    }
    expect(getChecked(html)).toEqual(["Tự động", "60"]);
    expect(html).toContain("Đang chạy ở mức cao nhất.");
  });

  it("chế độ tự động đã hạ bậc thì nói rõ đang giảm những gì", async () => {
    expect(await render(undefined, 1)).toContain("Máy đang nặng nên đã giảm: độ phân giải còn 85%.");
    expect(await render(undefined, 3)).toContain("Máy đang nặng nên đã giảm: độ phân giải còn 70%, bóng đổ gọn hơn.");
    expect(await render(undefined, 4)).toContain("Máy đang nặng nên đã giảm: độ phân giải còn 70%, tắt bóng đổ.");
    expect(await render(undefined, 5)).toContain("Máy đang nặng nên đã giảm: độ phân giải còn 70%, tắt bóng đổ, hiệu ứng tối thiểu.");
  });

  it("hiện đúng lựa chọn đã lưu; ngoài chế độ tự động thì không có dòng trạng thái", async () => {
    const html = await render('{"quality":"low","frameRate":30}');
    expect(getChecked(html)).toEqual(["Thấp", "30"]);
    expect(html).not.toContain("Đang chạy ở mức cao nhất.");
    expect(getChecked(await render('{"quality":"high","frameRate":"display"}'))).toEqual(["Cao", "Theo màn hình"]);
  });
});
