import type { Vector3 } from "three";
import { COURT } from "@/features/arena/dimensions";
import { FIXED_STEP, isInBounds, type BallSimulation, type Launch } from "@/features/ball/ball-simulation";
import type { Surface } from "@/features/ball/colliders";

export type Landing = { point: Vector3; inBounds: boolean };

const HORIZON = 4;

/** Chạm cột, ăng-ten, hàng rào hay khán đài là bóng hỏng, dù sau đó có dội ngược vào sân. */
export const isOutside = (surface: Surface) => surface !== "floor" && surface !== "net" && surface !== "player";

/** Bóng qua mặt phẳng lưới ở ngoài cọc giới hạn là lỗi, dù sau đó rơi trong sân. `z` là chỗ bóng cắt lưới. */
export const isOutsideAntenna = (z: number) => Math.abs(z) > COURT.width / 2;

/**
 * Đường bóng sắp tới cho đến lần chạm sàn đầu tiên; phần tử thứ i là vị trí sau
 * i + 1 bước vật lý. Bóng đã nảy là bóng chết nên phần sau đó không được tính.
 */
export function predictFlight(ball: BallSimulation, seconds = HORIZON): { path: Vector3[]; landing: Landing | null } {
  const path: Vector3[] = [];
  if (ball.hasLanded) return { path, landing: null };
  const copy = ball.fork();
  let landing: Landing | null = null;
  let isOut = false;
  // Lấy đúng điểm va chạm: cuối bước vật lý thì bóng có thể đã nảy khỏi sàn.
  copy.onContact = ({ surface, point }) => {
    isOut ||= isOutside(surface);
    if (surface === "floor") landing ??= { point: point.clone().setY(0), inBounds: !isOut && isInBounds(point) };
  };
  for (let i = 0; i < seconds / FIXED_STEP && !landing; i++) {
    copy.step();
    if (!landing) path.push(copy.position.clone());
  }
  return { path, landing };
}

/** Đường bóng của một cú đánh chưa xảy ra, tính bằng đúng phép mô phỏng của bóng thật. */
export function predictLaunch(ball: BallSimulation, launch: Launch) {
  const copy = ball.fork();
  copy.launch(launch);
  return predictFlight(copy);
}

/** Đường bóng kể cả khi đang nảy hoặc lăn, chỉ dùng để chạy tới nhặt bóng. */
export function predictRoll(ball: BallSimulation, seconds = 3): Vector3[] {
  const copy = ball.fork();
  return Array.from({ length: Math.round(seconds / FIXED_STEP) }, () => {
    copy.step();
    return copy.position.clone();
  });
}
