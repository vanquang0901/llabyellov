import { MathUtils, Vector3 } from "three";
import { COURT } from "@/features/arena/dimensions";
import { seededRandom } from "@/features/arena/textures";
import type { VfxContext } from "./effect-pools";
import type { FeedbackEvent, FeedbackId } from "./events";
import type { EmitSpec } from "./particles";
import { pick, type VfxConfig } from "./vfx-config";

const ACROSS = new Vector3(0, 0, 1);

/** Bậc của khoảnh khắc cho giá trị chung, mục ghi riêng của khoảnh khắc thì được ưu tiên. */
export const getFeedbackLevel = ({ tiers, moments }: VfxConfig["feedback"], id: FeedbackId) => {
  const moment = moments[id];
  return { ...tiers[moment.tier], floorColor: moment.color, ...moment };
};

/** Phần ăn mừng trong sân: vòng lan, nét nhấn tại điểm chạm, dải sáng lướt ngang sân và giấy rơi. */
export function createFeedbackEffects({ config: { feedback, strength: strengthRange }, pools }: VfxContext) {
  /** Mỗi loại khoảnh khắc một chỗ riêng nên nhiều loại nổ ra cùng lúc vẫn không giẫm lên nhau. */
  const createShow = (id: FeedbackId) => ({
    level: getFeedbackLevel(feedback, id),
    position: new Vector3(),
    ring: feedback.ring,
    scale: 1,
    strength: 1,
    ringsLeft: 0,
    nextRingIn: 0,
    /** Giây còn lại trước khi vòng mảnh hiện ra; null là không có vòng nào đang chờ. */
    haloIn: null as number | null,
    paperSecondsLeft: 0,
  });
  const ids = Object.keys(feedback.moments) as FeedbackId[];
  const shows = Object.fromEntries(ids.map((id) => [id, createShow(id)])) as Record<FeedbackId, ReturnType<typeof createShow>>;
  const running = Object.values(shows);
  const paper: EmitSpec = { style: feedback.paper, count: 0, position: new Vector3() };
  const center = new Vector3();
  const random = seededRandom(31);

  const { emphasis } = feedback;
  const lift = (point: Vector3) => center.copy(point).setY(Math.max(point.y, emphasis.minHeight));

  return {
    get isPending() {
      return running.some(({ ringsLeft, haloIn, paperSecondsLeft }) => ringsLeft > 0 || haloIn !== null || paperSecondsLeft > 0);
    },
    start({ id, intensity, point }: FeedbackEvent) {
      const show = shows[id];
      const { level } = show;
      const size = level.scale * pick(feedback.scale, intensity);
      const strength = pick(strengthRange, intensity);
      show.position.copy(point);
      show.ring = { ...feedback.ring, life: feedback.ring.life * size };
      show.scale = size;
      show.strength = strength;
      show.ringsLeft = level.rings;
      show.nextRingIn = 0;
      show.paperSecondsLeft = level.paperSeconds;
      const { burst, halo } = level;
      if (burst > 0) pools.addFlashBurst({ style: emphasis.burst, color: level.color, position: lift(point), scale: size, strength: burst * strength });
      // Hai hình nằm chồng lên nhau thì thành mặt trời, nên vòng đợi chùm tia tắt rồi mới loang ra.
      show.haloIn = halo > 0 ? (burst > 0 ? emphasis.burst.life : 0) : null;
      if (level.sweep === 0) return;
      pools.addSweep({
        style: { ...feedback.sweep, life: feedback.sweep.life * size },
        color: level.floorColor,
        position: center.set(MathUtils.clamp(point.x, -COURT.length / 2, COURT.length / 2), 0, 0),
        scale: size,
        strength: level.sweep * strength,
        direction: ACROSS,
        length: feedback.sweepLength,
      });
    },
    update(delta: number) {
      for (const show of running) {
        const { level, position, ring, scale, strength } = show;
        if (show.ringsLeft > 0) {
          show.nextRingIn -= delta;
          if (show.nextRingIn <= 0) {
            pools.addRing({ style: ring, color: level.floorColor, position, scale, strength });
            show.ringsLeft--;
            show.nextRingIn += feedback.ringDelay;
          }
        }
        if (show.haloIn !== null) {
          if (show.haloIn <= 0) {
            pools.addFlashRing({ style: emphasis.halo, color: level.color, position: lift(position), scale, strength: level.halo * strength });
            show.haloIn = null;
          } else show.haloIn -= delta;
        }
        if (show.paperSecondsLeft > 0) {
          paper.count = level.paperPerSecond * strength * Math.min(delta, show.paperSecondsLeft);
          paper.position.set(position.x, pick(feedback.paperHeight, random()), position.z);
          pools.emitPaper(paper);
          show.paperSecondsLeft -= delta;
        }
      }
    },
    clear() {
      for (const show of running) {
        show.ringsLeft = 0;
        show.haloIn = null;
        show.paperSecondsLeft = 0;
      }
    },
  };
}
