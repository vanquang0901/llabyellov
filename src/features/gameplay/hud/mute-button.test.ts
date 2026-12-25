import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ControlSettings } from "../input/bindings";

/** Dựng nút với cài đặt cho trước. Trên máy chủ nút luôn hiện mặc định; đọc bằng `getSnapshot` để xem được cài đặt đã đổi. */
const render = async (change: Partial<ControlSettings> = {}) => {
  vi.resetModules();
  vi.doMock("react", async (importOriginal) => {
    const react = await importOriginal<typeof import("react")>();
    return { ...react, useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot() };
  });
  const { controlSettings } = await import("../input/settings-store");
  controlSettings.update(change);
  const { MuteButton } = await import("./mute-button");
  const html = renderToStaticMarkup(createElement(MuteButton, { className: "nút" }));
  vi.doUnmock("react");
  return html;
};
afterEach(() => vi.resetModules());

/** Nét gạch chéo đè lên cái loa. */
const CROSS = "M11 6l3.5 4M14.5 6L11 10";

describe("nút tắt, bật tiếng", () => {
  it("đang có tiếng: chữ là việc sẽ làm khi bấm, hình là cái loa đang kêu, kèm lời nhắc phím", async () => {
    const html = await render();
    expect(html).toMatch(/^<button type="button" title="Phím M" class="[^"]*nút">/);
    expect(html).toContain(">Tắt tiếng</button>");
    expect(html).not.toContain(CROSS);
    // Hình chỉ để nhìn, trình đọc màn hình đọc chữ.
    expect(html).toContain('aria-hidden="true"');
  });

  it("đang tắt tiếng: chữ đổi thành bật tiếng và cái loa bị gạch chéo", async () => {
    const html = await render({ isMuted: true });
    expect(html).toContain(">Bật tiếng</button>");
    expect(html).toContain(CROSS);
  });

  it("người chơi đổi phím thì lời nhắc đổi theo", async () => {
    const { DEFAULT_BINDINGS } = await import("../input/bindings");
    expect(await render({ bindings: { ...DEFAULT_BINDINGS, mute: ["KeyN", "KeyM"] } })).toContain('title="Phím N"');
  });
});
