import { MathUtils, Vector3 } from "three";
import { COURT } from "@/features/arena/dimensions";
import type { BallConfig } from "@/features/ball/ball-config";
import type { Launch } from "@/features/ball/ball-simulation";
import { flyThrough, getArcDuration, solveLaunchVelocity } from "@/features/ball/ballistics";
import type { Shot } from "@/features/player/clip-types";

const { lerp } = MathUtils;
const UP = new Vector3(0, 1, 0);
const NET_CLEARANCE = 0.05;
/** Bóng rơi sát chân lưới thì không có đường nào vòng qua lưới cho hợp lý; phải rơi sâu hơn mức này mới được nâng cho qua lưới. */
export const MIN_CROSSING_DEPTH = 0.5;

/** Topspin quay quanh trục nằm ngang vuông góc với hướng bay, sidespin quanh trục đứng. */
export function getSpin(direction: Vector3, topspin = 0, sidespin = 0) {
  const forward = new Vector3(direction.x, 0, direction.z).normalize();
  return new Vector3().crossVectors(UP, forward).multiplyScalar(topspin).addScaledVector(UP, sidespin);
}

/** Độ cao tâm bóng khi đi qua mặt phẳng lưới, null nếu không cắt lưới. */
export function getNetCrossing(from: Vector3, velocity: Vector3, duration: number, config: BallConfig, spin?: Vector3, float = 0) {
  const side = Math.sign(from.x);
  let height: number | null = null;
  flyThrough(from, velocity, duration, config, { spin, float }, (position) => {
    if (Math.sign(position.x) === side) return false;
    height = Math.abs(position.z) <= COURT.width / 2 ? position.y : null;
    return true;
  });
  return height;
}

/**
 * Tính vận tốc rời tay để bóng rơi đúng đích. `clearsNet` cho đường bóng cao dần
 * lên tới khi qua lưới; tắt đi thì cú đánh hỏng có thể rúc lưới. Cú đánh có `deepTo` thì trước khi
 * phải đi chậm lại, bóng được rơi sâu dần về phía đó để giữ nguyên tốc độ.
 */
export function planShot(from: Vector3, shot: Shot, config: BallConfig, netHeight: number, clearsNet = true): Launch {
  const float = shot.float ?? 0;
  /** Bóng rơi ở `point`: thời gian bay đúng theo cú đánh, và vận tốc rời tay nếu bay trong `seconds` giây. */
  const aimAt = ([x, z]: readonly [number, number]) => {
    const to = new Vector3(x, shot.toHeight ?? config.radius, z);
    const spin = getSpin(to.clone().sub(from), shot.topspin, shot.sidespin);
    const isCrossing = clearsNet && to.x * Math.sign(from.x) < -MIN_CROSSING_DEPTH;
    const duration = shot.speed
      ? from.distanceTo(to) / shot.speed
      : getArcDuration(from.y, to.y, shot.apex ?? Math.max(from.y, to.y) + 1, config);
    const launch = (seconds = duration) => {
      const velocity = solveLaunchVelocity(from, to, seconds, config, { spin, float });
      const height = isCrossing ? getNetCrossing(from, velocity, seconds, config, spin, float) : null;
      return { velocity, spin, isClear: height === null || height > netHeight + config.radius + NET_CLEARANCE };
    };
    return { duration, launch };
  };

  let target = aimAt(shot.to);
  let found = target.launch();
  const { deepTo } = shot;
  if (!found.isClear && deepTo && shot.speed) {
    const at = (share: number) => aimAt([lerp(shot.to[0], deepTo[0], share), lerp(shot.to[1], deepTo[1], share)]);
    // Tìm chỗ rơi nông nhất mà ở đúng tốc độ đó bóng vẫn qua lưới; sâu hết mức vẫn không qua thì mới phải đi chậm lại.
    let [near, far] = [0, 1];
    if (at(1).launch().isClear) {
      for (let i = 0; i < 6; i++) {
        const middle = (near + far) / 2;
        if (at(middle).launch().isClear) far = middle;
        else near = middle;
      }
    }
    target = at(far);
    found = target.launch();
  }
  let { duration } = target;
  for (let i = 0; i < 29 && !found.isClear; i++) {
    duration *= 1.05;
    found = target.launch(duration);
  }
  return { position: from.clone(), velocity: found.velocity, spin: found.spin, float };
}
