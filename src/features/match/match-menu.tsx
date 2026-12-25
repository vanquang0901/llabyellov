import { useState } from "react";
import { ButtonGroup } from "@/features/arena/scene-ui";
import { KeyGuide } from "@/features/gameplay/hud/key-guide";
import { ControlsPanel } from "@/features/gameplay/input/controls-panel";

type Tab = "guide" | "settings";
const TABS: { id: Tab; label: string }[] = [
  { id: "guide", label: "Cách điều khiển" },
  { id: "settings", label: "Cài đặt" },
];

type Props = {
  title: string;
  closeLabel: string;
  /** Trận qua mạng không tạm dừng được, nên phần hướng dẫn không nhắc phím tạm dừng. */
  canPause?: boolean;
  onClose: () => void;
};

/** Hướng dẫn và cài đặt điều khiển giữa trận. Đấu qua mạng thì mở ra trong lúc bóng vẫn chạy. */
export function MatchMenu({ title, closeLabel, canPause = true, onClose }: Props) {
  const [tab, setTab] = useState<Tab>("guide");
  return (
    <aside aria-label={title} className="pointer-events-auto absolute inset-y-3 right-3 z-10 flex w-86 max-w-[calc(100%-1.5rem)] flex-col rounded-lg bg-slate-900 md:top-18">
      <div className="flex items-center justify-between gap-3 p-3">
        <h2 className="text-lg font-bold">{title}</h2>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md bg-amber-300 px-4 py-1.5 font-semibold text-slate-900 outline-offset-2 hover:bg-amber-200 focus-visible:outline-2"
        >
          {closeLabel}
        </button>
      </div>
      <div className="px-3 pb-2 [&_button]:flex-1">
        <ButtonGroup label="Nội dung" options={TABS} selected={tab} onSelect={setTab} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">{tab === "guide" ? <KeyGuide canSwitch canPause={canPause} /> : <ControlsPanel />}</div>
    </aside>
  );
}
