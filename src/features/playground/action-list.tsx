import { useState } from "react";
import type { ClipGroup, Role } from "@/features/player/clip-types";
import { CLIPS, GROUP_LABELS, ROLE_LABELS } from "@/features/player/clips";

const GROUPS = Object.keys(GROUP_LABELS) as ClipGroup[];
const ROLES = Object.keys(ROLE_LABELS) as Role[];

/** 87 động tác theo tài liệu, lọc được theo vai trò và danh sách làm trước. */
export function ActionList({ activeId, onSelect }: { activeId: string | null; onSelect: (id: string) => void }) {
  const [role, setRole] = useState<Role | "all">("all");
  const [isMvpOnly, setIsMvpOnly] = useState(false);
  // Động tác chung ai cũng dùng nên không bị ẩn khi lọc theo vai trò.
  const clips = CLIPS.filter(
    (clip) => (!isMvpOnly || clip.isMvp) && (role === "all" || !clip.roles || clip.roles.includes(role)),
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex items-center justify-between gap-3 px-3 text-sm">
        <label className="flex items-center gap-2">
          Vai trò
          <select
            value={role}
            onChange={(event) => setRole(event.target.value as Role | "all")}
            className="rounded-md border border-white/25 bg-slate-800 px-2 py-1"
          >
            <option value="all">Tất cả</option>
            {ROLES.map((id) => (
              <option key={id} value={id}>{ROLE_LABELS[id]}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={isMvpOnly} onChange={(event) => setIsMvpOnly(event.target.checked)} />
          Bộ MVP
        </label>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {GROUPS.map((group) => {
          const items = clips.filter((clip) => clip.group === group);
          if (items.length === 0) return null;
          return (
            <section key={group} aria-label={GROUP_LABELS[group]}>
              <h2 className="sticky top-0 bg-slate-900 py-2 text-sm font-semibold text-amber-300">
                {GROUP_LABELS[group]} <span className="font-normal text-white/60">({items.length})</span>
              </h2>
              <ul className="mb-2">
                {items.map(({ id, name, label }) => (
                  <li key={id}>
                    <button
                      type="button"
                      aria-pressed={id === activeId}
                      onClick={() => onSelect(id)}
                      className="grid w-full grid-cols-[3rem_1fr] items-baseline rounded-md px-2 py-1.5 text-left text-sm -outline-offset-2 hover:bg-white/10 focus-visible:outline-2 aria-pressed:bg-white aria-pressed:text-slate-900"
                    >
                      <span className="text-xs tabular-nums opacity-65">{id}</span>
                      <span>
                        {label}
                        <span className="block text-xs opacity-65" lang="en">{name}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
        {clips.length === 0 && <p className="py-6 text-center text-sm text-white/70">Không có động tác phù hợp.</p>}
      </div>
    </div>
  );
}
