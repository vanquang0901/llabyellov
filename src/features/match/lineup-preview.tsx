import { ATTRIBUTE_IDS, ATTRIBUTES, type Attributes } from "@/features/gameplay/attributes";
import { getDisplayName, ROLE_LABELS, type Member } from "./lineup";

/** Hai mặt nổi trội nhất, để thấy vì sao máy xếp người này vào vai đó. */
function getStrengths(attributes: Attributes) {
  return ATTRIBUTE_IDS.toSorted((a, b) => attributes[b] - attributes[a])
    .slice(0, 2)
    .map((name) => `${ATTRIBUTES[name].label} ${Math.round(attributes[name] * 100)}`)
    .join(" · ");
}

export function LineupPreview({ name, lineup }: { name: string; lineup: Member[] }) {
  return (
    <div className="min-w-0 flex-1">
      <h3 className="pb-1 text-xs text-white/65">{name}</h3>
      <ol className="flex flex-col gap-1">
        {lineup.map(({ number, role, isHuman, attributes, name }) => (
          <li key={number} className={`flex items-baseline gap-2 rounded-md px-2 py-1 ${isHuman ? "bg-amber-300 text-slate-900" : "bg-white/10"}`}>
            <span className="w-5 text-right font-bold tabular-nums">{number}</span>
            <span className="min-w-0">
              {`${getDisplayName({ isHuman, name, number })} · ${ROLE_LABELS[role]}`}
              {!isHuman && <span className="block text-xs text-white/65 tabular-nums">{getStrengths(attributes)}</span>}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
