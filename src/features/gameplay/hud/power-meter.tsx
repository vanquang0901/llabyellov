import type { PlayState } from "../play-state";
import { getPowerStage, POWER_CONFIG, POWER_STAGES, type PowerStage } from "../power";

/** Mức càng cao thì đoạn càng cao và đổi màu, để liếc qua hình dáng cũng biết đang ở mức nào. */
const STAGE_LOOKS: Record<PowerStage["id"], { height: string; fill: string }> = {
  low: { height: "h-[40%]", fill: "bg-slate-200" },
  medium: { height: "h-[60%]", fill: "bg-amber-300" },
  high: { height: "h-[80%]", fill: "bg-orange-400" },
  max: { height: "h-full", fill: "bg-red-500" },
};
/** `isRisky`: từ đoạn này trở lên bóng khó kiểm soát. */
const SEGMENTS = POWER_STAGES.map((stage, i) => {
  const from = i === 0 ? 0 : POWER_STAGES[i - 1].upTo;
  return { ...stage, from, isRisky: from >= POWER_CONFIG.overpower.from };
});
const COLUMNS = SEGMENTS.map(({ from, upTo }) => `${upTo - from}fr`).join(" ");

const toPercent = (value: number) => Math.round(value * 100);
/** Phần đã đầy của một đoạn, 0–1. */
const getPortion = (power: number, { from, upTo }: (typeof SEGMENTS)[number]) => Math.min(1, Math.max(0, (power - from) / (upTo - from)));

/** Xoáy: mũi tên chỉ chiều và con số. Chỗ luôn chừa sẵn, để lúc lăn con lăn không chữ nào bị đẩy đi. */
function SpinNote({ spin }: { spin: number }) {
  return (
    <span aria-hidden className="ml-auto flex w-9 shrink-0 items-center justify-end gap-0.5 tabular-nums">
      {toPercent(spin) !== 0 && (
        <>
          <svg viewBox="0 0 12 12" className={`size-2 fill-current ${spin < 0 ? "rotate-180" : ""}`}>
            <path d="M6 1 11 7H8v4H4V7H1z" />
          </svg>
          {toPercent(Math.abs(spin))}
        </>
      )}
    </span>
  );
}

/**
 * Thanh lực khi đang giữ chuột: một dải nhỏ để không che sân. Màu và chiều cao của đoạn đang đầy cho biết mức lực,
 * vạch trắng là lực vừa đủ, sọc chéo là vùng dễ lệch; phần nói bằng chữ nằm cả trong `aria-valuetext`.
 * Lực đổi ở từng khung hình nên không thêm hiệu ứng chuyển, kẻo thanh chạy sau tay bấm.
 * Chỗ ngắm xa quá tầm của đòn thì vạch mốc đổi màu cam, nằm ở cuối thanh và có chữ "Quá tầm": hết lực bóng vẫn rơi sớm.
 */
export function PowerMeter({ charge: { label, power, needed, isOutOfRange }, spin }: { charge: NonNullable<PlayState["charge"]>; spin: number }) {
  const stage = getPowerStage(power);
  const mark = isOutOfRange ? 1 : needed;
  const notes = [
    `${toPercent(power)}%`,
    stage.label,
    SEGMENTS[POWER_STAGES.indexOf(stage)].isRisky && "dễ lệch",
    isOutOfRange ? "quá tầm, hết lực cũng không tới chỗ ngắm" : mark !== null && `vừa đủ là ${toPercent(mark)}%`,
    toPercent(spin) !== 0 && `xoáy ${spin > 0 ? "lên" : "xuống"} ${toPercent(Math.abs(spin))}%`,
  ];
  return (
    <div className="h-11 w-full max-w-60 rounded-md bg-slate-900/70 px-2 py-1.5">
      <p className="flex h-4 items-center gap-1.5 text-xs leading-4">
        <span className="min-w-0 truncate text-white/90">{label}</span>
        {isOutOfRange && <span aria-hidden className="shrink-0 font-semibold text-orange-200">Quá tầm</span>}
        <SpinNote spin={spin} />
        <span aria-hidden className="w-[4.5ch] shrink-0 text-right font-bold tabular-nums">{toPercent(power)}%</span>
      </p>

      <div
        role="meter"
        aria-label="Lực"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={toPercent(power)}
        aria-valuetext={notes.filter(Boolean).join(", ")}
        className="relative mt-1.5 h-2.5"
      >
        <div aria-hidden className="grid h-full items-end" style={{ gridTemplateColumns: COLUMNS }}>
          {SEGMENTS.map((segment) => (
            <div key={segment.id} className={`relative mr-0.5 overflow-hidden rounded-xs last:mr-0 ${STAGE_LOOKS[segment.id].height} ${segment.isRisky ? "bg-red-400/40" : "bg-white/20"}`}>
              <div className={`absolute inset-0 origin-left ${STAGE_LOOKS[stage.id].fill}`} style={{ transform: `scaleX(${getPortion(power, segment)})` }} />
              {/* Sọc chéo nằm trên cả phần đã đầy, để vùng dễ lệch không chỉ nhận ra nhờ màu đỏ. */}
              {segment.isRisky && <div className="absolute inset-0 bg-[repeating-linear-gradient(135deg,transparent_0_2px,var(--color-slate-900)_2px_4px)] opacity-50" />}
            </div>
          ))}
        </div>
        {mark !== null && (
          <div
            aria-hidden
            className={`absolute -inset-y-0.5 w-0.5 -translate-x-1/2 rounded-full ring-1 ring-slate-900 ${isOutOfRange ? "bg-orange-300" : "bg-white"}`}
            style={{ left: `${mark * 100}%` }}
          />
        )}
      </div>
    </div>
  );
}
