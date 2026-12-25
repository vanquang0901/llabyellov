import { ATTRIBUTE_BUDGET, ATTRIBUTE_IDS, ATTRIBUTES, getBudget, getPointRange, setAttribute, type Attributes } from "../attributes";
import { getStyle, PLAYER_STYLES, STYLE_IDS } from "../player-styles";

/**
 * Chọn kiểu vận động viên có sẵn hoặc tự chỉnh từng chỉ số trong giới hạn chung (`ATTRIBUTE_BUDGET`): thanh trượt
 * dừng lại ở mức cao nhất, thấp nhất còn được phép. Nơi đặt bảng tự lo lề và thanh cuộn.
 */
export function AttributesPanel({ value, onChange }: { value: Attributes; onChange: (next: Attributes) => void }) {
  const active = getStyle(value);
  const { used, left } = getBudget(value);
  const { total, spread } = ATTRIBUTE_BUDGET;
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
      <p aria-live="polite" className="mt-1 flex justify-between tabular-nums">
        <span>Đã dùng {used}/{total} điểm</span>
        <span className={left > 0 ? "font-semibold text-amber-300" : "text-white/65"}>{left > 0 ? `Còn ${left} điểm` : "Đã hết điểm"}</span>
      </p>
      <p className="mt-0.5 text-xs text-white/65">
        Tổng tám chỉ số tối đa {total} điểm, và không chỉ số nào được cao hơn chỉ số thấp nhất quá {spread} điểm. Hết điểm thì hạ một chỉ số khác trước; thanh nào đã cách chỉ số thấp nhất {spread} điểm thì phải nâng chỉ số thấp nhất lên trước.
      </p>
      {ATTRIBUTE_IDS.map((id) => {
        const percent = Math.round(value[id] * 100);
        const { min, max } = getPointRange(value, id);
        return (
          <div key={id} className="mt-2.5">
            <div className="flex justify-between">
              <label htmlFor={`attribute-${id}`}>{ATTRIBUTES[id].label}</label>
              <span className="tabular-nums">
                <span className="mr-2 text-xs text-white/65">được {min}–{max}</span>
                <output htmlFor={`attribute-${id}`} className="font-semibold">{percent}</output>
              </span>
            </div>
            <input
              id={`attribute-${id}`}
              type="range"
              min={0}
              max={100}
              value={percent}
              aria-describedby={`attribute-${id}-note`}
              aria-valuetext={`${percent} điểm, được đặt từ ${min} đến ${max}`}
              onChange={(event) => onChange(setAttribute(value, id, Number(event.target.value)))}
              className="block w-full accent-amber-300"
            />
            {/* Dải mờ dưới thanh trượt là khoảng còn kéo được. */}
            <div aria-hidden className="relative mx-2 h-1 rounded-full bg-white/10">
              <div className="absolute h-full rounded-full bg-amber-300/60" style={{ left: `${min}%`, width: `${max - min}%` }} />
            </div>
            <p id={`attribute-${id}-note`} className="mt-1 text-xs text-white/65">{ATTRIBUTES[id].note}</p>
          </div>
        );
      })}
    </div>
  );
}
