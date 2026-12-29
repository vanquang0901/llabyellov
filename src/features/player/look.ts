/**
 * Ngoại hình và đồng phục là dữ liệu thuần: lưu được, gửi qua mạng được.
 * Màu luôn ở dạng "#rrggbb" chữ thường.
 */
export type BodyType = "male" | "female";
export type HairId = "messy" | "swept" | "crew" | "ponytail" | "bob" | "bun";
export type Look = { body: BodyType; hair: HairId; hairColor: string; skin: string; shoes: string };
/** Đồng phục của đội. */
export type Kit = { jersey: string; shorts: string };
export type Swatch = { color: string; label: string };

export const BODY_LABELS: Record<BodyType, string> = { male: "Nam", female: "Nữ" };
export const BODY_TYPES = Object.keys(BODY_LABELS) as BodyType[];

export const HAIR_STYLES: Record<BodyType, { id: HairId; label: string }[]> = {
  male: [
    { id: "messy", label: "Tóc rối" },
    { id: "swept", label: "Vuốt lệch" },
    { id: "crew", label: "Húi cua" },
  ],
  female: [
    { id: "ponytail", label: "Đuôi ngựa" },
    { id: "bob", label: "Tóc bob" },
    { id: "bun", label: "Búi cao" },
  ],
};

/** `odds` là độ thường gặp ở cầu thủ máy so với một màu thông thường (mặc định 1); người chơi thì chọn màu nào cũng được. */
export const HAIR_COLORS: (Swatch & { odds?: number })[] = [
  { color: "#4a2f22", label: "Nâu sẫm" },
  { color: "#8a5a3c", label: "Nâu hạt dẻ" },
  { color: "#1f1a1c", label: "Đen" },
  { color: "#c9954f", label: "Vàng mật", odds: 0.6 },
  { color: "#a8402c", label: "Đỏ đồng", odds: 0.4 },
  // Gần trắng: nhiều người cùng nhuộm thì cả đội trông như tóc bạc.
  { color: "#d9d4cf", label: "Bạch kim", odds: 0.1 },
];

export const SKIN_TONES: Swatch[] = [
  { color: "#f6c9a4", label: "Sáng" },
  { color: "#ecb48a", label: "Tự nhiên" },
  { color: "#d39a6c", label: "Bánh mật" },
  { color: "#a9714b", label: "Nâu" },
  { color: "#77492f", label: "Nâu sẫm" },
];

/** Giày luôn trắng, đây là màu các mảng nhấn. */
export const SHOE_COLORS: Swatch[] = [
  { color: "#2456d6", label: "Xanh dương" },
  { color: "#e0463c", label: "Đỏ" },
  { color: "#23262e", label: "Đen" },
  { color: "#f2a11c", label: "Cam" },
  { color: "#1fa36a", label: "Xanh lá" },
  { color: "#8d4bd1", label: "Tím" },
];

export const HOME_KIT: Kit = { jersey: "#2456d6", shorts: "#2456d6" };
export const AWAY_KIT: Kit = { jersey: "#e0463c", shorts: "#d13a33" };

/** `color` là màu áo, dùng làm ô màu trong giao diện. */
export const KIT_COLORS: (Swatch & { kit: Kit })[] = [
  { color: HOME_KIT.jersey, label: "Xanh dương", kit: HOME_KIT },
  { color: AWAY_KIT.jersey, label: "Đỏ", kit: AWAY_KIT },
  { color: "#f4f5f7", label: "Trắng", kit: { jersey: "#f4f5f7", shorts: "#1f3270" } },
  { color: "#23262e", label: "Đen", kit: { jersey: "#23262e", shorts: "#23262e" } },
  { color: "#f2b61c", label: "Vàng", kit: { jersey: "#f2b61c", shorts: "#1d2f6b" } },
  { color: "#1fa36a", label: "Xanh lá", kit: { jersey: "#1fa36a", shorts: "#167a50" } },
  { color: "#8d4bd1", label: "Tím", kit: { jersey: "#8d4bd1", shorts: "#6a34a6" } },
  { color: "#f2791c", label: "Cam", kit: { jersey: "#f2791c", shorts: "#23262e" } },
];

/** Màu quần chọn riêng với màu áo. */
export const SHORTS_COLORS: Swatch[] = [
  { color: HOME_KIT.shorts, label: "Xanh dương" },
  { color: AWAY_KIT.shorts, label: "Đỏ" },
  { color: "#1f3270", label: "Xanh đậm" },
  { color: "#23262e", label: "Đen" },
  { color: "#f4f5f7", label: "Trắng" },
  { color: "#167a50", label: "Xanh lá" },
  { color: "#6a34a6", label: "Tím" },
  { color: "#f2791c", label: "Cam" },
];

