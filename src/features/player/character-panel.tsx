import { useId, useState } from "react";
import { characterStore, isJerseyNumber, NUMBER_RANGE, useCharacter } from "./character-store";
import {
  BODY_LABELS, BODY_TYPES, HAIR_COLORS, HAIR_STYLES, KIT_COLORS, SHOE_COLORS, SHORTS_COLORS, SKIN_TONES, type Kit, type Look,
} from "./look";

type Option<Id extends string> = { id: Id; label: string; color?: string };

/** Một nhóm lựa chọn: nút radio thật nên Tab vào nhóm rồi dùng mũi tên để đổi. Ô màu luôn đi kèm tên màu. */
function Choices<Id extends string>({ legend, options, selected, onSelect }: {
  legend: string;
  options: Option<Id>[];
  selected: Id;
  onSelect: (id: Id) => void;
}) {
  const name = useId();
  return (
    <fieldset className="mt-3 min-w-0">
      <legend className="pb-1.5 font-semibold text-amber-300">{legend}</legend>
      <div className="flex flex-wrap gap-1">
        {options.map(({ id, label, color }) => (
          <label
            key={id}
            className="flex cursor-pointer items-center gap-1.5 rounded-md bg-white/10 px-2 py-1.5 whitespace-nowrap outline-offset-2 hover:bg-white/20 has-checked:bg-white has-checked:text-slate-900 has-focus-visible:outline-2"
          >
            <input type="radio" name={name} value={id} checked={id === selected} onChange={() => onSelect(id)} className="sr-only" />
            {color && <span aria-hidden className="size-3.5 rounded-full border border-slate-900/60 ring-1 ring-white/50" style={{ backgroundColor: color }} />}
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const toOptions = (swatches: readonly { color: string; label: string }[]) => swatches.map(({ color, label }) => ({ id: color, label, color }));
const BODY_OPTIONS = BODY_TYPES.map((id) => ({ id, label: BODY_LABELS[id] }));
const COLOR_OPTIONS = {
  hair: toOptions(HAIR_COLORS), skin: toOptions(SKIN_TONES), shoes: toOptions(SHOE_COLORS), jersey: toOptions(KIT_COLORS), shorts: toOptions(SHORTS_COLORS),
};

/** Ô số áo giữ nguyên chữ đang gõ dở; chỉ số hợp lệ mới được lưu, rời ô thì hiện lại số đang dùng. */
function NumberField({ value, onChange }: { value: number; onChange: (next: number) => void }) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const isValid = draft === null || isJerseyNumber(Number(draft));
  return (
    <div className="mt-3">
      <label htmlFor={id} className="block pb-1.5 font-semibold text-amber-300">Số áo</label>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={NUMBER_RANGE.min}
        max={NUMBER_RANGE.max}
        step={1}
        value={draft ?? value}
        aria-invalid={!isValid}
        aria-describedby={`${id}-note`}
        onChange={({ target }) => {
          setDraft(target.value);
          if (isJerseyNumber(Number(target.value))) onChange(Number(target.value));
        }}
        onBlur={() => setDraft(null)}
        className="w-20 rounded-md bg-white/10 px-2 py-1.5 tabular-nums outline-offset-2 focus-visible:outline-2 aria-invalid:outline-2 aria-invalid:outline-red-300"
      />
      <p id={`${id}-note`} className="mt-1 text-xs text-white/65">
        Từ {NUMBER_RANGE.min} đến {NUMBER_RANGE.max}. Đồng đội máy trùng số sẽ nhường và mang số khác.
      </p>
    </div>
  );
}

/**
 * Chọn và chỉnh nhân vật của người chơi: nam hoặc nữ, kiểu tóc, các màu và số áo. Mỗi thay đổi được
 * lưu ngay và hiện ngay trên nhân vật 3D. Nơi đặt bảng tự lo lề và thanh cuộn.
 */
export function CharacterPanel() {
  const { look, kit, number } = useCharacter();
  const setLook = (change: Partial<Look>) => characterStore.update({ look: { ...look, ...change } });
  const setKit = (change: Partial<Kit>) => characterStore.update({ kit: { ...kit, ...change } });
  return (
    <div className="text-sm">
      <Choices legend="Nhân vật" options={BODY_OPTIONS} selected={look.body} onSelect={(body) => setLook({ body })} />
      <Choices legend="Kiểu tóc" options={HAIR_STYLES[look.body]} selected={look.hair} onSelect={(hair) => setLook({ hair })} />
      <Choices legend="Màu tóc" options={COLOR_OPTIONS.hair} selected={look.hairColor} onSelect={(hairColor) => setLook({ hairColor })} />
      <Choices legend="Màu da" options={COLOR_OPTIONS.skin} selected={look.skin} onSelect={(skin) => setLook({ skin })} />
      <Choices legend="Màu áo" options={COLOR_OPTIONS.jersey} selected={kit.jersey} onSelect={(jersey) => setKit({ jersey })} />
      <Choices legend="Màu quần" options={COLOR_OPTIONS.shorts} selected={kit.shorts} onSelect={(shorts) => setKit({ shorts })} />
      <Choices legend="Màu nhấn trên giày" options={COLOR_OPTIONS.shoes} selected={look.shoes} onSelect={(shoes) => setLook({ shoes })} />
      <NumberField value={number} onChange={(next) => characterStore.update({ number: next })} />
    </div>
  );
}
