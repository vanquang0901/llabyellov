import type { PlayState } from "../play-state";

const RISKY_CHANCE = 0.5;

/**
 * Cú đang ngắm lệch bao xa khi thả đúng nhịp và có bao nhiêu phần rơi trong sân. Thả lệch nhịp thì
 * bóng còn lệch thêm, nên nhãn phải nói rõ đây là con số của cú đúng nhịp. Cao bằng thanh thể lực
 * đứng cạnh, để lúc hiện ra không làm hàng cao thêm.
 */
export function AccuracyNote({ radius, chance }: NonNullable<PlayState["accuracy"]>) {
  return (
    <dl className="grid h-11 w-44 max-w-full grid-cols-[minmax(0,1fr)_auto] content-center gap-x-2 rounded-md bg-slate-900/70 px-2 text-xs leading-4 whitespace-nowrap">
      <dt className="truncate text-white/80">Lệch khi đúng nhịp</dt>
      <dd className="text-right font-bold tabular-nums">{radius.toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} m</dd>
      <dt className="truncate text-white/80">Vào sân</dt>
      <dd className={`text-right font-bold tabular-nums ${chance < RISKY_CHANCE ? "text-red-200" : ""}`}>{Math.round(chance * 100)}%</dd>
    </dl>
  );
}
