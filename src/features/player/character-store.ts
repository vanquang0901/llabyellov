import { useSyncExternalStore } from "react";
import { DEFAULT_LOOKS, HOME_KIT, parseKit, parseLook, type Kit, type Look } from "./look";

const STORAGE_KEY = "llabyellov:character:v1";

export const NUMBER_RANGE = { min: 1, max: 99 } as const;

/** Nhân vật của người chơi: ngoại hình, bộ đồng phục họ chọn cho đội mình và số áo. */
export type Character = { look: Look; kit: Kit; number: number };
export const DEFAULT_CHARACTER: Character = { look: DEFAULT_LOOKS.male, kit: HOME_KIT, number: 10 };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** Số áo hợp lệ là số nguyên từ 1 tới 99. */
export const isJerseyNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= NUMBER_RANGE.min && value <= NUMBER_RANGE.max;

/** Dữ liệu cũ, hỏng hoặc bị sửa tay thì phần sai quay về mặc định, phần đúng được giữ. */
export function parseCharacter(raw: unknown): Character {
  if (!isRecord(raw)) return DEFAULT_CHARACTER;
  return {
    look: parseLook(raw.look),
    kit: parseKit(raw.kit, DEFAULT_CHARACTER.kit),
    number: isJerseyNumber(raw.number) ? raw.number : DEFAULT_CHARACTER.number,
  };
}

function load(): Character {
  // Trình duyệt có thể chặn hẳn bộ nhớ này, ví dụ khi tắt cookie.
  try {
    return parseCharacter(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"));
  } catch {
    return DEFAULT_CHARACTER;
  }
}

let current: Character | null = null;
const listeners = new Set<() => void>();

/** Nhân vật của người chơi, dùng chung cho sân thử và trận đấu, nhớ lại ở lần chơi sau. */
export const characterStore = {
  getSnapshot: () => (current ??= load()),
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  /** Đổi dáng người thì kiểu tóc không hợp dáng mới được thay bằng kiểu mặc định của dáng đó. */
  update(change: Partial<Character>) {
    current = parseCharacter({ ...characterStore.getSnapshot(), ...change });
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
    } catch {
      // Không ghi được thì nhân vật vẫn dùng được tới khi đóng trang.
    }
    listeners.forEach((listener) => listener());
  },
};

export const useCharacter = () => useSyncExternalStore(characterStore.subscribe, characterStore.getSnapshot, () => DEFAULT_CHARACTER);
