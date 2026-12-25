import { MathUtils } from "three";
import type { BallContactEvent, FeedbackEvent, FeedbackId, HitEvent } from "@/features/vfx/events";
import { VFX_CONFIG } from "@/features/vfx/vfx-config";

const { clamp, inverseLerp } = MathUtils;

/** Bằng ngưỡng cú đập uy lực của hiệu ứng, để lời khen và vệt sáng luôn đi cùng nhau. */
const POWERFUL_SPEED = VFX_CONFIG.hitFlash.powerfulSpeed;
const scale = (value: number, from: number, to: number) => clamp(inverseLerp(from, to, value), 0, 1);

/**
 * Nhận ra những pha bóng đáng khen của đội nhà để báo cho phần hiệu ứng. Chỉ
 * quan sát, không tính điểm và không can thiệp vào bóng.
 */
export class Referee {
  private lastHit: { event: HitEvent; isHome: boolean; isOverNet: boolean } | null = null;

  reset() {
    this.lastHit = null;
  }

  /**
   * `isOverNet`: bóng sẽ qua phía trên lưới chứ không chui bên dưới.
   * `isOnTarget`: qua lưới rồi rơi trong sân đối phương.
   */
  judgeHit(event: HitEvent, isHome: boolean, { isOverNet, isOnTarget }: { isOverNet: boolean; isOnTarget: boolean }): FeedbackEvent[] {
    this.lastHit = { event, isHome, isOverNet };
    if (!isHome) return [];
    const { kind, grade, incoming, outgoing, point } = event;
    const praise = (id: FeedbackId, intensity: number): FeedbackEvent[] => [{ id, intensity: clamp(intensity, 0.2, 1), point: point.clone() }];
    const isClean = grade !== "early" && grade !== "late";

    if (kind === "serve" && grade === "perfect" && isOnTarget) return praise("perfectServe", scale(outgoing.length(), 8, 26));
    if (kind === "spike" && isClean && isOnTarget && outgoing.length() >= POWERFUL_SPEED) return praise("powerfulSpike", scale(outgoing.length(), 18, 29));
    if (kind === "dive") return praise("divingSave", (isClean ? 0.5 : 0.2) + scale(incoming.length(), 6, 20) / 2);
    if (kind === "receive" && grade === "perfect") return praise("perfectReceive", 0.3 + scale(incoming.length(), 6, 20) * 0.7);
    if (kind === "block" && outgoing.x < 0) return praise("successfulBlock", (grade === "good" ? 0.4 : 0.6) + scale(incoming.length(), 12, 26) * 0.4);
    return [];
  }

  /** Bóng đội nhà đánh rơi trong sân đối phương. Phát thẳng ăn điểm thì gọi là ace. */
  judgeContact({ surface, isLanding, inBounds, point }: BallContactEvent): FeedbackEvent[] {
    if (surface !== "floor" || !isLanding || !this.lastHit) return [];
    const { event, isHome, isOverNet } = this.lastHit;
    this.lastHit = null;
    if (!isHome || !isOverNet || !inBounds || point.x > 0) return [];
    const intensity = event.grade === "perfect" ? 1 : event.grade === "early" || event.grade === "late" ? 0.4 : 0.7;
    return [{ id: event.kind === "serve" ? "ace" : "pointScored", intensity, point: point.clone() }];
  }
}
