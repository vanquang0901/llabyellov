import { ButtonGroup } from "@/features/arena/scene-ui";
import { AttributesPanel } from "@/features/gameplay/hud/attributes-panel";
import { CharacterPanel } from "@/features/player/character-panel";
import type { Role } from "@/features/player/clip-types";
import type { Settings } from "./settings-panel";

export type PracticeRole = Role | "free";
const ROLE_OPTIONS: { id: PracticeRole; label: string }[] = [
  { id: "free", label: "Tự do" },
  { id: "setter", label: "Chuyền hai" },
  { id: "outside", label: "Chủ công" },
  { id: "middle", label: "Phụ công" },
  { id: "opposite", label: "Đối chuyền" },
  { id: "libero", label: "Libero" },
];

/** Ngoại hình, vai và chỉ số của nhân vật trên sân thử. */
export function PlayerPanel({ settings, onChange }: { settings: Settings; onChange: (change: Partial<Settings>) => void }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 text-sm">
      <CharacterPanel />
      <h2 className="mt-3 border-t border-white/15 pt-3 pb-2 font-semibold text-amber-300">Vai trên sân</h2>
      <ButtonGroup label="Vai trên sân" options={ROLE_OPTIONS} selected={settings.role} onSelect={(role) => onChange({ role })} />
      <p className="mt-1.5 mb-2 px-1 text-xs text-white/65">Libero không được chắn và không được tấn công trên lưới. Vai khác không bị giới hạn khi tập một mình.</p>
      <AttributesPanel value={settings.attributes} onChange={(attributes) => onChange({ attributes })} />
    </div>
  );
}
