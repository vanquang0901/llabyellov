import { BALL_CONFIG, type BallConfig } from "@/features/ball/ball-config";
import { EXPERIMENTS, type ExperimentId } from "./experiment-list";

type Tuning = { key: keyof BallConfig; label: string; min: number; max: number; step: number };

const TUNINGS: Tuning[] = [
  { key: "groundRestitution", label: "Độ nảy sàn", min: 0.3, max: 0.9, step: 0.01 },
  { key: "groundFriction", label: "Ma sát sàn", min: 0, max: 0.8, step: 0.01 },
  { key: "airDrag", label: "Lực cản không khí", min: 0, max: 0.8, step: 0.01 },
  { key: "magnusCoefficient", label: "Hệ số Magnus", min: 0, max: 0.015, step: 0.0005 },
  { key: "floatAcceleration", label: "Độ lắc bóng float", min: 0, max: 8, step: 0.1 },
  { key: "bodyRestitution", label: "Độ nảy khi chạm người", min: 0, max: 0.8, step: 0.01 },
  { key: "gravityScale", label: "Trọng lực", min: 0.2, max: 1.5, step: 0.05 },
];

const format = (value: number, step: number) =>
  value.toLocaleString("vi-VN", { maximumFractionDigits: step < 0.001 ? 4 : 2 });

export function BallLab({
  activeId,
  config,
  onRun,
  onTune,
}: {
  activeId: ExperimentId | null;
  config: BallConfig;
  onRun: (id: ExperimentId) => void;
  onTune: (config: BallConfig) => void;
}) {
  const isTuned = TUNINGS.some(({ key }) => config[key] !== BALL_CONFIG[key]);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 text-sm">
      <h2 className="py-2 font-semibold text-amber-300">Bài thử</h2>
      <ul>
        {EXPERIMENTS.map(({ id, label, note }) => (
          <li key={id}>
            <button
              type="button"
              aria-pressed={id === activeId}
              onClick={() => onRun(id)}
              className="w-full rounded-md px-2 py-1.5 text-left -outline-offset-2 hover:bg-white/10 focus-visible:outline-2 aria-pressed:bg-white aria-pressed:text-slate-900"
            >
              {label}
              <span className="block text-xs opacity-65">{note}</span>
            </button>
          </li>
        ))}
      </ul>

      <div className="mt-3 flex items-center justify-between border-t border-white/15 pt-3">
        <h2 className="font-semibold text-amber-300">Thông số vật lý</h2>
        <button
          type="button"
          disabled={!isTuned}
          onClick={() => onTune({ ...BALL_CONFIG })}
          className="rounded-md px-2 py-1 outline-offset-2 hover:bg-white/10 focus-visible:outline-2 disabled:opacity-40"
        >
          Về mặc định
        </button>
      </div>
      {TUNINGS.map(({ key, label, min, max, step }) => (
        <label key={key} className="mt-2 block">
          <span className="flex justify-between">
            {label}
            <output className="tabular-nums">{format(config[key], step)}</output>
          </span>
          <input
            type="range"
            min={min}
            max={max}
            step={step}
            value={config[key]}
            onChange={(event) => onTune({ ...config, [key]: Number(event.target.value) })}
            className="w-full accent-amber-300"
          />
        </label>
      ))}
      <p className="mt-3 text-xs text-white/60">
        Bóng tiêu chuẩn: đường kính 21 cm, nặng 270 g. Thay đổi áp dụng ngay cho bóng đang bay.
      </p>
    </div>
  );
}
