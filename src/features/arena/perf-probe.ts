import type { WebGLRenderer } from "three";
import type { GraphicsState } from "@/features/gameplay/graphics-settings";

type TimerExtension = { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number };

/** Số khoảng cách khung hình gần nhất được giữ lại để tính trung vị và p99. */
const INTERVALS = 600;
const round = (value: number, digits = 2) => Number(value.toFixed(digits));

/**
 * Bộ đo hiệu năng, chỉ bật khi mở trang kèm `?perf`. Gõ `__perf.reset()` trong console, chơi vài giây rồi
 * gõ `__perf.report()` để đọc:
 * - `frameMs`: khoảng cách giữa hai khung hình vẽ liền nhau, trung vị và p99 của 600 khung hình gần nhất.
 *   Đây là con số chính; `fps` tính cả lúc cảnh đứng yên không vẽ nên chỉ có nghĩa khi đang chơi liên tục.
 * - `cpuUpdateMs`, `cpuRenderMs`: CPU cho phần cập nhật trò chơi và phần gửi lệnh vẽ, trung bình mỗi khung hình.
 * - `gpuMs`: thời gian GPU của một khung hình, null nếu trình duyệt không có `EXT_disjoint_timer_query_webgl2`.
 * - `drawCalls`, `triangles`: của khung hình cuối, gồm cả lượt vẽ bóng đổ.
 * - `shadowDraws` / `drawn`: bao nhiêu khung hình phải vẽ lại shadow map.
 * - độ phân giải và mức đồ hoạ đang dùng, số geometry, texture và shader program đang sống.
 * `__perf.probe` là các bộ cộng dồn thô, `__perf.info` là `renderer.info`.
 */
export function createPerfProbe(renderer: WebGLRenderer, getGraphics: () => GraphicsState) {
  if (!new URLSearchParams(window.location.search).has("perf")) return null;
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const timer = gl.getExtension("EXT_disjoint_timer_query_webgl2") as TimerExtension | null;
  const createTotals = () => ({ frames: 0, drawn: 0, shadowDraws: 0, updateMs: 0, renderMs: 0, gpuMs: 0, gpuFrames: 0, since: performance.now() });
  const probe = { ...createTotals(), calls: 0, triangles: 0 };
  const intervals = new Float32Array(INTERVALS);
  let intervalCount = 0;
  let query: WebGLQuery | null = null;

  /** Kết quả của GPU về trễ vài khung hình, nên mỗi lúc chỉ đo một khung hình và hỏi lại ở các khung hình sau. */
  const collect = () => {
    if (!timer || !query || !gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) return;
    if (!gl.getParameter(timer.GPU_DISJOINT_EXT)) {
      probe.gpuMs += gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6;
      probe.gpuFrames++;
    }
    gl.deleteQuery(query);
    query = null;
  };

  const reset = () => {
    Object.assign(probe, createTotals());
    intervalCount = 0;
  };

  const report = () => {
    const sorted = intervals.slice(0, Math.min(intervalCount, INTERVALS)).sort();
    const at = (share: number) => (sorted.length > 0 ? round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]) : null);
    const { quality, autoStep, frameRate, profile } = getGraphics();
    const { width, height } = renderer.domElement;
    const { memory, programs } = renderer.info;
    return {
      fps: round((probe.drawn * 1000) / (performance.now() - probe.since), 1),
      frameMs: { median: at(0.5), p99: at(0.99) },
      cpuUpdateMs: round(probe.updateMs / Math.max(1, probe.frames), 3),
      cpuRenderMs: round(probe.renderMs / Math.max(1, probe.drawn), 3),
      gpuMs: probe.gpuFrames > 0 ? round(probe.gpuMs / probe.gpuFrames, 3) : null,
      hasGpuTimer: timer !== null,
      drawCalls: probe.calls,
      triangles: probe.triangles,
      drawn: probe.drawn,
      shadowDraws: probe.shadowDraws,
      canvas: `${width}×${height}`,
      pixelRatio: round(renderer.getPixelRatio()),
      resolutionScale: profile.resolutionScale,
      shadowMapSize: profile.shadowMapSize,
      quality,
      autoStep,
      frameRate,
      geometries: memory.geometries,
      textures: memory.textures,
      programs: programs?.length ?? 0,
    };
  };

  Object.assign(window, { __perf: { probe, info: renderer.info, reset, report } });

  return {
    /** Phần cập nhật của khung hình bắt đầu lúc `startedAt` vừa xong. */
    endUpdate(startedAt: number) {
      probe.frames++;
      probe.updateMs += performance.now() - startedAt;
    },
    /**
     * Vẽ một khung hình và đo nó. `draw` trả về true nếu có vẽ lại shadow map; `interval` là khoảng cách
     * tới khung hình vẽ ngay trước, ms, null nếu cảnh vừa đứng yên.
     */
    measure(draw: () => boolean, interval: number | null) {
      collect();
      const timed = timer && !query ? gl.createQuery() : null;
      if (timer && timed) {
        query = timed;
        gl.beginQuery(timer.TIME_ELAPSED_EXT, timed);
      }
      const start = performance.now();
      if (draw()) probe.shadowDraws++;
      probe.renderMs += performance.now() - start;
      if (timer && timed) gl.endQuery(timer.TIME_ELAPSED_EXT);
      if (interval !== null) intervals[intervalCount++ % INTERVALS] = interval;
      probe.drawn++;
      probe.calls = renderer.info.render.calls;
      probe.triangles = renderer.info.render.triangles;
    },
  };
}
