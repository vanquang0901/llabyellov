import type { Bindings } from "../input/bindings";
import type { PlayState } from "../play-state";
import { AccuracyNote } from "./accuracy-note";
import { ActionHints } from "./action-hints";
import { ActionTable } from "./action-table";
import { Captions, type Feedback } from "./captions";
import { getMouseSide, MouseIcon, SIDE_LABELS } from "./mouse-icon";
import { PowerMeter } from "./power-meter";
import { RecoveryBar, StaminaBar } from "./status-bars";

type Props = {
  state: PlayState;
  bindings: Bindings;
  isMouseSwapped: boolean;
  feedback: Feedback | null;
  getKeyLabel: (code: string) => string;
};

/**
 * Thông tin của người đang được điều khiển, gom thành một dải thấp sát mép dưới vùng sân: bóng bổng
 * luôn bay qua nửa trên màn hình. Phần nào chỉ hiện lúc cần cũng có chỗ chừa sẵn hoặc nằm đè lên,
 * và các ô đứng cạnh nhau cao bằng nhau, nên không phần nào đẩy phần khác nhảy chỗ.
 */
export function PlayHud({ state, bindings, isMouseSwapped, feedback, getKeyLabel }: Props) {
  const { situation, heldKey, options, charge, spin, isServing, timing, stamina, isExhausted, isSprinting, recovery, accuracy } = state;
  const side = getMouseSide("primary", isMouseSwapped);
  return (
    <section aria-label="Người chơi" className="@container pointer-events-none w-full text-white">
      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-x-3 gap-y-1.5 @3xl:grid-cols-[1fr_15rem_1fr] @3xl:items-end">
        <div className="relative">
          <div className="absolute bottom-0 left-0 w-full">
            <Captions timing={timing} feedback={feedback} />
          </div>
        </div>

        {/* Ô giữa chỉ chứa một thứ mỗi lúc và cao đúng bằng thanh lực, thứ lớn nhất có thể hiện ở đây. */}
        <div className="order-last flex h-11 items-end justify-center @3xl:order-none">
          {charge ? (
            <PowerMeter charge={charge} spin={spin} />
          ) : isServing ? (
            <p className="flex items-center gap-1.5 rounded-md bg-amber-300 px-2 py-1 text-xs font-semibold whitespace-nowrap text-slate-900">
              <MouseIcon side={side} />
              Bấm {SIDE_LABELS[side].toLowerCase()} khi bóng rơi tới tay
            </p>
          ) : situation === "tossed" ? (
            <p className="flex items-center gap-1.5 rounded-md bg-amber-300 px-2 py-1 text-xs font-semibold whitespace-nowrap text-slate-900">
              <MouseIcon side={side} />
              Chạy đà, nhảy lên rồi bấm {SIDE_LABELS[side].toLowerCase()} khi bóng tới tay
            </p>
          ) : (
            recovery !== null && <RecoveryBar recovery={recovery} />
          )}
        </div>

        {/* Màn hình hẹp: ô độ chính xác đứng cạnh thanh thể lực. Đủ rộng thì nó nổi phía trên thanh thể lực, không chiếm chỗ. */}
        <div className="relative flex items-end justify-end gap-2">
          {accuracy && (
            <div className="min-w-0 @3xl:absolute @3xl:right-0 @3xl:bottom-full @3xl:mb-1.5">
              <AccuracyNote {...accuracy} />
            </div>
          )}
          <StaminaBar stamina={stamina} isExhausted={isExhausted} isSprinting={isSprinting} />
        </div>
      </div>

      <div className="mt-2 flex justify-center pointer-coarse:hidden lg:@3xl:hidden">
        <ActionHints heldKey={heldKey} options={options} isMouseSwapped={isMouseSwapped} />
      </div>
      <div className="mx-auto mt-2 hidden max-w-4xl @6xl:max-w-5xl lg:@3xl:block">
        <ActionTable situation={situation} heldKey={heldKey} options={options} bindings={bindings} isMouseSwapped={isMouseSwapped} getKeyLabel={getKeyLabel} />
      </div>
    </section>
  );
}
