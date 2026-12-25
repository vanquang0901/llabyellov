import type { Button } from "../input/bindings";
import type { PlayState } from "../play-state";
import { getMouseSide, MouseIcon, SIDE_LABELS } from "./mouse-icon";

const BUTTONS: readonly Button[] = ["primary", "secondary"];

/** Màn hình hẹp không đủ chỗ cho cả bảng đòn, nên chỉ nói hai nút chuột lúc này là đòn gì. */
export function ActionHints({ heldKey, options, isMouseSwapped }: Pick<PlayState, "heldKey" | "options"> & { isMouseSwapped: boolean }) {
  return (
    <dl className="flex flex-wrap justify-center gap-x-4 gap-y-1 rounded-lg bg-slate-900/85 px-3 py-1.5 text-sm">
      {BUTTONS.map((button) => {
        const own = options.filter((option) => option.button === button);
        const option = own.find(({ key }) => key === heldKey) ?? own.find(({ key }) => key === null);
        if (!option) return null;
        const side = getMouseSide(button, isMouseSwapped);
        return (
          <div key={button} className="flex items-center gap-1.5">
            <dt>
              <MouseIcon side={side} />
              <span className="sr-only">{SIDE_LABELS[side]}</span>
            </dt>
            <dd className={option.blockedBy ? "text-white/65" : "font-semibold"}>
              {option.label}
              {option.blockedBy && <span className="text-orange-200"> · {option.blockedBy}</span>}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
