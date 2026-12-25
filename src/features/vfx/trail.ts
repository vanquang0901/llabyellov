import { MathUtils, type Vector3 } from "three";
import type { ClearanceOptions } from "./ball-clearance";
import type { VfxFrame } from "./events";
import { createRibbon } from "./ribbon";
import { getIntensity, pick, type QualityPreset, type TrailStyle } from "./vfx-config";

/** Vệt hiện dần trong phần đầu này của khoảng tốc độ, để không bật ra ngay ở độ đậm nhỏ nhất. */
const ONSET = 0.15;

/** Dải vệt bám theo một điểm: càng nhanh càng dài và đậm, không bao giờ che bóng. */
export function createTrail(style: TrailStyle, { trailSegments, trailScale, trailStrands }: QualityPreset, clearance: ClearanceOptions) {
  const { width, tail, color, strands } = style;
  const maxOpacity = style.opacity[1];
  const ribbon = createRibbon({ segments: trailSegments, strands: strands?.slice(0, trailStrands), width, tail, color, opacity: maxOpacity, clearance });
  let level = 0;
  const cut = () => {
    level = 0;
    ribbon.cut();
  };
  const trail = {
    mesh: ribbon.mesh,
    isEnabled: true,
    /** Dùng khi nguồn bị dời chỗ hoặc đổi sang một điểm khác. */
    cut,
    /** Bỏ quãng đường cũ rồi kéo dải mới ra từ đúng điểm này. */
    restart(from: Vector3) {
      // Đang tắt thì đồng hồ của dải đứng yên: điểm này mà ghi lại, lúc bật lên sẽ bị nối thẳng tới bóng.
      if (!trail.isEnabled) return;
      cut();
      ribbon.push(from);
    },
    setColor: ribbon.setColor,
    /** `source` là null thì dải tự tan. `weight` nhân với độ đậm và chiều dài, 0–1. */
    update({ delta, camera, ball }: VfxFrame, source: Vector3 | null, speed = 0, weight = 1) {
      if (!trail.isEnabled) return;
      const target = source ? getIntensity(style.speed, speed) * weight : 0;
      level = Math.max(target, level - delta / style.fade);
      if (source) ribbon.push(source);
      ribbon.setLength(pick(style.lifetime, level), pick(style.length, level) * trailScale);
      ribbon.setStrength((pick(style.opacity, level) / maxOpacity) * MathUtils.smoothstep(level, 0, ONSET));
      ribbon.update(delta, camera, ball.position);
    },
    clear() {
      cut();
      ribbon.clear();
    },
    dispose: ribbon.dispose,
  };
  return trail;
}

export type Trail = ReturnType<typeof createTrail>;