export const DEFAULT_LOOKS: Record<BodyType, Look> = {
  male: { body: "male", hair: "messy", hairColor: "#4a2f22", skin: "#f6c9a4", shoes: "#2456d6" },
  female: { body: "female", hair: "ponytail", hairColor: "#8a5a3c", skin: "#f6c9a4", shoes: "#e0463c" },
};

const HEX = /^#[0-9a-f]{6}$/i;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const toColor = (value: unknown, fallback: string) => (typeof value === "string" && HEX.test(value) ? value.toLowerCase() : fallback);

const toRgb = (color: string) => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
const toHex = (rgb: number[]) => `#${rgb.map((value) => Math.round(value).toString(16).padStart(2, "0")).join("")}`;

/** Pha `amount` phần màu `other` vào `color`. */
export function mixColors(color: string, other: string, amount: number) {
  const [a, b] = [toRgb(color), toRgb(other)];
  return toHex(a.map((value, i) => value + (b[i] - value) * amount));
}

/** Độ sáng cảm nhận, 0 là đen và 1 là trắng. */
export function getLightness(color: string) {
  const [r, g, b] = toRgb(color);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/** Khoảng cách màu "redmean": rẻ mà sát với mắt người hơn khoảng cách RGB thuần. Đen tới trắng là khoảng 765. */
export function getColorDistance(color: string, other: string) {
  const [a, b] = [toRgb(color), toRgb(other)];
  const mean = (a[0] + b[0]) / 2;
  const [r, g, blue] = a.map((value, i) => value - b[i]);
  return Math.sqrt((2 + mean / 256) * r * r + 4 * g * g + (2 + (255 - mean) / 256) * blue * blue);
}

/** Sửa dữ liệu lạ (bản lưu cũ, gói tin hỏng) thành một ngoại hình hợp lệ; không bao giờ ném lỗi. */
export function parseLook(value: unknown): Look {
  const input = isRecord(value) ? value : {};
  const body = BODY_TYPES.find((id) => id === input.body) ?? BODY_TYPES[0];
  const fallback = DEFAULT_LOOKS[body];
  return {
    body,
    hair: HAIR_STYLES[body].find(({ id }) => id === input.hair)?.id ?? fallback.hair,
    hairColor: toColor(input.hairColor, fallback.hairColor),
    skin: toColor(input.skin, fallback.skin),
    shoes: toColor(input.shoes, fallback.shoes),
  };
}

export function parseKit(value: unknown, fallback: Kit): Kit {
  const input = isRecord(value) ? value : {};
  return { jersey: toColor(input.jersey, fallback.jersey), shorts: toColor(input.shorts, fallback.shorts) };
}

/** Ngoại hình ngẫu nhiên cho cầu thủ máy; cùng dãy số ngẫu nhiên thì ra cùng một người. */
export function randomLook(random: () => number, body: BodyType): Look {
  const pick = <T,>(list: readonly T[]) => list[Math.min(list.length - 1, Math.floor(random() * list.length))];
  /** Chọn theo `odds`; vẫn chỉ rút đúng một số ngẫu nhiên như `pick`. */
  const pickByOdds = <T extends { odds?: number }>(list: readonly T[]) => {
    let left = random() * list.reduce((sum, { odds = 1 }) => sum + odds, 0);
    return list.find(({ odds = 1 }) => (left -= odds) < 0) ?? list[list.length - 1];
  };
  return {
    body,
    hair: pick(HAIR_STYLES[body]).id,
    hairColor: pickByOdds(HAIR_COLORS).color,
    skin: pick(SKIN_TONES).color,
    shoes: pick(SHOE_COLORS).color,
  };
}

/** Hai màu áo gần nhau hơn mức này thì khó phân biệt hai đội khi nhìn từ xa. */
const LOOK_ALIKE = 230;

/** Trả về chính `kit`, hoặc bộ khác hẳn màu khi hai đội sẽ trông giống nhau. */
export function getContrastingKit(kit: Kit, other: Kit): Kit {
  if (getColorDistance(kit.jersey, other.jersey) >= LOOK_ALIKE) return kit;
  const isDistinct = ({ color }: Swatch) => getColorDistance(color, other.jersey) >= LOOK_ALIKE;
  const farthest = (best: Swatch & { kit: Kit }, choice: Swatch & { kit: Kit }) =>
    getColorDistance(choice.color, other.jersey) > getColorDistance(best.color, other.jersey) ? choice : best;
  // Bảng màu xếp theo thứ tự ưu tiên, nên xanh đụng xanh thì đội kia mặc đỏ.
  return (KIT_COLORS.find(isDistinct) ?? KIT_COLORS.reduce(farthest)).kit;
}
