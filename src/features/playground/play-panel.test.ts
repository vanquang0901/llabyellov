import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Key } from "@/features/gameplay/hud/key-guide";
import type { Playground } from "./create-playground";
import { FEEDS } from "./feeds";
import { PlayPanel } from "./play-panel";

describe("tab chơi tự do", () => {
  it("phím gọi bóng vẽ bằng đúng ô phím của bảng hướng dẫn", () => {
    const playground = { feed() {}, reset() {} } as unknown as Playground;
    const html = renderToStaticMarkup(createElement(PlayPanel, { playground, onStart() {} }));
    for (const { key, label } of FEEDS) expect(html).toContain(`${renderToStaticMarkup(createElement(Key, null, key))}${label}`);
    // Mọi ô phím trên tab, của nút gọi bóng lẫn của bảng hướng dẫn, cùng một kiểu.
    const looks = new Set([...html.matchAll(/<kbd class="([^"]*)"/g)].map(([, look]) => look));
    expect(looks.size).toBe(1);
  });
});
