import type { NetHeight } from "@/features/arena/dimensions";
import { ButtonGroup } from "@/features/arena/scene-ui";
import type { Attributes } from "@/features/gameplay/attributes";
import type { VfxQuality } from "@/features/vfx/vfx-config";
import type { Toggle } from "./create-playground";
import type { PracticeRole } from "./player-panel";

const NET_OPTIONS: { id: NetHeight; label: string }[] = [
  { id: "men", label: "Nam 2,43 m" },
  { id: "women", label: "Nữ 2,24 m" },
];
const QUALITY_OPTIONS: { id: VfxQuality; label: string }[] = [
  { id: "off", label: "Tắt" },
  { id: "low", label: "Thấp" },
  { id: "medium", label: "Vừa" },
  { id: "high", label: "Cao" },
  { id: "ultra", label: "Rất cao" },
];
const TOGGLES: { id: Toggle; label: string; note: string }[] = [
  { id: "shake", label: "Rung camera", note: "Rung nhẹ khi đập, chắn hoặc tiếp đất mạnh" },
  { id: "motionTrails", label: "Vệt chuyển động", note: "Vệt ngắn theo bóng bay nhanh, tay đánh và chân chạy" },
  { id: "withBall", label: "Có bóng", note: "Giao bóng khi diễn mẫu động tác" },
  { id: "repeat", label: "Lặp lại", note: "Diễn lại động tác khi kết thúc" },
  { id: "trail", label: "Vệt chấm", note: "Đánh dấu đường bay để so các cú đánh" },
  { id: "hitboxes", label: "Khung va chạm", note: "Vùng cơ thể mà bóng có thể chạm" },
];

export type Settings = {
  netHeight: NetHeight;
  quality: VfxQuality;
  toggles: Record<Toggle, boolean>;
  role: PracticeRole;
  attributes: Attributes;
};

export function SettingsPanel({ settings, onChange }: { settings: Settings; onChange: (next: Partial<Settings>) => void }) {
  const { netHeight, quality, toggles } = settings;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 text-sm">
      <h2 className="py-2 font-semibold text-amber-300">Hiệu ứng</h2>
      {/* Năm mức là một thang đo nên phải nằm trọn trên một hàng, dù bảng chỉ rộng 320 px. */}
      <div className="[&_button]:flex-1 [&_button]:px-1">
        <ButtonGroup label="Chất lượng hiệu ứng" options={QUALITY_OPTIONS} selected={quality} onSelect={(id) => onChange({ quality: id })} />
      </div>
      <p className="mt-1.5 px-1 text-xs text-white/65">Mức thấp và vừa giảm số hạt và vệt để máy chạy mượt hơn; độ phân giải và bóng đổ chỉnh ở mục Đồ hoạ của tab Phím. Mức rất cao thêm lớp bụi mỏng sau cú tiếp đất, lao người và bóng chạm sàn mạnh, cùng vệt bóng dày sợi hơn.</p>

      <h2 className="mt-3 border-t border-white/15 pt-3 pb-2 font-semibold text-amber-300">Lưới</h2>
      <ButtonGroup label="Chiều cao lưới" options={NET_OPTIONS} selected={netHeight} onSelect={(id) => onChange({ netHeight: id })} />

      <h2 className="mt-3 border-t border-white/15 pt-3 pb-1 font-semibold text-amber-300">Tuỳ chọn</h2>
      {TOGGLES.map(({ id, label, note }) => (
        <label key={id} className="flex gap-3 rounded-md px-1 py-1.5 hover:bg-white/10">
          <input
            type="checkbox"
            checked={toggles[id]}
            onChange={(event) => onChange({ toggles: { ...toggles, [id]: event.target.checked } })}
            className="mt-1 self-start"
          />
          <span>
            {label}
            <span className="block text-xs text-white/65">{note}</span>
          </span>
        </label>
      ))}
    </div>
  );
}
