import type { Skill, SkillKey } from "../skills";
import type { Button } from "./bindings";

type Point = { x: number; z: number };

/**
 * Những lệnh mà lớp nhập liệu gửi cho người đang được điều khiển. Bàn phím và chuột
 * chỉ biết tới giao diện này, còn đòn nào ra được là do phần luật quyết định.
 */
export interface Controllable {
  /** Điểm trên sàn mà con trỏ đang chỉ, theo hệ trục sân. */
  aim: Point;
  /** Ô kỹ năng đang giữ. */
  key: SkillKey | null;
  /** Khác null khi đang giữ chuột lấy lực. */
  readonly charge: { readonly power: number } | null;
  /** Đang cầm bóng chờ phát: lúc này phím nhảy đổi sang kiểu phát bóng nhảy. */
  readonly isHolding: boolean;
  /** Nút này đang ứng với đòn nào; null thì lớp nhập liệu được dùng nút đó để xoay góc nhìn. */
  getSkill(button: Button): Skill | null;
  press(button: Button): void;
  release(button: Button): void;
  startJump(): void;
  /** Lao người theo hướng này trên sàn, mỗi trục từ -1 đến 1. */
  dive(direction: Point): void;
  /** Lăn chuột lúc đang lấy lực: thêm xoáy lên (dương) hoặc xoáy xuống (âm). */
  adjustSpin(step: number): void;
  /** Bỏ đòn đang lấy lực mà không vung tay. */
  cancelCharge(): void;
}

/** Hướng đi và tư thế người chơi đang yêu cầu, đọc lại ở mỗi khung hình. */
export type Stick = {
  /** Hướng trên sàn theo hệ trục sân, mỗi trục từ -1 đến 1. */
  x: number;
  z: number;
  isSprinting: boolean;
  isCrouching: boolean;
};
