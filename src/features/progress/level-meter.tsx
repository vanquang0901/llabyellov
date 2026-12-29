import { getProgress, MAX_LEVEL } from "./levels";

const format = (value: number) => value.toLocaleString("vi-VN");

/** Cấp hiện tại và thanh tiến độ tới cấp kế tiếp. Màu chữ theo nơi đặt, nên dùng được cả trên nền sáng lẫn nền tối. */
export function LevelMeter({ xp, name }: { xp: number; name?: string }) {
  const { level, current, needed, ratio, isMax } = getProgress(xp);
  return (
    <div className="flex flex-col gap-1.5">
      <p className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate">
          <span className="font-semibold">Cấp {level}</span>
          {name && <span className="opacity-75"> · {name}</span>}
        </span>
        <span className="shrink-0 text-sm tabular-nums opacity-75">
          {isMax ? `Cấp tối đa · ${format(xp)} điểm` : `${format(current)}/${format(needed)} điểm`}
        </span>
      </p>
      <div
        role="progressbar"
        aria-label={isMax ? `Đã đạt cấp tối đa ${MAX_LEVEL}` : `Tiến độ lên cấp ${level + 1}`}
        aria-valuemin={0}
        aria-valuemax={isMax ? 1 : needed}
        aria-valuenow={isMax ? 1 : current}
        aria-valuetext={isMax ? "Cấp tối đa" : `${format(current)} trên ${format(needed)} điểm kinh nghiệm`}
        className="h-2 overflow-hidden rounded-full bg-current/15"
      >
        <div className="h-full rounded-full bg-amber-400" style={{ width: `${Math.round(ratio * 1000) / 10}%` }} />
      </div>
    </div>
  );
}
