import type { WebGLRenderer } from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AUTO_STEPS, type GraphicsState } from "@/features/gameplay/graphics-settings";
import { createPerfProbe } from "./perf-probe";

type Report = Record<string, unknown> & { frameMs: { median: number | null; p99: number | null } };
type Perf = { probe: Record<string, number>; info: unknown; reset(): void; report(): Report };

const GRAPHICS: GraphicsState = { quality: "auto", frameRate: 60, autoStep: 2, profile: AUTO_STEPS[2] };
const TIME_ELAPSED = 0x88bf;
let now = 0;

/** WebGL giả: mỗi truy vấn thời gian trả kết quả sau `delay` khung hình. */
function createGl({ hasTimer = true, delay = 2, gpuNs = 4_200_000, isDisjoint = false } = {}) {
  const queries: { age: number; isOpen: boolean }[] = [];
  const log = { begun: 0, ended: 0, deleted: 0 };
  const gl = {
    QUERY_RESULT: 1,
    QUERY_RESULT_AVAILABLE: 2,
    getExtension: (name: string) => (hasTimer && name === "EXT_disjoint_timer_query_webgl2" ? { TIME_ELAPSED_EXT: TIME_ELAPSED, GPU_DISJOINT_EXT: 0x8fbb } : null),
    createQuery: () => queries[queries.push({ age: 0, isOpen: false }) - 1],
    beginQuery(target: number, query: { isOpen: boolean }) {
      expect(target).toBe(TIME_ELAPSED);
      expect(queries.some(({ isOpen }) => isOpen)).toBe(false);
      query.isOpen = true;
      log.begun++;
    },
    endQuery() {
      queries.find(({ isOpen }) => isOpen)!.isOpen = false;
      log.ended++;
    },
    getQueryParameter: (query: { age: number }, name: number) => (name === 2 ? query.age++ >= delay : gpuNs),
    getParameter: () => isDisjoint,
    deleteQuery: () => void log.deleted++,
  };
  return { gl, log };
}

function open(search: string, glOptions?: Parameters<typeof createGl>[0]) {
  now = 5000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const target: { location: { search: string }; __perf?: Perf } = { location: { search } };
  vi.stubGlobal("window", target);
  const { gl, log } = createGl(glOptions);
  const info = { render: { calls: 0, triangles: 0 }, memory: { geometries: 61, textures: 40 }, programs: new Array(37) };
  const renderer = { getContext: () => gl, info, domElement: { width: 1792, height: 1008 }, getPixelRatio: () => 1.4 } as unknown as WebGLRenderer;
  const perf = createPerfProbe(renderer, () => GRAPHICS);
  /** Một khung hình: cập nhật mất `updateMs`, vẽ mất `renderMs`, cách khung hình trước `interval`. */
  const frame = ({ updateMs = 1, renderMs = 2, interval = 16.7 as number | null, hasShadows = true } = {}) => {
    const startedAt = now;
    now += updateMs;
    perf!.endUpdate(startedAt);
    perf!.measure(() => {
      now += renderMs;
      Object.assign(info.render, { calls: 98, triangles: 143_210 });
      return hasShadows;
    }, interval);
    now += (interval ?? 16.7) - updateMs - renderMs;
  };
  return { perf, target, log, frame };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("bộ đo hiệu năng `?perf`", () => {
  it("không có `?perf` thì không đo và không gắn gì lên window", () => {
    const { perf, target, log } = open("?quality=high");
    expect(perf).toBeNull();
    expect(target.__perf).toBeUndefined();
    expect(log.begun).toBe(0);
  });

  it("báo cáo nhịp khung hình, CPU, GPU, lệnh vẽ, độ phân giải và mức đồ hoạ đang dùng", () => {
    const { target, frame } = open("?perf");
    for (let i = 0; i < 99; i++) frame();
    frame({ interval: 50, hasShadows: false });
    const report = target.__perf!.report();
    expect(report).toMatchObject({
      frameMs: { median: 16.7, p99: 50 },
      cpuUpdateMs: 1,
      cpuRenderMs: 2,
      gpuMs: 4.2,
      hasGpuTimer: true,
      drawCalls: 98,
      triangles: 143_210,
      drawn: 100,
      shadowDraws: 99,
      canvas: "1792×1008",
      pixelRatio: 1.4,
      resolutionScale: 0.7,
      shadowMapSize: 2048,
      quality: "auto",
      autoStep: 2,
      frameRate: 60,
      geometries: 61,
      textures: 40,
      programs: 37,
    });
    expect(report.fps).toBeCloseTo(100 / (99 * 0.0167 + 0.05), 0);
  });

  it("mỗi lúc chỉ có một truy vấn GPU; kết quả về trễ vẫn được cộng, và không truy vấn nào bị bỏ quên", () => {
    const { target, log, frame } = open("?perf", { delay: 3 });
    for (let i = 0; i < 40; i++) frame();
    expect(log.begun).toBe(log.ended);
    expect(log.begun).toBeGreaterThan(5);
    expect(log.begun).toBeLessThan(40);
    expect(log.begun - log.deleted).toBeLessThanOrEqual(1);
    expect(target.__perf!.probe.gpuFrames).toBe(log.deleted);
    expect(target.__perf!.report().gpuMs).toBe(4.2);
  });

  it("phép đo GPU bị ngắt quãng thì bỏ; trình duyệt không có bộ đếm GPU thì báo null chứ không hỏng", () => {
    const disjoint = open("?perf", { isDisjoint: true });
    for (let i = 0; i < 20; i++) disjoint.frame();
    expect(disjoint.target.__perf!.report()).toMatchObject({ gpuMs: null, hasGpuTimer: true });

    const none = open("?perf", { hasTimer: false });
    for (let i = 0; i < 20; i++) none.frame();
    expect(none.log.begun).toBe(0);
    expect(none.target.__perf!.report()).toMatchObject({ gpuMs: null, hasGpuTimer: false, cpuRenderMs: 2 });
  });

  it("khung hình đầu sau khi cảnh đứng yên không được tính vào nhịp; `reset` bắt đầu đo lại", () => {
    const { target, frame } = open("?perf");
    expect(target.__perf!.report().frameMs).toEqual({ median: null, p99: null });
    frame({ interval: null });
    expect(target.__perf!.report().frameMs).toEqual({ median: null, p99: null });
    for (let i = 0; i < 10; i++) frame({ interval: 8.3 });
    expect(target.__perf!.report().frameMs.median).toBeCloseTo(8.3, 1);

    target.__perf!.reset();
    expect(target.__perf!.report()).toMatchObject({ drawn: 0, shadowDraws: 0, frameMs: { median: null, p99: null }, cpuRenderMs: 0, gpuMs: null });
    // Số lệnh vẽ của khung hình cuối vẫn đọc được sau khi đo lại.
    expect(target.__perf!.report().drawCalls).toBe(98);
  });
});
