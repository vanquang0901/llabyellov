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
  /**
   * Mức bám đội hình, 0–1: 0 là ai đứng yên khu nấy, 1 là cả đội dịch theo điểm đối phương sắp đập và luôn có người
   * bọc lót sau lưng đồng đội đang đỡ, đang đập.
   */
  cover: number;
  /**
   * Xác suất tính toán như dân chuyên, 0–1: chuyền hai chọn người đập đứng trước hàng chắn mỏng nhất và chuyền nhanh
   * khi người đập đã sẵn sàng, người phát nhắm vào khe giữa những người đỡ.
   */
  craft: number;
  /**
   * Xác suất đọc đường bóng trước khi đập, 0–1: chạy thử từng hướng đập như người chơi nhìn đường ngắm, rồi chọn hướng
   * mà bóng xuống tới tầm đỡ trước khi có người kịp vung tay và không đi qua tay chắn (xem `finishing.ts`). 0 là chỉ
   * nhìn xem người đỡ đang đứng ở đâu.
   */
  finish: number;
  /**
   * Xác suất chơi bài chuyền nhanh ở đội sáu người, 0–1: người đập chạy đà từ lúc chuyền hai còn chưa chạm bóng, đường
   * chuyền thấp tới tay họ sau chừng 0,7 giây, nên hàng chắn đối phương không kịp dựng.
   */
  quick: number;
  /**
   * Mức giữ lưới ở sân hai người, 0–1: trong lúc bóng ở sân bên kia, một người lên đứng sát lưới trước mặt người sắp
   * đập để kịp nhảy chắn, người kia một mình lo phía sau. 0 là cả hai cùng lùi sâu, không ai kịp lên chắn.
   */
  net: number;
  /**
   * Xác suất đỡ bằng phản xạ một cú đập bay thẳng vào chỗ mình đứng, 0–1: bóng đi qua tầm tay thì đưa tay ra ngay sau
   * quãng `reaction`, không chờ thêm nhịp đọc hướng cú đập và nhịp cả đội phân việc. Những lần còn lại là bị bất ngờ: phải
   * chờ đủ các nhịp đó, nên bóng tới nhanh thì đứng ngay đường bóng cũng không kịp vung tay.
   */
  reflex: number;
  serves: readonly (SkillKey | null)[];
};

export const BOT_LEVELS = {
  easy: { reaction: 0.29, timing: 0.06, aim: 0.95, pace: 0.86, power: 0.5, vision: 0.15, block: 0.15, judgement: 0.6, cover: 0.3, craft: 0, finish: 0, quick: 0, net: 0, reflex: 0.3, serves: [null, "E"] },
  normal: { reaction: 0.25, timing: 0.045, aim: 0.6, pace: 0.94, power: 0.75, vision: 0.45, block: 0.32, judgement: 0.35, cover: 0.55, craft: 0.3, finish: 0, quick: 0, net: 0, reflex: 0.6, serves: [null, "Q", null, "Space"] },
  hard: { reaction: 0.17, timing: 0.027, aim: 0.35, pace: 1, power: 1, vision: 0.85, block: 0.5, judgement: 0.15, cover: 0.8, craft: 0.65, finish: 0, quick: 0, net: 0, reflex: 1, serves: ["Q", "Space", "R", "T"] },
  hell: { reaction: 0.13, timing: 0.014, aim: 0.18, pace: 1, power: 0.95, vision: 1, block: 0.8, judgement: 0.05, cover: 1, craft: 1, finish: 1, quick: 1, net: 1, reflex: 1, serves: ["Q", "Space", "R", "T"] },
} as const satisfies Record<string, BotTraits>;
export type BotLevel = keyof typeof BOT_LEVELS;

export const LEVEL_LABELS: Record<BotLevel, string> = { easy: "Dễ", normal: "Vừa", hard: "Khó", hell: "Hell" };

/** Cầu thủ máy ở cấp này được dựng theo đúng giới hạn chỉ số của người chơi (`ATTRIBUTE_BUDGET`) thay vì tuyển ngẫu nhiên. */
export const isEliteLevel = (level: BotLevel) => level === "hell";
