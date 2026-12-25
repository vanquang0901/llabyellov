import { ATTRIBUTE_IDS, AVERAGE_ATTRIBUTES, type Attributes } from "./attributes";

export type StyleId = "balanced" | "attacker" | "defender" | "setter" | "blocker";

/** Các kiểu có tổng chỉ số bằng nhau: hơn ở mặt này thì phải kém ở mặt khác. */
export const PLAYER_STYLES: Record<StyleId, { label: string; note: string; attributes: Attributes }> = {
  balanced: { label: "Cân bằng", note: "Mặt nào cũng khá, không có điểm yếu rõ", attributes: AVERAGE_ATTRIBUTES },
  attacker: {
    label: "Tấn công",
    note: "Nhảy cao, đập và phát rất mạnh, nhưng đỡ bóng kém",
    attributes: { power: 0.9, accuracy: 0.55, jump: 0.85, speed: 0.55, reaction: 0.45, technique: 0.6, stamina: 0.5, defense: 0.4 },
  },
  defender: {
    label: "Phòng thủ",
    note: "Chạy nhanh, với xa, cứu bóng giỏi, nhưng đập yếu và nhảy thấp",
    attributes: { power: 0.35, accuracy: 0.55, jump: 0.4, speed: 0.75, reaction: 0.8, technique: 0.4, stamina: 0.65, defense: 0.9 },
  },
  setter: {
    label: "Chuyền hai",
    note: "Chuyền rất chuẩn và khéo tay, nhưng đập yếu, đỡ kém",
    attributes: { power: 0.35, accuracy: 0.9, jump: 0.5, speed: 0.65, reaction: 0.7, technique: 0.85, stamina: 0.45, defense: 0.4 },
  },
  blocker: {
    label: "Chắn bóng",
    note: "Nhảy cao nhất, chắn rộng, nhưng chạy chậm và mau mệt",
    attributes: { power: 0.7, accuracy: 0.5, jump: 0.95, speed: 0.4, reaction: 0.6, technique: 0.4, stamina: 0.45, defense: 0.8 },
  },
};
export const STYLE_IDS = Object.keys(PLAYER_STYLES) as StyleId[];
export const DEFAULT_STYLE: StyleId = "balanced";

/** Kiểu có đúng các chỉ số này, null là người chơi đã tự chỉnh. So theo phần trăm vì thanh trượt chỉ tới mức đó. */
export function getStyle(attributes: Attributes): StyleId | null {
  const toPercent = (value: number) => Math.round(value * 100);
  return STYLE_IDS.find((style) => ATTRIBUTE_IDS.every((id) => toPercent(PLAYER_STYLES[style].attributes[id]) === toPercent(attributes[id]))) ?? null;
}
