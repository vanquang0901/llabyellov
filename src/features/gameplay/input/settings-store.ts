import { useSyncExternalStore } from "react";
import { ACTION_LABELS, DEFAULT_BINDINGS, DEFAULT_CONTROL_SETTINGS, type ActionId, type Bindings, type ControlSettings } from "./bindings";

const STORAGE_KEY = "llabyellov:controls:v1";
export const ACTION_IDS = Object.keys(ACTION_LABELS) as ActionId[];
/** Mỗi hành động có một phím chính và một phím phụ. */
export const KEY_SLOTS = 2;

export const SETTING_RANGES = {
  aimSpeed: { min: 0.2, max: 1 },
  orbitSpeed: { min: 0.25, max: 2 },
  zoomSpeed: { min: 0.25, max: 2 },
  volume: { min: 0, max: 1 },
} as const;
export type RangeSetting = keyof typeof SETTING_RANGES;

// ───── Tên phím ─────

/** Những phím ngoài chữ cái được phép gán. */
const KEY_LABELS: Record<string, string> = {
  Space: "Cách", Tab: "Tab",
  ShiftLeft: "Shift trái", ShiftRight: "Shift phải", ControlLeft: "Ctrl", ControlRight: "Ctrl phải",
  ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→",
  Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\",
  Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/",
  Backspace: "Backspace", Insert: "Insert", Delete: "Delete", Home: "Home", End: "End", PageUp: "Page Up", PageDown: "Page Down",
  NumpadAdd: "Num +", NumpadSubtract: "Num -", NumpadMultiply: "Num *", NumpadDivide: "Num /", NumpadDecimal: "Num .",
};
const getLetter = (code: string) => /^Key([A-Z])$/.exec(code)?.[1];

/** Tên ngắn của phím để hiện lên màn hình. */
export const getKeyLabel = (code: string) => (code === "Escape" ? "Esc" : (getLetter(code) ?? KEY_LABELS[code] ?? code));

/** Vì sao không được gán phím này, null là gán được. */
export function getKeyProblem(code: string): string | null {
  if (getLetter(code) || code in KEY_LABELS) return null;
  if (/^(?:Digit|Numpad)\d$/.test(code)) return "Phím số dành để gọi bóng.";
  if (/^(?:Numpad)?Enter$/.test(code)) return "Enter dành để bấm nút trên màn hình.";
  if (code === "Escape") return "Esc luôn là phím tạm dừng.";
  if (/^(?:Meta|Alt|F\d)/.test(code)) return "Phím này thuộc về trình duyệt hoặc máy tính.";
  return "Không dùng được phím này.";
}

// ───── Đổi phím ─────

export const findKeyOwner = (bindings: Bindings, code: string) => ACTION_IDS.find((id) => bindings[id].includes(code));

/**
 * Gán phím vào một ô và lấy nó khỏi hành động đang dùng. Hành động nào vì thế mà
 * hết phím thì nhận lại phím vừa được thay ra; nếu không có phím nào để đổi thì
 * giữ nguyên bảng cũ.
 */
export function rebind(bindings: Bindings, action: ActionId, slot: number, code: string): Bindings {
  const keys = [...bindings[action]];
  const freed = keys.at(slot);
  const owner = findKeyOwner(bindings, code);
  if (owner === action) return freed && freed !== code ? { ...bindings, [action]: keys.reverse() } : bindings;

  keys[Math.min(slot, keys.length)] = code;
  if (!owner) return { ...bindings, [action]: keys };
  const rest = bindings[owner].filter((key) => key !== code);
  if (rest.length === 0 && !freed) return bindings;
  return { ...bindings, [action]: keys, [owner]: rest.length > 0 ? rest : [freed] };
}

// ───── Đọc lại từ bộ nhớ trình duyệt ─────

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

