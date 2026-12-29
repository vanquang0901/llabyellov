/** Tám chỉ số của một vận động viên, từ 0 đến 1. */
export const ATTRIBUTES = {
  power: { label: "Sức mạnh", note: "Bóng đập và phát đi nhanh hơn, xa hơn" },
  accuracy: { label: "Chính xác", note: "Bóng rơi gần chỗ ngắm hơn" },
  jump: { label: "Bật nhảy", note: "Nhảy cao và ở trên không lâu hơn" },
  speed: { label: "Tốc độ", note: "Chạy nhanh hơn" },
  reaction: { label: "Phản xạ", note: "Canh giờ lệch một chút vẫn được tính là đúng" },
  technique: { label: "Kỹ thuật", note: "Bóng xoáy hơn, đánh hết lực vẫn giữ được bóng" },
  stamina: { label: "Sức bền", note: "Lâu mệt hơn và hồi sức nhanh hơn" },
  defense: { label: "Phòng thủ", note: "Với xa hơn khi đỡ, lao và chắn" },
} as const satisfies Record<string, { label: string; note: string }>;

export type AttributeId = keyof typeof ATTRIBUTES;
export type Attributes = Record<AttributeId, number>;
export const ATTRIBUTE_IDS = Object.keys(ATTRIBUTES) as AttributeId[];

/** Mức này cho đúng tốc độ, tầm với và cú nhảy ghi trong bảng kỹ năng; cao hơn thì lợi, thấp hơn thì thiệt. */
export const AVERAGE = 0.6;
export const AVERAGE_ATTRIBUTES: Attributes = {
  power: AVERAGE, accuracy: AVERAGE, jump: AVERAGE, speed: AVERAGE, reaction: AVERAGE, technique: AVERAGE, stamina: AVERAGE, defense: AVERAGE,
};

/**
 * Giới hạn khi người chơi tự chỉnh chỉ số, tính theo điểm (mỗi chỉ số 0–100): tổng tám chỉ số không quá `total`, và
 * không chỉ số nào cao hơn chỉ số thấp nhất quá `spread` điểm. Cầu thủ máy được tuyển ngẫu nhiên, không theo giới hạn này.
 */
export const ATTRIBUTE_BUDGET = { total: 520, spread: 20 } as const;

const toPoints = (value: number) => Math.round(value * 100);

/** Số điểm đã dùng, còn lại, và chỉ số thấp nhất, cao nhất; tất cả tính theo điểm. */
export function getBudget(attributes: Attributes) {
  const points = ATTRIBUTE_IDS.map((id) => toPoints(attributes[id]));
  const used = points.reduce((sum, value) => sum + value, 0);
  return { used, left: ATTRIBUTE_BUDGET.total - used, lowest: Math.min(...points), highest: Math.max(...points) };
}

/** Bộ chỉ số người chơi được phép dùng: mỗi chỉ số là số điểm nguyên từ 0 đến 100 và cả bộ nằm trong `ATTRIBUTE_BUDGET`. */
export function isWithinBudget(attributes: Attributes) {
  const isWhole = ATTRIBUTE_IDS.every((id) => attributes[id] >= 0 && attributes[id] <= 1 && Math.abs(attributes[id] * 100 - toPoints(attributes[id])) < 1e-6);
  const { left, lowest, highest } = getBudget(attributes);
  return isWhole && left >= 0 && highest - lowest <= ATTRIBUTE_BUDGET.spread;
}

/** Khoảng điểm mà một chỉ số còn đặt được khi các chỉ số khác giữ nguyên. */
export function getPointRange(attributes: Attributes, id: AttributeId) {
  const others = ATTRIBUTE_IDS.filter((other) => other !== id).map((other) => toPoints(attributes[other]));
  const { total, spread } = ATTRIBUTE_BUDGET;
  const min = Math.max(0, Math.max(...others) - spread);
  const max = Math.min(100, Math.min(...others) + spread, total - others.reduce((sum, value) => sum + value, 0));
  return { min, max: Math.max(min, max) };
}

/** Đặt một chỉ số theo điểm; vượt giới hạn thì dừng ở mức gần nhất còn được phép. */
export function setAttribute(attributes: Attributes, id: AttributeId, points: number): Attributes {
  const { min, max } = getPointRange(attributes, id);
  return { ...attributes, [id]: Math.min(max, Math.max(min, Math.round(points))) / 100 };
}

/** Mỗi chỉ số làm thay đổi tối đa bao nhiêu khi đi từ 0 lên 1. */
const SPREADS = {
  hitSpeed: 0.16, hitDistance: 0.12, scatter: -0.8, jumpHeight: 0.4, runSpeed: 0.24,
  timingWindow: 0.5, spin: 0.4, overpower: -0.9, drain: -0.8, recovery: 0.8, reach: 0.4,
} as const;
const scale = (value: number, spread: number) => 1 + (value - AVERAGE) * spread;

/** Hệ số nhân suy ra từ chỉ số, dùng chung cho người chơi và máy. */
export function getModifiers(attributes: Attributes) {
  const { power, accuracy, jump, speed, reaction, technique, stamina, defense } = attributes;
  return {
    hitSpeed: scale(power, SPREADS.hitSpeed),
    hitDistance: scale(power, SPREADS.hitDistance),
    /** Bán kính lệch quanh điểm ngắm. */
    scatter: scale(accuracy, SPREADS.scatter),
    jumpHeight: scale(jump, SPREADS.jumpHeight),
    runSpeed: scale(speed, SPREADS.runSpeed),
    /** Khoảng lệch nhịp còn được tính là hoàn hảo hoặc tốt. */
    timingWindow: scale(reaction, SPREADS.timingWindow),
    spin: scale(technique, SPREADS.spin),
    /** Phần mất chính xác khi dùng lực quá tay. */
    overpower: scale(technique, SPREADS.overpower),
    staminaDrain: scale(stamina, SPREADS.drain),
    staminaRecovery: scale(stamina, SPREADS.recovery),
    reach: scale(defense, SPREADS.reach),
  };
}
export type Modifiers = ReturnType<typeof getModifiers>;
