import { MathUtils } from "three";
import type { HitKind } from "@/features/vfx/events";

/** Thể lực tính theo phần, 1 là đầy. */
export const STAMINA_CONFIG = {
  /** Bóng đang trong cuộc thì cứ chạy là hao, mỗi giây. */
  runPerSecond: 0.027,
  /** Chạy nước rút thì lúc nào cũng hao, mỗi giây. */
  sprintPerSecond: 0.09,
  jump: 0.06,
  /** Đánh hết lực thì tốn từng này; đánh nhẹ thì tốn ít hơn theo tỉ lệ. */
  hit: { serve: 0.09, spike: 0.105, tip: 0.03, set: 0.015, receive: 0.0225, dive: 0.15, block: 0.03, catch: 0 } satisfies Record<HitKind, number>,
  /** Chỉ hồi lúc bóng không trong cuộc. Trong trận thì có đội ghi điểm là đầy lại ngay, không phải chờ. */
  recoverPerSecond: { still: 0.075, moving: 0.04 },
  /** Đã cạn thì phải hồi tới mức này mới chạy nước rút lại được. */
  secondWind: 0.25,
  /**
   * Thể lực vơi tới đâu thì chậm chân, chậm phản xạ, nhảy thấp và đánh lệch tới đó, theo đúng tỉ lệ.
   * Đây là mức giảm khi đã cạn hẳn: còn nửa thể lực thì giảm một nửa chừng này.
   */
  tired: { speed: 0.3, reaction: 0.35, jump: 0.2, scatter: 0.6 },
};

/** Thể lực của một người: chạy, nhảy và ra đòn thì tốn, mỗi động tác một mức; hết pha bóng mới được hồi. */
export class Stamina {
  value = 1;
  isExhausted = false;

  /** 0 là còn đầy thể lực, 1 là kiệt sức; tăng đều theo phần thể lực đã mất. */
  get fatigue() {
    return MathUtils.clamp(1 - this.value, 0, 1);
  }

  /** `drain` là hệ số từ chỉ số sức bền. */
  spend(amount: number, drain: number) {
    this.value = Math.max(0, this.value - amount * drain);
    if (this.value === 0) this.isExhausted = true;
  }

  recover(seconds: number, isMoving: boolean, recovery: number) {
    const { still, moving } = STAMINA_CONFIG.recoverPerSecond;
    this.value = Math.min(1, this.value + (isMoving ? moving : still) * recovery * seconds);
    if (this.value >= STAMINA_CONFIG.secondWind) this.isExhausted = false;
  }

  reset() {
    this.value = 1;
    this.isExhausted = false;
  }
}