function parseBindings(raw: unknown): Bindings {
  const stored = isRecord(raw) ? raw : {};
  const used = new Set<string>();
  const take = (action: ActionId, codes: readonly unknown[]) => {
    const keys: string[] = [];
    for (const code of codes) {
      if (typeof code !== "string" || used.has(code) || keys.length === KEY_SLOTS) continue;
      if (getKeyProblem(code) && !DEFAULT_BINDINGS[action].includes(code)) continue;
      used.add(code);
      keys.push(code);
    }
    return keys;
  };
  const entries = ACTION_IDS.map((action) => {
    const codes = stored[action];
    return [action, take(action, Array.isArray(codes) ? codes : [])] as const;
  });
  // Phím mặc định chỉ được lấp vào sau, để không giành mất phím người chơi đã chọn cho hành động khác.
  const filled = entries.map(([action, keys]) => [action, keys.length > 0 ? keys : take(action, DEFAULT_BINDINGS[action])] as const);
  const bindings = Object.fromEntries(filled) as Record<ActionId, string[]>;
  // Hành động còn trống là vì phím mặc định của nó đang nằm ở hành động khác: nó đòi lại đúng phím đó. Hành động vừa
  // mất phím thì nhận phím mặc định còn rảnh của mình, không có thì cũng đòi lại, nên các phím khác vẫn giữ nguyên.
  for (let step = 0; step < ACTION_IDS.length; step++) {
    const action = ACTION_IDS.find((id) => bindings[id].length === 0);
    if (!action) return bindings;
    const defaults = DEFAULT_BINDINGS[action];
    const code = defaults.find((key) => !findKeyOwner(bindings, key)) ?? defaults.at(0);
    if (!code) break;
    const owner = findKeyOwner(bindings, code);
    if (owner) bindings[owner] = bindings[owner].filter((key) => key !== code);
    bindings[action] = [code];
  }
  return ACTION_IDS.some((id) => bindings[id].length === 0) ? DEFAULT_BINDINGS : bindings;
}

/** Dữ liệu cũ, hỏng hoặc bị sửa tay đều quay về mặc định ở đúng phần bị sai. */
export function parseSettings(raw: unknown): ControlSettings {
  if (!isRecord(raw)) return DEFAULT_CONTROL_SETTINGS;
  const readNumber = (id: RangeSetting) => {
    const value = raw[id];
    const { min, max } = SETTING_RANGES[id];
    return typeof value === "number" && value >= min && value <= max ? value : DEFAULT_CONTROL_SETTINGS[id];
  };
  return {
    bindings: parseBindings(raw.bindings),
    isMouseSwapped: typeof raw.isMouseSwapped === "boolean" ? raw.isMouseSwapped : DEFAULT_CONTROL_SETTINGS.isMouseSwapped,
    aimSpeed: readNumber("aimSpeed"),
    orbitSpeed: readNumber("orbitSpeed"),
    zoomSpeed: readNumber("zoomSpeed"),
    volume: readNumber("volume"),
    isMuted: typeof raw.isMuted === "boolean" ? raw.isMuted : DEFAULT_CONTROL_SETTINGS.isMuted,
  };
}

// ───── Kho cài đặt ─────

function load(): ControlSettings {
  // Trình duyệt có thể chặn hẳn bộ nhớ này, ví dụ khi tắt cookie.
  try {
    return parseSettings(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"));
  } catch {
    return DEFAULT_CONTROL_SETTINGS;
  }
}

let current: ControlSettings | null = null;
const listeners = new Set<() => void>();

/** Cài đặt điều khiển, dùng chung cho sân 3D và giao diện, nhớ lại ở lần chơi sau. */
export const controlSettings = {
  getSnapshot: () => (current ??= load()),
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  update(change: Partial<ControlSettings>) {
    current = { ...controlSettings.getSnapshot(), ...change };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(current));
    } catch {
      // Không ghi được thì cài đặt vẫn dùng được tới khi đóng trang.
    }
    listeners.forEach((listener) => listener());
  },
  /** Tắt tiếng nếu đang bật và ngược lại; âm lượng giữ nguyên. */
  toggleMuted() {
    controlSettings.update({ isMuted: !controlSettings.getSnapshot().isMuted });
  },
};

export const useControlSettings = () =>
  useSyncExternalStore(controlSettings.subscribe, controlSettings.getSnapshot, () => DEFAULT_CONTROL_SETTINGS);
