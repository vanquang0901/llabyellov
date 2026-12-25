import type { Button } from "../input/bindings";

export type MouseSide = "left" | "right";
export const SIDE_LABELS: Record<MouseSide, string> = { left: "Chuột trái", right: "Chuột phải" };

/** Nút chuột thật ứng với nút chính hoặc phụ, theo cài đặt đảo chuột. */
export const getMouseSide = (button: Button, isMouseSwapped: boolean): MouseSide => ((button === "primary") === isMouseSwapped ? "right" : "left");

/** Hình con chuột với nút cần bấm được tô đậm. */
export function MouseIcon({ side }: { side: MouseSide }) {
  return (
    <svg viewBox="0 0 14 18" aria-hidden className="h-4.5 w-3.5 shrink-0 fill-none stroke-current">
      <rect x="0.75" y="0.75" width="12.5" height="16.5" rx="5.5" strokeWidth="1.5" />
      <path d="M7 1.5v6M1 7.5h12" />
      <path d="M6.5 1.5v5.5H1.5V6a4.5 4.5 0 0 1 5-4.5z" className="fill-current stroke-none" transform={side === "right" ? "matrix(-1 0 0 1 14 0)" : undefined} />
    </svg>
  );
}
