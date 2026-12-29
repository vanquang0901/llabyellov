import type { PlayState } from "../play-state";

const LOW_STAMINA = 0.3;

/** Thể lực. Còn đầy thì mờ đi, chỉ rõ lên khi người chơi cần để ý. Cao bằng ô độ chính xác đứng cạnh. */
export function StaminaBar({ stamina, isExhausted, isSprinting }: Pick<PlayState, "stamina" | "isExhausted" | "isSprinting">) {
  const percent = Math.round(stamina * 100);
  const isResting = percent === 100 && !isExhausted && !isSprinting;
  const status = isExhausted ? "Hết sức" : isSprinting ? "Đang nước rút" : null;
  const fill = isExhausted ? "bg-red-500" : stamina < LOW_STAMINA ? "bg-orange-400" : "bg-emerald-300";
  return (
    <div className={`h-11 w-48 min-w-0 rounded-md bg-slate-900/70 px-2 py-1.5 text-xs transition-opacity duration-300 motion-reduce:transition-none ${isResting ? "opacity-60" : ""}`}>
      <p className="flex items-baseline gap-2 whitespace-nowrap">
        <span className="font-semibold">Thể lực</span>
        {status && <span className={`min-w-0 truncate ${isExhausted ? "font-semibold text-red-200" : "text-white/80"}`}>{status}</span>}
        <span className="ml-auto font-semibold tabular-nums">{percent}%</span>
      </p>
      <div
        role="meter"
        aria-label="Thể lực"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={status ? `${percent}%, ${status.toLowerCase()}` : `${percent}%`}
        className={`mt-2 h-2 overflow-hidden rounded-xs ${isExhausted ? "bg-[repeating-linear-gradient(135deg,var(--color-red-300)_0_3px,transparent_3px_7px)]" : "bg-white/20"}`}
      >
        <div className={`h-full origin-left transition-transform duration-150 ease-linear motion-reduce:transition-none ${fill}`} style={{ transform: `scaleX(${stamina})` }} />
      </div>
    </div>
  );
}

/** Thời gian hồi sau cú vừa rồi, thanh ngắn dần cho tới khi đánh tiếp được. Hiện sau mỗi cú đánh nên chỉ là một dòng mảnh. */
export function RecoveryBar({ recovery }: { recovery: number }) {
  return (
    <div className="flex h-6 w-44 items-center gap-2 rounded-md bg-slate-900/70 px-2 text-xs">
      <span className="whitespace-nowrap">Chưa đánh được</span>
      <div aria-hidden className="h-1 flex-1 overflow-hidden rounded-xs bg-white/20">
        <div className="h-full origin-left bg-white transition-transform duration-100 ease-linear motion-reduce:transition-none" style={{ transform: `scaleX(${recovery})` }} />
      </div>
    </div>
  );
}
