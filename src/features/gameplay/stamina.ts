import { MathUtils } from "three";
import type { HitKind } from "@/features/vfx/events";

/** Thể lực tính theo phần, 1 là đầy. */
export const STAMINA_CONFIG = {
  sprintPerSecond: 0.13,
  jump: 0.04,
  /** Đánh hết lực thì tốn từng này; đánh nhẹ thì tốn ít hơn theo tỉ lệ. */
  hit: { serve: 0.06, spike: 0.07, tip: 0.02, set: 0.01, receive: 0.015, dive: 0.1, block: 0.02, catch: 0 } satisfies Record<HitKind, number>,
  recoverPerSecond: { still: 0.075, moving: 0.04 },
  /** Đã cạn thì phải hồi tới mức này mới chạy nước rút lại được. */
  secondWind: 0.25,
  /** Dưới mức này thì bắt đầu chậm chân, nhảy thấp và đánh kém chính xác. */
  tiredBelow: 0.35,
  tired: { speed: 0.12, jump: 0.2, scatter: 0.6 },
};

/** Thể lực của một người: chạy nước rút, nhảy và ra đòn thì tốn, đứng nghỉ thì hồi. */
export class Stamina {
  value = 1;
  isExhausted = false;

  /** 0 là còn khoẻ, 1 là kiệt sức. */
  get fatigue() {
    return MathUtils.clamp(1 - this.value / STAMINA_CONFIG.tiredBelow, 0, 1);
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
