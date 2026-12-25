import type { DirectionalLight, Scene } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTO_STEPS, DEFAULT_GRAPHICS, graphicsSettings } from "@/features/gameplay/graphics-settings";
import { createStage } from "./create-stage";
import { stubCanvas } from "./test-canvas";
import { VIEWS } from "./views";

/** Renderer giả: ghi lại những gì cảnh yêu cầu, và xử lý cờ vẽ lại shadow map đúng như three.js. */
const gpu = vi.hoisted(() => {
  type Draw = { hasShadowPass: boolean; pixelRatio: number };
  const state = {
    renderers: [] as FakeRenderer[],
    controls: [] as { emit(type: string): void }[],
  };
  class FakeRenderer {
    domElement = { style: {} as Record<string, string>, width: 0, height: 0, addEventListener() {}, removeEventListener() {}, remove() {} };
    shadowMap = { enabled: false, type: 0 };
    toneMapping = 0;
    info = { render: { calls: 0, triangles: 0 }, memory: { geometries: 0, textures: 0 }, programs: [] };
    pixelRatio = 1;
    loop: (() => void) | null = null;
    draws: Draw[] = [];
    isDisposed = false;
    constructor(readonly options: { antialias: boolean }) {
      state.renderers.push(this);
    }
    setPixelRatio(value: number) {
      this.pixelRatio = value;
    }
    getPixelRatio() {
      return this.pixelRatio;
    }
    setSize() {}
    setAnimationLoop(loop: (() => void) | null) {
      this.loop = loop;
    }
    render(scene: Scene) {
      const key = scene.getObjectByName("Key_Light") as DirectionalLight;
      const hasShadowPass = key.castShadow && (key.shadow.autoUpdate || key.shadow.needsUpdate);
      if (hasShadowPass) key.shadow.needsUpdate = false;
      this.draws.push({ hasShadowPass, pixelRatio: this.pixelRatio });
    }
    getContext() {
      return { getExtension: () => null };
    }
    dispose() {
      this.isDisposed = true;
    }
    forceContextLoss() {}
  }
  class FakePmrem {
    fromScene(scene: Scene) {
      // Chụp environment map cũng là một lần vẽ cảnh.
      state.renderers.at(-1)!.render(scene);
      return { texture: {}, dispose() {} };
    }
    dispose() {}
  }
  return { state, FakeRenderer, FakePmrem };
});

vi.mock("three", async (importOriginal) => ({ ...(await importOriginal<typeof import("three")>()), WebGLRenderer: gpu.FakeRenderer, PMREMGenerator: gpu.FakePmrem }));
vi.mock("three/addons/controls/OrbitControls.js", async () => {
  const { Vector3 } = await vi.importActual<typeof import("three")>("three");
  class OrbitControls {
    target = new Vector3();
    listeners = new Map<string, () => void>();
    constructor() {
      gpu.state.controls.push(this);
    }
    addEventListener(type: string, listener: () => void) {
      this.listeners.set(type, listener);
    }
    emit(type: string) {
      this.listeners.get(type)?.();
    }
    update() {}
    dispose() {}
  }
  return { OrbitControls };
});

// Bài nào chạy đầu tiên cũng phải dựng cả nhà thi đấu lúc mã còn nguội: một mình mất gần 3 giây, và
// vượt 5 giây mặc định khi máy đang chạy thêm một lượt kiểm tra khác.
vi.setConfig({ testTimeout: 20_000 });

const HZ_60 = 1000 / 60;
let now = 0;
let screen = { devicePixelRatio: 2, search: "" };
let observers: (() => void)[] = [];

