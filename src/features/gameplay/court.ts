import type { Vector3 } from "three";
import type { ContactBy, Role, Shot } from "@/features/player/clip-types";
import type { Grade, HitKind } from "@/features/vfx/events";
import type { ActorMotion } from "./actor-motion";
import type { Landing } from "./flight-path";

/** Cú chạm bóng bằng tay, do người chơi, đồng đội hoặc đối thủ thực hiện. */
export type BallHit = { actor: ActorMotion; by: ContactBy; kind: HitKind; shot: Shot; power: number; grade?: Grade };

/** Vai trò và lượt chạm của một người ngay lúc này, để biết luật cho họ làm gì. */
export type Duty = {
  /** null là chơi tự do, không bị vai nào ràng buộc. */
  role: Role | null;
  isFrontRow: boolean;
  /** Vừa chạm bóng xong, chạm tiếp là lỗi hai chạm. */
  hasJustTouched: boolean;
  /** Đội mình đã chạm mấy lần. */
  touches: number;
  /** Đồng đội đang giơ tay chắn sát hai bên. */
  blockPartners: number;
  /** Bóng phát của đối phương chưa ai chạm, luật cấm chắn. */
  isReceivingServe: boolean;
};

/** Điểm rơi chỉ hiện chừng này sau cú chạm; sau đó người chơi phải tự nhớ. */
export const LANDING_HINT_SECONDS = 1.5;

/**
 * Sân nhìn từ phía một vận động viên. Mọi toạ độ đều theo hệ trục của đội mình:
 * nửa sân nhà là +X, lưới ở x = 0. Nhờ vậy hai đội dùng chung một bộ điều khiển.
 */
export interface Court {
  /** Thời điểm của bước vật lý sắp chạy, giây. */
  readonly now: number;
  /** Lần chạm sàn đầu tiên gần nhất. */
  readonly landedAt: number;
  readonly ball: { readonly position: Vector3; readonly velocity: Vector3 };
  readonly isBallDead: boolean;
  readonly isBallInPlay: boolean;
  /** Có người đang cầm bóng. */
  readonly isBallHeld: boolean;
  /** Người giao bóng đang lấy đà, bóng chưa bay sang. */
  readonly isAwaitingHit: boolean;
  /** Máy đang diễn mẫu, người chơi chưa cầm lại nhân vật. */
  readonly isDrill: boolean;
  isHeldBy(actor: ActorMotion): boolean;
  /** Đường bóng sắp tới cho đến lần chạm sàn đầu tiên; phần tử thứ i là vị trí sau i + 1 bước vật lý. */
  getPath(): Vector3[];
  /** Đường bay và điểm rơi nếu bóng được đánh từ `from` theo `shot`. */
  preview(from: Vector3, shot: Shot): { path: Vector3[]; landing: Landing | null };
  getDuty(actor: ActorMotion): Duty;
  /** Người chơi ra lệnh trong lúc máy đang diễn mẫu thì trả nhân vật lại cho họ. */
  takeControl(): void;
  /** Đang có cú chạm được hẹn trước nên tay chân không được cản bóng. */
  expectTouch(): void;
  forgetTouch(): void;
  /** Bóng chết nằm gần thì chạy tới nhặt lên. Trả về false nếu không có gì để nhặt. */
  pickUp(): boolean;
  /** null khi luật không cho thả bóng đang cầm. */
  readonly dropBall: (() => void) | null;
  tossBall(to: Vector3, duration: number): void;
  hitBall(hit: BallHit): void;
}
