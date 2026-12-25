import { ATTRIBUTE_IDS, ATTRIBUTES, type Attributes } from "../attributes";
import { getStyle, PLAYER_STYLES, STYLE_IDS } from "../player-styles";

/** Chọn kiểu vận động viên có sẵn hoặc tự chỉnh từng chỉ số. Nơi đặt bảng tự lo lề và thanh cuộn. */
export function AttributesPanel({ value, onChange }: { value: Attributes; onChange: (next: Attributes) => void }) {
  const active = getStyle(value);
  return (
    <div className="text-sm">
      <h2 className="py-2 font-semibold text-amber-300">Kiểu vận động viên</h2>
      <div role="group" aria-label="Kiểu vận động viên" className="flex flex-wrap gap-1">
        {STYLE_IDS.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={id === active}
            onClick={() => onChange({ ...PLAYER_STYLES[id].attributes })}
            className="rounded-md bg-white/10 px-2.5 py-1.5 whitespace-nowrap outline-offset-2 hover:bg-white/20 focus-visible:outline-2 aria-pressed:bg-white aria-pressed:text-slate-900"
          >
            {PLAYER_STYLES[id].label}
          </button>
        ))}
      </div>
      {/* Chừa sẵn hai dòng để đổi kiểu thì các thanh trượt không nhảy chỗ. */}
      <p className="mt-1.5 min-h-8 px-1 text-xs text-white/65">{active ? PLAYER_STYLES[active].note : "Bạn đang tự chỉnh chỉ số"}</p>

      <h2 className="mt-3 border-t border-white/15 pt-3 font-semibold text-amber-300">Chỉ số</h2>
      {ATTRIBUTE_IDS.map((id) => {
        const percent = Math.round(value[id] * 100);
        return (
          <div key={id} className="mt-2.5">
            <div className="flex justify-between">
              <label htmlFor={`attribute-${id}`}>{ATTRIBUTES[id].label}</label>
              <output htmlFor={`attribute-${id}`} className="font-semibold tabular-nums">{percent}</output>
            </div>
            <input
              id={`attribute-${id}`}
              type="range"
              min={0}
              max={100}
              value={percent}
              aria-describedby={`attribute-${id}-note`}
              onChange={(event) => onChange({ ...value, [id]: Number(event.target.value) / 100 })}
              className="block w-full accent-amber-300"
            />
            <p id={`attribute-${id}-note`} className="text-xs text-white/65">{ATTRIBUTES[id].note}</p>
          </div>
        );
      })}
    </div>
  );
}
