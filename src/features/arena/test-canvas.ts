/**
 * Canvas giả cho các bài kiểm tra chạy ngoài trình duyệt: mọi lệnh vẽ đều được nhận và bỏ qua,
 * đủ để dựng nhà thi đấu và quả bóng rồi đếm hình học của chúng.
 */
export function stubCanvas() {
  const context: unknown = new Proxy(() => undefined, {
    get: (_target, key) => (key === "canvas" ? { width: 1, height: 1 } : context),
    set: () => true,
    apply: () => context,
  });
  (globalThis as { document?: unknown }).document ??= {
    createElement: () => ({ width: 1, height: 1, style: {}, getContext: () => context }),
  };
}
