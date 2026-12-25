import type { SkillKey } from "@/features/gameplay/skills";

/**
 * Máy bấm đúng những nút người chơi bấm và chịu đúng những luật canh giờ đó, nên
 * độ khó chỉ là phản xạ chậm hay nhanh, bấm lệch nhiều hay ít, ngắm chuẩn tới đâu.
 */
export type BotTraits = {
  /** Giây từ lúc đối phương chạm bóng tới lúc bắt đầu chạy. */
  reaction: number;
  /** Độ lệch chuẩn khi canh giờ, giây. Lệch quá 0,1 giây là cú chạm hỏng. */
  timing: number;
  /** Độ lệch chuẩn khi ngắm, mét. */
  aim: number;
  /** Nhân với tốc độ chạy tối đa. */
  pace: number;
  /** Lực thường dùng khi đập và phát mạnh, 0–1. Quá 0,85 thì bóng bắt đầu khó kiểm soát. */
  power: number;
  /** Xác suất nhìn ra chỗ trống khi tấn công. */
  vision: number;
  /** Xác suất nhảy chắn khi đối phương sắp đập. */
  block: number;
  /** Độ lệch chuẩn khi đoán bóng ra ngoài hay không, mét. */
  judgement: number;
  serves: readonly (SkillKey | null)[];
};

export const BOT_LEVELS = {
  easy: { reaction: 0.36, timing: 0.07, aim: 0.95, pace: 0.86, power: 0.5, vision: 0.15, block: 0.15, judgement: 0.6, serves: [null, "E"] },
  normal: { reaction: 0.26, timing: 0.045, aim: 0.6, pace: 0.94, power: 0.75, vision: 0.45, block: 0.32, judgement: 0.35, serves: [null, "Q", null, "Space"] },
  hard: { reaction: 0.17, timing: 0.027, aim: 0.35, pace: 1, power: 1, vision: 0.85, block: 0.5, judgement: 0.15, serves: ["Q", "Space", "R", "T"] },
} as const satisfies Record<string, BotTraits>;
export type BotLevel = keyof typeof BOT_LEVELS;

export const LEVEL_LABELS: Record<BotLevel, string> = { easy: "Dễ", normal: "Vừa", hard: "Khó" };
