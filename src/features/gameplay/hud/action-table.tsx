import { memo } from "react";
import { SKILL_ACTIONS, type Bindings, type Button } from "../input/bindings";
import type { ActionOption, PlayState } from "../play-state";
import { SITUATION_LABELS, SKILL_KEYS, type SkillKey } from "../skills";
import { getMouseSide, MouseIcon, SIDE_LABELS } from "./mouse-icon";

type Props = Pick<PlayState, "situation" | "heldKey" | "options"> & {
  bindings: Bindings;
  isMouseSwapped: boolean;
  /** Đổi `KeyboardEvent.code` thành tên phím dễ đọc. Phải giữ nguyên một hàm giữa các lần vẽ. */
  getKeyLabel: (code: string) => string;
};

const BUTTONS: readonly Button[] = ["primary", "secondary"];

const isSameOption = (a: ActionOption, b: ActionOption) => a.button === b.button && a.key === b.key && a.label === b.label && a.blockedBy === b.blockedBy;
/** Trạng thái được chụp lại liên tục nên mảng đòn luôn là mảng mới, phải so từng ô. */
const hasSameContent = ({ options: before, ...a }: Props, { options: after, ...b }: Props) =>
  (Object.keys(a) as (keyof typeof a)[]).every((name) => a[name] === b[name])
  && before.length === after.length && before.every((option, i) => isSameOption(option, after[i]));

/**
 * Bảng tra nhanh: với phím đang giữ thì mỗi nút chuột ra đòn gì, đòn nào chưa dùng được và vì sao.
 * Mỗi ô ghi đúng đòn sẽ ra khi bấm, như `ActionHints` trên màn hình hẹp; "–" là bấm không ra đòn nào.
 */
export const ActionTable = memo(function ActionTable({ situation, heldKey, options, bindings, isMouseSwapped, getKeyLabel }: Props) {
  const keys = [null, ...SKILL_KEYS.filter((key) => options.some((option) => option.key === key))];
  const active = keys.includes(heldKey) ? heldKey : null;
  // Mọi đòn cùng bị chặn bởi một lý do thì chỉ hiện lý do ở cột đang giữ, tránh cả bảng nhấp nháy chữ.
  const hasOneReason = options.every(({ blockedBy }) => blockedBy === options[0].blockedBy);

  const renderKey = (key: SkillKey | null) => {
    if (!key) return <span className={key === active ? "font-semibold text-amber-300" : "text-white/65"}>Không phím</span>;
    const code = bindings[SKILL_ACTIONS[key]].at(0);
    return (
      <kbd className={`rounded border px-1.5 py-0.5 font-sans font-semibold whitespace-nowrap ${key === active ? "border-amber-300 bg-amber-300 text-slate-900" : "border-white/40"}`}>
        {code ? getKeyLabel(code) : "Chưa gán"}
      </kbd>
    );
  };
  const renderAction = (button: Button, key: SkillKey | null) => {
    const own = options.filter((candidate) => candidate.button === button);
    const exact = own.find((candidate) => candidate.key === key);
    // Phím không có đòn riêng cho nút này thì bấm vẫn ra đòn không phím (xem `findSkill`), nên ghi đúng đòn đó, chữ mờ.
    const option = exact ?? own.find((candidate) => candidate.key === null);
    if (!option) return <span className="text-white/50">{button === "secondary" && !key ? "Xoay góc nhìn" : "–"}</span>;
    const { label, blockedBy } = option;
    const tone = key === active ? "font-semibold text-amber-300" : exact ? "" : "text-white/60";
    // Ô mượn đòn không phím chỉ nhắc lại lý do ở cột đang giữ: cột không phím đã ghi rồi.
    const reason = exact || key === active ? blockedBy : null;
    return (
      <>
        <span className={`line-clamp-2 text-balance ${tone} ${blockedBy ? "opacity-50" : ""}`}>{label}</span>
        {reason && <span className={hasOneReason && key !== active ? "sr-only" : "block truncate text-[0.6875rem] text-orange-200 @6xl:text-xs"}>{reason}</span>}
      </>
    );
  };

  return (
    <table className="w-full table-fixed rounded-lg bg-slate-900/85 text-center text-xs leading-3.5 @6xl:text-[0.8125rem] @6xl:leading-4">
      <caption className="sr-only">Các đòn khi {SITUATION_LABELS[situation].toLowerCase()}</caption>
      <thead>
        <tr className="h-8">
          <th scope="col" className="w-27 px-3 text-left font-semibold text-amber-300">{SITUATION_LABELS[situation]}</th>
          {keys.map((key) => (
            <th key={key ?? "none"} scope="col" className={`px-1 font-normal ${key === active ? "bg-amber-300/15" : ""}`}>{renderKey(key)}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {BUTTONS.map((button) => {
          const side = getMouseSide(button, isMouseSwapped);
          return (
            // Đủ chỗ cho hai dòng tên đòn và một dòng lý do, để bảng không đổi chiều cao.
            <tr key={button} className="h-11 border-t @6xl:h-12 border-white/15 align-top">
              <th scope="row" className="px-3 pt-1 text-left font-normal whitespace-nowrap text-white/85">
                <span className="flex items-center gap-1.5"><MouseIcon side={side} />{SIDE_LABELS[side]}</span>
              </th>
              {keys.map((key) => (
                <td key={key ?? "none"} className={`px-1 pt-1 ${key === active ? "bg-amber-300/15" : ""}`}>{renderAction(button, key)}</td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}, hasSameContent);