beforeEach(() => {
  stubCanvas();
  now = 1000;
  screen = { devicePixelRatio: 2, search: "" };
  observers = [];
  gpu.state.renderers.length = 0;
  gpu.state.controls.length = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("window", {
    get devicePixelRatio() {
      return screen.devicePixelRatio;
    },
    location: {
      get search() {
        return screen.search;
      },
    },
    matchMedia: () => ({ matches: false }),
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        observers.push(callback);
      }
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  graphicsSettings.update(DEFAULT_GRAPHICS);
  graphicsSettings.setAutoStep(0);
  graphicsSettings.setAutoBudget(undefined);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Khung mặc định ở mật độ 2 là 3,36 triệu điểm ảnh, vừa dưới trần của chế độ tự động, nên vẫn vẽ đủ mật độ. */
const SMALL_WINDOW = { clientWidth: 1200, clientHeight: 700 };
/** Cửa sổ kín màn hình laptop 14 inch. */
const FULL_WINDOW = { clientWidth: 1512, clientHeight: 982 };

function open({ onFrame, size = SMALL_WINDOW }: { onFrame?: (delta: number) => boolean; size?: typeof SMALL_WINDOW } = {}) {
  const frame = { ...size, append() {} };
  const container = frame as unknown as HTMLElement;
  const stage = createStage(container, { fontFamily: "sans-serif", initialShot: VIEWS.overview, onFrame });
  const renderer = gpu.state.renderers.at(-1)!;
  const controls = gpu.state.controls.at(-1)!;
  const key = stage.scene.getObjectByName("Key_Light") as DirectionalLight;
  /** Trình duyệt gọi vòng lặp `count` lần, cách nhau `ms`. Trả về các khung hình đã vẽ trong lúc đó. */
  const tick = (count = 1, ms = HZ_60) => {
    const from = renderer.draws.length;
    for (let i = 0; i < count; i++) {
      now += ms;
      renderer.loop?.();
    }
    return renderer.draws.slice(from);
  };
  /** Người chơi kéo cửa sổ sang cỡ khác. */
  const resize = (next: typeof SMALL_WINDOW) => {
    Object.assign(frame, next);
    observers.at(-1)!();
  };
  // Khung hình đầu vẽ mọi thứ; sau đó cảnh đứng yên.
  tick(2);
  return { stage, renderer, controls, key, tick, resize };
}

describe("cảnh 3D theo cài đặt đồ hoạ", () => {
  it("lúc dựng: độ phân giải, bóng đổ, lọc bề mặt và khử răng cưa lấy từ mức đang chọn", () => {
    const high = open();
    expect(high.renderer.options.antialias).toBe(true);
    expect(high.renderer.pixelRatio).toBe(2);
    expect(high.key.castShadow).toBe(true);
    expect(high.key.shadow.mapSize.x).toBe(2048);

    graphicsSettings.update({ quality: "low" });
    const low = open();
    expect(low.renderer.options.antialias).toBe(false);
    expect(low.renderer.pixelRatio).toBe(1);
    expect(low.key.castShadow).toBe(false);

    graphicsSettings.update({ quality: "medium" });
    const medium = open();
    expect(medium.renderer.options.antialias).toBe(true);
    expect(medium.renderer.pixelRatio).toBe(1.5);
    expect(medium.key.shadow.mapSize.x).toBe(1024);
  });

  it("màn hình mật độ thấp thì không vẽ quá số điểm ảnh thật của nó", () => {
    screen.devicePixelRatio = 1;
    expect(open().renderer.pixelRatio).toBe(1);
  });

  it("đổi mức lúc đang chạy thì áp ngay và vẽ lại một khung hình, không cần cảnh có gì chuyển động", () => {
    const { renderer, key, tick } = open();
    expect(tick(3)).toEqual([]);

    graphicsSettings.update({ quality: "medium" });
    expect(renderer.pixelRatio).toBe(1.5);
    expect(key.shadow.mapSize.toArray()).toEqual([1024, 736]);
    expect(tick(3)).toEqual([{ hasShadowPass: true, pixelRatio: 1.5 }]);

    graphicsSettings.update({ quality: "low" });
    expect(renderer.pixelRatio).toBe(1);
    expect(key.castShadow).toBe(false);
    expect(tick(3)).toEqual([{ hasShadowPass: false, pixelRatio: 1 }]);

    graphicsSettings.update({ quality: "high" });
    expect(renderer.pixelRatio).toBe(2);
    expect(key.castShadow).toBe(true);
    expect(key.shadow.mapSize.toArray()).toEqual([2048, 1456]);
    expect(tick(3)).toEqual([{ hasShadowPass: true, pixelRatio: 2 }]);

    // Đổi trần khung hình không đổi gì về hình ảnh nên không vẽ lại.
    graphicsSettings.update({ frameRate: 30 });
    expect(tick(6)).toEqual([]);
  });

  it("tự động: cửa sổ kín màn hình Retina thì vẽ ở mật độ quanh 1,5; thu nhỏ cửa sổ thì nét lại đủ 2; mức cao thì không hạ", () => {
    const { renderer, resize } = open({ size: FULL_WINDOW });
    expect(renderer.pixelRatio).toBeCloseTo(1.513, 3);
    expect(renderer.draws.at(-1)!.pixelRatio).toBeCloseTo(1.513, 3);

    resize(SMALL_WINDOW);
    expect(renderer.pixelRatio).toBe(2);
    // Đổi cỡ thì vẽ lại ngay ở độ phân giải mới, không chờ khung hình sau.
    expect(renderer.draws.at(-1)!.pixelRatio).toBe(2);

    resize(FULL_WINDOW);
    expect(renderer.pixelRatio).toBeCloseTo(1.513, 3);
    graphicsSettings.update({ quality: "high" });
    expect(renderer.pixelRatio).toBe(2);
  });

  it("cửa sổ sang màn hình có mật độ điểm ảnh khác thì độ phân giải tính lại", () => {
    const { renderer } = open();
    screen.devicePixelRatio = 1;
    observers.at(-1)!();
    expect(renderer.pixelRatio).toBe(1);
    expect(renderer.draws.at(-1)).toEqual({ hasShadowPass: false, pixelRatio: 1 });
  });

  it("cảnh đã huỷ thì không còn nghe cài đặt", () => {
    const { stage, renderer } = open();
    stage.dispose();
    expect(renderer.isDisposed).toBe(true);
    graphicsSettings.update({ quality: "low" });
    expect(renderer.pixelRatio).toBe(2);
  });
});

describe("chỉ vẽ những gì đã đổi", () => {
  it("cảnh đứng yên thì không vẽ; có chuyển động thì vẽ cả bóng đổ", () => {
    let isMoving = false;
    const { tick } = open({ onFrame: () => isMoving });
    expect(tick(30)).toEqual([]);
    isMoving = true;
    const moving = tick(30);
    expect(moving).toHaveLength(30);
    expect(moving.every(({ hasShadowPass }) => hasShadowPass)).toBe(true);
    isMoving = false;
    expect(tick(30)).toEqual([]);
  });

  it("chỉ camera đổi (xoay, lia theo nhân vật, chuyển góc máy, đổi cỡ cửa sổ) thì dùng lại shadow map cũ", () => {
    const { stage, controls, tick } = open();
    controls.emit("change");
    expect(tick()).toEqual([{ hasShadowPass: false, pixelRatio: 2 }]);

    stage.follow(0.4, -0.2);
    expect(tick()).toEqual([{ hasShadowPass: false, pixelRatio: 2 }]);

    stage.moveTo(VIEWS.leftCorner);
    const gliding = tick(70);
    expect(gliding.length).toBeGreaterThan(40);
    expect(gliding.some(({ hasShadowPass }) => hasShadowPass)).toBe(false);
    expect(tick(10)).toEqual([]);

    observers.at(-1)!();
    expect(gpu.state.renderers.at(-1)!.draws.at(-1)!.hasShadowPass).toBe(false);
  });

  it("bám theo nhân vật: camera và điểm nhìn dời cùng một quãng, hoặc mỗi thứ một quãng khi góc máy tự xoay quanh nhân vật", () => {
    const { stage, tick } = open();
    const { camera, controls } = stage;
    const [position, target] = [camera.position.clone(), controls.target.clone()];
    stage.follow(0.4, -0.2);
    expect(camera.position.toArray()).toEqual([position.x + 0.4, position.y, position.z - 0.2]);
    expect(controls.target.toArray()).toEqual([target.x + 0.4, target.y, target.z - 0.2]);

    stage.follow(1, 0, -0.5, 2);
    expect(camera.position.toArray()).toEqual([position.x + 1.4, position.y, position.z - 0.2]);
    expect(controls.target.toArray()).toEqual([target.x - 0.1, target.y, target.z + 1.8]);

    // Đang lướt tới góc máy khác thì đích đến cũng dời theo đúng hai quãng đó.
    stage.moveTo(VIEWS.side);
    stage.follow(1, 0.5, 0, 3);
    tick(70);
    const [toX, toY, toZ] = VIEWS.side.position;
    const [aimX, aimY, aimZ] = VIEWS.side.target;
    expect(camera.position.toArray()).toEqual([toX + 1, toY, toZ + 0.5]);
    expect(controls.target.toArray()).toEqual([aimX, aimY, aimZ + 3]);
  });

  it("`invalidate` (đổi chiều cao lưới, thêm bớt vật) và lưới ẩn hiện vì camera áp sát thì vẽ lại bóng đổ", () => {
    const { stage, controls, tick } = open();
    stage.invalidate();
    expect(tick(2)).toEqual([{ hasShadowPass: true, pixelRatio: 2 }]);

    // Camera chui vào sát lưới: lưới bị ẩn nên bóng của nó cũng phải mất.
    stage.camera.position.set(0.05, 1.5, 0);
    controls.emit("change");
    expect(tick()).toEqual([{ hasShadowPass: true, pixelRatio: 2 }]);
    controls.emit("change");
    expect(tick()).toEqual([{ hasShadowPass: false, pixelRatio: 2 }]);
  });
});

describe("bộ đo `?perf` trong cảnh", () => {
  it("đếm khung hình đã vẽ và số lần phải vẽ lại shadow map", () => {
    screen.search = "?perf";
    const { controls, stage, tick } = open();
    const perf = (window as unknown as { __perf: { reset(): void; report(): Record<string, unknown> } }).__perf;
    perf.reset();
    for (let i = 0; i < 5; i++) {
      controls.emit("change");
      tick();
    }
    stage.invalidate();
    tick();
    expect(perf.report()).toMatchObject({ drawn: 6, shadowDraws: 1, quality: "auto", autoStep: 0, pixelRatio: 2, shadowMapSize: 2048, hasGpuTimer: false });
    expect((perf.report().frameMs as { median: number }).median).toBeCloseTo(HZ_60, 1);

    // Tắt bóng đổ thì không còn lượt vẽ bóng nào để đếm.
    graphicsSettings.update({ quality: "low" });
    perf.reset();
    tick(2);
    expect(perf.report()).toMatchObject({ drawn: 1, shadowDraws: 0, quality: "low", pixelRatio: 1, shadowMapSize: 0 });
  });
});

describe("nhịp khung hình", () => {
  /** Số khung hình vẽ trong 2 giây trên màn hình `hz`, và thời gian trò chơi đã trôi trong lúc đó. */
  const playTwoSeconds = (tick: ReturnType<typeof open>["tick"], deltas: number[], hz: number) => {
    deltas.length = 0;
    const drawn = tick(hz * 2, 1000 / hz).length;
    return { drawn, seconds: deltas.reduce((total, delta) => total + delta, 0) };
  };

  it("mặc định nhiều nhất 60 khung hình/giây: màn hình 120 Hz chỉ chạy một nửa số khung hình, và thời gian trò chơi vẫn trôi đủ", () => {
    const deltas: number[] = [];
    const { tick } = open({ onFrame: (delta) => deltas.push(delta) > 0 });
    const capped = playTwoSeconds(tick, deltas, 120);
    expect(capped.drawn).toBeGreaterThanOrEqual(119);
    expect(capped.drawn).toBeLessThanOrEqual(121);
    expect(capped.seconds).toBeCloseTo(2, 1);
    // Màn hình 60 Hz thì không mất khung hình nào.
    expect(playTwoSeconds(tick, deltas, 60).drawn).toBe(120);
  });

  it("chọn theo màn hình thì vẽ đủ 120 khung hình/giây; chọn 30 thì chỉ còn một phần tư, thời gian trò chơi vẫn trôi đủ", () => {
    const deltas: number[] = [];
    const { tick } = open({ onFrame: (delta) => deltas.push(delta) > 0 });
    graphicsSettings.update({ frameRate: "display" });
    expect(playTwoSeconds(tick, deltas, 120)).toMatchObject({ drawn: 240 });

    graphicsSettings.update({ frameRate: 30 });
    for (const hz of [120, 60]) {
      const slow = playTwoSeconds(tick, deltas, hz);
      expect(slow.drawn).toBeGreaterThanOrEqual(59);
      expect(slow.drawn).toBeLessThanOrEqual(61);
      expect(slow.seconds).toBeCloseTo(2, 1);
    }
  });

  it("cảnh làm nền vẽ nhiều nhất 30 khung hình/giây dù người chơi chọn gì; thôi làm nền thì về lại trần của người chơi", () => {
    const deltas: number[] = [];
    const { stage, tick } = open({ onFrame: (delta) => deltas.push(delta) > 0 });
    const getDrawn = (hz: number) => playTwoSeconds(tick, deltas, hz).drawn;
    stage.setBackdrop(true);
    const backdrop = playTwoSeconds(tick, deltas, 60);
    expect(backdrop.drawn).toBeGreaterThanOrEqual(59);
    expect(backdrop.drawn).toBeLessThanOrEqual(61);
    expect(backdrop.seconds).toBeCloseTo(2, 1);
    stage.setBackdrop(false);
    expect(getDrawn(60)).toBe(120);

    graphicsSettings.update({ frameRate: "display" });
    expect(getDrawn(120)).toBe(240);
    stage.setBackdrop(true);
    expect(getDrawn(120)).toBeLessThanOrEqual(61);
    // Đổi trần lúc đang làm nền thì cảnh nền vẫn chỉ 30.
    graphicsSettings.update({ frameRate: 60 });
    expect(getDrawn(120)).toBeLessThanOrEqual(61);
    stage.setBackdrop(false);
    expect(getDrawn(120)).toBeGreaterThanOrEqual(119);
  });

  it("tự động: cảnh làm nền bị ghìm 30 khung hình/giây thì không bị coi là máy chậm", () => {
    const { stage, renderer, tick } = open({ onFrame: () => true });
    stage.setBackdrop(true);
    tick(60 * 40);
    expect(graphicsSettings.getSnapshot().autoStep).toBe(0);
    expect(renderer.draws.every(({ pixelRatio }) => pixelRatio === 2)).toBe(true);
  });

  it("tự động: người chơi chọn 30 khung hình/giây thì nhịp đó là đúng ý, không hạ bậc; máy không giữ nổi 30 thì vẫn hạ", () => {
    graphicsSettings.update({ frameRate: 30 });
    const { tick } = open({ onFrame: () => true });
    tick(60 * 40);
    expect(graphicsSettings.getSnapshot().autoStep).toBe(0);
    expect(graphicsSettings.getAutoBudget()).toBeCloseTo(1000 / 30, 3);
    // Máy này chỉ đạt 30 khung hình/giây từ bậc 2 trở đi, trên đó thì 20.
    const until = now + 25_000;
    while (now < until) tick(1, graphicsSettings.getSnapshot().autoStep >= 2 ? 1000 / 30 : 50);
    expect(graphicsSettings.getSnapshot().autoStep).toBe(2);
  });

  it("tự động: máy vẽ chậm kéo dài thì hạ độ phân giải trước, tới bậc đủ nhẹ thì dừng", () => {
    let frameMs = 26;
    const { renderer, tick } = open({ onFrame: () => true });
    // Máy này chỉ đạt 60 khung hình/giây từ bậc 2 trở đi.
    const play = (seconds: number) => {
      const until = now + seconds * 1000;
      while (now < until) {
        frameMs = graphicsSettings.getSnapshot().autoStep >= 2 ? HZ_60 : 26;
        tick(1, frameMs);
      }
    };
    play(3);
    expect(graphicsSettings.getSnapshot().autoStep).toBe(0);
    play(20);
    expect(graphicsSettings.getSnapshot()).toMatchObject({ quality: "auto", autoStep: 2 });
    expect(renderer.pixelRatio).toBeCloseTo(2 * 0.7);
    expect(graphicsSettings.getSnapshot().profile).toBe(AUTO_STEPS[2]);
    // Khung hình ngay sau khi đổi bậc đã vẽ ở độ phân giải mới.
    const ratios = [...new Set(renderer.draws.map(({ pixelRatio }) => Number(pixelRatio.toFixed(2))))];
    expect(ratios).toEqual([2, 1.7, 1.4]);
  });

  it("tự động: cảnh vừa dựng còn khựng 50–200 ms trong mấy giây đầu rồi chạy 120 khung hình/giây thì giữ nguyên độ phân giải", () => {
    const { renderer, tick } = open({ onFrame: () => true });
    for (let frame = 0; now < 7000; frame++) tick(1, frame % 3 === 0 ? 50 + ((frame * 37) % 151) : 1000 / 120);
    tick(120 * 60, 1000 / 120);
    expect(graphicsSettings.getSnapshot().autoStep).toBe(0);
    expect(renderer.draws.every(({ pixelRatio }) => pixelRatio === 2)).toBe(true);
  });

  it("tự động: màn hình 50 Hz chỉ phải dò mức của nó một lần, cảnh mở sau trong cùng lần tải trang giữ nguyên bậc cao nhất", () => {
    const first = open({ onFrame: () => true });
    first.tick(50 * 45, 20);
    // Hạ hết bậc mà không nhanh hơn, nên được trả lại bậc cao nhất.
    expect(Math.min(...first.renderer.draws.map(({ pixelRatio }) => pixelRatio))).toBeCloseTo(1.4);
    expect(graphicsSettings.getSnapshot().autoStep).toBe(0);
    expect(graphicsSettings.getAutoBudget()).toBeCloseTo(20, 3);
    first.stage.dispose();

    const second = open({ onFrame: () => true });
    second.tick(50 * 45, 20);
    expect(second.renderer.draws.every(({ pixelRatio }) => pixelRatio === 2)).toBe(true);

    // Người chơi chọn lại mức thì mức đã học bị bỏ, lần sau dò lại từ đầu.
    graphicsSettings.update({ quality: "high" });
    graphicsSettings.update({ quality: "auto" });
    second.tick(50 * 12, 20);
    expect(graphicsSettings.getSnapshot().autoStep).toBeGreaterThan(0);
  });

  it("tự động: cảnh đứng yên rồi mới vẽ lại thì quãng nghỉ không bị tính là khung hình chậm", () => {
    let isMoving = true;
    const { tick } = open({ onFrame: () => isMoving });
    for (let round = 0; round < 40; round++) {
      isMoving = true;
      tick(30);
      isMoving = false;
      // Nghỉ 0,2 giây, ngắn hơn ngưỡng nhận biết đổi tab, lặp lại liên tục.
      tick(1, 200);
    }
    expect(graphicsSettings.getSnapshot().autoStep).toBe(0);
  });

  it("mức cố định thì không bao giờ tự đổi, dù máy chậm tới đâu", () => {
    graphicsSettings.update({ quality: "high" });
    const { renderer, tick } = open({ onFrame: () => true });
    tick(600, 40);
    expect(graphicsSettings.getSnapshot()).toMatchObject({ quality: "high", autoStep: 0 });
    expect(renderer.pixelRatio).toBe(2);
  });

  it("người chơi chọn lại tự động thì đo lại từ bậc cao nhất", () => {
    const { tick } = open({ onFrame: () => true });
    tick(600, 30);
    expect(graphicsSettings.getSnapshot().autoStep).toBeGreaterThan(0);
    graphicsSettings.update({ quality: "medium" });
    graphicsSettings.update({ quality: "auto" });
    expect(graphicsSettings.getSnapshot().autoStep).toBe(0);
    tick(60);
    expect(graphicsSettings.getSnapshot().autoStep).toBe(0);
  });
});
