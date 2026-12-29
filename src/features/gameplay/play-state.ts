import type { Vector3 } from "three";
import type { Button } from "./input/bindings";
import type { Timing } from "./player-control";
import type { Situation, SkillKey } from "./skills";

type Point = { x: number; z: number };

/** Một ô trong thanh hành động: bấm nút này, kèm phím này, thì ra đòn gì. */
export type ActionOption = {
  button: Button;
  key: SkillKey | null;
  label: string;
  /** Vì sao chưa dùng được, null là dùng được ngay. */
  blockedBy: string | null;
};

/** Mọi thứ giao diện cần biết về người đang được điều khiển, chụp lại mỗi lần cập nhật. */
export type PlayState = {
  situation: Situation;
  isCrouching: boolean;
  /** Ô kỹ năng đang giữ. */
  heldKey: SkillKey | null;
  options: readonly ActionOption[];
  /**
   * Đòn đang lấy lực; `needed` là lực vừa đủ để bóng tới chỗ ngắm, null khi lực không quyết định tầm bóng.
   * `isOutOfRange`: chỗ ngắm xa quá tầm của đòn, dồn hết lực bóng vẫn rơi trước khi tới nơi.
   */
  charge: { label: string; power: number; needed: number | null; isOutOfRange: boolean } | null;
  /** Xoáy lên (dương) hay xoáy xuống (âm), -1 đến 1, chỉnh bằng con lăn. */
  spin: number;
  /** Bóng đã tung, đang chờ bấm lần nữa. */
  isServing: boolean;
  timing: Timing | null;
  /** Thể lực còn lại, 0–1. Hết sức thì không chạy nước rút được cho tới khi hồi lại. */
  stamina: number;
  isExhausted: boolean;
  isSprinting: boolean;
  /** Phần thời gian hồi còn lại sau cú vừa rồi, 1 giảm về 0; null khi đã sẵn sàng hoặc khi máy đang diễn mẫu. */
  recovery: number | null;
  /**
   * Độ chính xác của cú đang ngắm nếu chạm đúng nhịp: bán kính lệch (mét) và khả năng bóng rơi trong
   * sân, 0–1. Chạm lệch nhịp thì bóng lệch nhiều hơn thế. Null khi đang giơ tay chắn, vì bóng bật ra
   * thế nào còn tuỳ trúng chỗ nào trên tay.
   */
  accuracy: { radius: number; chance: number } | null;
};

/** Phần ngắm vẽ trên sân 3D. */
export type TargetState = {
  /** Chỗ ngắm sau khi đã đưa về vùng được phép. */
  target: Point;
  /** Con trỏ đang chỉ ra ngoài vùng được phép nên chỗ ngắm bị kéo về mép. */
  isClamped: boolean;
  /**
   * Chỉ có khi đang lấy lực, đang chờ bóng phát rơi xuống, hoặc đang giơ tay chắn mà bóng sắp tới tay (khi đó là
   * đường bóng bật ra nếu chắn trúng giữa tay). Đang chọn quả tung thì là đường bóng tung; tung xong mà chưa
   * giữ chuột thì là phần đường còn lại của quả bóng đó, để biết chạy đà tới đâu.
   */
  preview: {
    /** Đường bóng tính bằng đúng phép mô phỏng của cú đánh thật, từ tay tới sàn. */
    path: readonly Vector3[];
    landing: Point;
    inBounds: boolean;
    /** Chạm đúng nhịp thì bóng thật rơi trong vòng tròn này quanh điểm rơi, mét; lệch nhịp thì có thể ra ngoài vòng. 0 là không có vòng (cú chắn). */
    radius: number;
    power: number;
  } | null;
};
