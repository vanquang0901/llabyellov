import { Vector3 } from "three";
import { COURT } from "@/features/arena/dimensions";
import type { BallConfig } from "@/features/ball/ball-config";
import type { Launch } from "@/features/ball/ball-simulation";
import { flyThrough, getArcDuration, solveLaunchVelocity } from "@/features/ball/ballistics";
import type { Shot } from "@/features/player/clip-types";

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
 * lên tới khi qua lưới; tắt đi thì cú đánh hỏng có thể rúc lưới.
 */
export function planShot(from: Vector3, shot: Shot, config: BallConfig, netHeight: number, clearsNet = true): Launch {
  const to = new Vector3(shot.to[0], shot.toHeight ?? config.radius, shot.to[1]);
  const spin = getSpin(to.clone().sub(from), shot.topspin, shot.sidespin);
  const options = { spin, float: shot.float ?? 0 };
  let duration = shot.speed
    ? from.distanceTo(to) / shot.speed
    : getArcDuration(from.y, to.y, shot.apex ?? Math.max(from.y, to.y) + 1, config);

  const isCrossing = to.x * Math.sign(from.x) < -MIN_CROSSING_DEPTH;
  let velocity = new Vector3();
  for (let i = 0; i < 30; i++) {
    velocity = solveLaunchVelocity(from, to, duration, config, options);
    if (!clearsNet || !isCrossing) break;
    const height = getNetCrossing(from, velocity, duration, config, spin, options.float);
    if (height === null || height > netHeight + config.radius + NET_CLEARANCE) break;
    duration *= 1.05;
  }
  return { position: from.clone(), velocity, ...options };
}
