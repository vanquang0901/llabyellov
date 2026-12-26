import { ATTRIBUTE_IDS, type Attributes } from "./attributes";

export type StyleId = "balanced" | "attacker" | "defender" | "setter" | "blocker";

/**
 * Các kiểu đều dùng hết `ATTRIBUTE_BUDGET` (tổng 520 điểm, chỉ số cao nhất hơn chỉ số thấp nhất đúng 20 điểm, trừ kiểu
 * cân bằng): hơn ở mặt này thì phải kém ở mặt khác, và người tự chỉnh không thể có bộ chỉ số nào nhiều điểm hơn.
 */
export const PLAYER_STYLES: Record<StyleId, { label: string; note: string; attributes: Attributes }> = {
  balanced: {
    label: "Cân bằng",
    note: "Mặt nào cũng khá, không có điểm yếu rõ",
    attributes: { power: 0.65, accuracy: 0.65, jump: 0.65, speed: 0.65, reaction: 0.65, technique: 0.65, stamina: 0.65, defense: 0.65 },
  },
  attacker: {
    label: "Tấn công",
    note: "Nhảy cao, đập và phát mạnh, nhưng phản xạ và đỡ bóng kém hơn",
    attributes: { power: 0.75, accuracy: 0.65, jump: 0.75, speed: 0.65, reaction: 0.55, technique: 0.7, stamina: 0.6, defense: 0.55 },
  },
  defender: {
    label: "Phòng thủ",
    note: "Phản xạ nhanh, với xa, cứu bóng giỏi, nhưng đập yếu và nhảy thấp hơn",
    attributes: { power: 0.55, accuracy: 0.65, jump: 0.55, speed: 0.7, reaction: 0.75, technique: 0.6, stamina: 0.65, defense: 0.75 },
  },
  setter: {
    label: "Chuyền hai",
    note: "Chuyền chuẩn và khéo tay, nhưng đập yếu hơn",
    attributes: { power: 0.55, accuracy: 0.75, jump: 0.6, speed: 0.65, reaction: 0.7, technique: 0.75, stamina: 0.6, defense: 0.6 },
  },
  blocker: {
    label: "Chắn bóng",
    note: "Nhảy cao, chắn rộng, nhưng chạy chậm hơn",
    attributes: { power: 0.7, accuracy: 0.6, jump: 0.75, speed: 0.55, reaction: 0.65, technique: 0.6, stamina: 0.6, defense: 0.75 },
  },
};
export const STYLE_IDS = Object.keys(PLAYER_STYLES) as StyleId[];
export const DEFAULT_STYLE: StyleId = "balanced";

/** Kiểu có đúng các chỉ số này, null là người chơi đã tự chỉnh. So theo phần trăm vì thanh trượt chỉ tới mức đó. */
export function getStyle(attributes: Attributes): StyleId | null {
  const toPercent = (value: number) => Math.round(value * 100);
  return STYLE_IDS.find((style) => ATTRIBUTE_IDS.every((id) => toPercent(PLAYER_STYLES[style].attributes[id]) === toPercent(attributes[id]))) ?? null;
}
