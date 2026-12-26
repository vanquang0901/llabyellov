import type { ReactNode, Ref } from "react";
import { ButtonGroup } from "@/features/arena/scene-ui";
import { AttributesPanel } from "@/features/gameplay/hud/attributes-panel";
import { KeyGuide } from "@/features/gameplay/hud/key-guide";
import { ControlsPanel } from "@/features/gameplay/input/controls-panel";
import { CharacterPanel } from "@/features/player/character-panel";
import type { Member } from "./lineup";
import { LineupPreview } from "./lineup-preview";
import {
  FORMAT_OPTIONS, getRoleOptions, LEVEL_OPTIONS, MODE_OPTIONS, NET_OPTIONS, SIZE_OPTIONS, TEAM_NAMES, type MatchSettings,
} from "./match-settings";

export type SetupSection = "match" | "player" | "controls";
const SECTIONS: { id: SetupSection; label: string }[] = [
  { id: "match", label: "Trận đấu" },
  { id: "player", label: "Người chơi" },
  { id: "controls", label: "Điều khiển" },
];

type Props = {
  /** Tới khung của bảng, để nơi dùng đo được bảng che mất bao nhiêu vùng 3D phía sau. */
  ref?: Ref<HTMLElement>;
  /** Phần đang mở. Chỉ xem máy đấu thì không có người chơi để chỉnh nên luôn là phần trận đấu. */
  section: SetupSection;
  onSection: (section: SetupSection) => void;
  settings: MatchSettings;
  lineups: readonly [Member[], Member[]];
  onChange: (change: Partial<MatchSettings>) => void;
  onShuffle: () => void;
  onStart: () => void;
  /** Phần tạo phòng và vào phòng của chế độ đấu với bạn. */
  lobby: ReactNode;
  /** Dải tài khoản: cấp độ của người chơi, hoặc lời nhắc đăng nhập. Không hiện khi chỉ xem máy đấu. */
  account: ReactNode;
  /** Đã mở phòng thì thể thức và đội hình không đổi được nữa. */
  isLocked: boolean;
};

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h2 className="font-semibold text-amber-300">{label}</h2>
      {children}
    </div>
  );
}

export function MatchSetup({ ref, section, onSection, settings, lineups, onChange, onShuffle, onStart, lobby, account, isLocked }: Props) {
  const { mode, size, format, level, homeLevel, role, attributes, netHeight } = settings;
  const [home, away] = TEAM_NAMES[mode];
  const roles = getRoleOptions(size);
  return (
    <section
      ref={ref}
      aria-label="Thiết lập trận đấu"
      className="pointer-events-auto flex max-h-full w-full max-w-md flex-col rounded-lg bg-slate-900 text-sm"
    >
      <div className="flex flex-col gap-2 p-4 pb-0">
        <div inert={isLocked} className={isLocked ? "opacity-50" : ""}>
          <ButtonGroup label="Chế độ" options={MODE_OPTIONS} selected={mode} onSelect={(id) => onChange({ mode: id })} />
        </div>
        {mode !== "watch" && <ButtonGroup label="Phần thiết lập" options={SECTIONS} selected={section} onSelect={onSection} />}
      </div>

      {section === "controls" && (
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <h2 className="pb-2 font-semibold text-amber-300">Cách điều khiển</h2>
          <KeyGuide canSwitch canPause={mode !== "online"} />
          <div className="mt-4 border-t border-white/15 pt-2"><ControlsPanel /></div>
        </div>
      )}

      {section === "player" && (
        <div inert={isLocked} className={`flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 ${isLocked ? "opacity-50" : ""}`}>
          {/* Nhân vật hiện ngay trên đội hình đang đấu thử phía sau bảng này, camera tới gần người đó. */}
          <div className="-mt-3"><CharacterPanel /></div>
          <Field label="Vị trí của bạn">
            <ButtonGroup label="Vị trí của bạn" options={roles} selected={role} onSelect={(id) => onChange({ role: id })} />
          </Field>
          <AttributesPanel value={attributes} onChange={(next) => onChange({ attributes: next })} />
        </div>
      )}

      {section === "match" && (
        <div inert={isLocked} className={`flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 ${isLocked ? "opacity-50" : ""}`}>
          {mode === "online" && <p className="text-white/75">Hai người, mỗi người một đội cùng đồng đội máy. Trận đấu theo số người, thể thức, lưới và trình độ máy của người tạo phòng.</p>}
          {mode !== "watch" && <p className="hidden text-white/75 pointer-coarse:block">Cần chuột và bàn phím để điều khiển. Trên màn hình cảm ứng bạn vẫn xem máy đấu được.</p>}
          <Field label="Số người mỗi đội">
            <ButtonGroup
              label="Số người mỗi đội"
              options={SIZE_OPTIONS}
              selected={size}
              onSelect={(id) => onChange({ size: id, role: getRoleOptions(id).some((option) => option.id === role) ? role : "auto" })}
            />
          </Field>
          <Field label="Thể thức">
            <ButtonGroup label="Thể thức" options={FORMAT_OPTIONS} selected={format} onSelect={(id) => onChange({ format: id })} />
          </Field>
          <Field label="Lưới">
            <ButtonGroup label="Chiều cao lưới" options={NET_OPTIONS} selected={netHeight} onSelect={(id) => onChange({ netHeight: id })} />
          </Field>
          {mode === "watch" ? (
            <>
              <Field label={`Trình độ ${home.toLowerCase()}`}>
                <ButtonGroup label={`Trình độ ${home}`} options={LEVEL_OPTIONS} selected={homeLevel} onSelect={(id) => onChange({ homeLevel: id })} />
              </Field>
              <Field label={`Trình độ ${away.toLowerCase()}`}>
                <ButtonGroup label={`Trình độ ${away}`} options={LEVEL_OPTIONS} selected={level} onSelect={(id) => onChange({ level: id })} />
              </Field>
            </>
          ) : (
            <Field label={mode === "solo" ? "Độ khó" : "Trình độ đồng đội máy"}>
              <ButtonGroup label="Độ khó" options={LEVEL_OPTIONS} selected={level} onSelect={(id) => onChange({ level: id })} />
            </Field>
          )}
          <Field label="Đội hình do máy xếp">
            <div className="flex gap-3">
              <LineupPreview name={home} lineup={lineups[0]} />
              {mode !== "online" && <LineupPreview name={away} lineup={lineups[1]} />}
            </div>
            <button
              type="button"
              onClick={onShuffle}
              className="self-start rounded-md bg-white/10 px-3 py-1.5 outline-offset-2 hover:bg-white/20 focus-visible:outline-2"
            >
              Xếp lại đội
            </button>
          </Field>
        </div>
      )}
      <div className="flex flex-col gap-3 border-t border-white/15 p-4">
        {mode !== "watch" && account}
        {mode === "online" ? lobby : (
          <button
            type="button"
            onClick={onStart}
            className="w-full rounded-md bg-amber-300 px-4 py-2.5 text-base font-semibold text-slate-900 outline-offset-2 hover:bg-amber-200 focus-visible:outline-2"
          >
            {mode === "watch" ? "Xem trận" : "Vào trận"}
          </button>
        )}
      </div>
    </section>
  );
}
