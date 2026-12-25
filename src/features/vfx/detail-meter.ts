import { MathUtils, Vector3 } from "three";

export type DetailLimits = {
  /** Tắt thì mọi hiệu ứng luôn đủ hạt, dù ở xa tới đâu. */
  isEnabled: boolean;
  /** Gần hơn mức này thì đủ hạt, mét. */
  full: number;
  /** Từ mức này trở ra thì bỏ hẳn, mét. */
  cull: number;
  /** Phần số hạt còn lại khi sắp tới `cull`, 0–1. */
  minDetail: number;
};

/** Hiệu ứng ở xa camera thì phát ít hạt hơn, xa quá thì bỏ. */
export function createDetailMeter({ isEnabled, full, cull, minDetail }: DetailLimits) {
  const eye = new Vector3();
  let isAimed = false;
  return {
    /** Sự kiện tới giữa hai khung hình nên khoảng cách tính theo camera của khung hình trước. */
    aim(position: Vector3) {
      eye.copy(position);
      isAimed = true;
    },
    /** Phần số hạt được phát tại một điểm, 0–1; 0 là không phát gì. */
    at(position: Vector3) {
      if (!isEnabled || !isAimed) return 1;
      const distance = eye.distanceTo(position);
      if (distance >= cull) return 0;
      return distance <= full ? 1 : MathUtils.mapLinear(distance, full, cull, 1, minDetail);
    },
  };
}
