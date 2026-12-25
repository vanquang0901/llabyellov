import { Vector3 } from "three";
import type { BallConfig } from "./ball-config";
import { FIXED_STEP, getAirAcceleration, type BallBody } from "./ball-simulation";

export type FlightOptions = { spin?: Vector3; float?: number };

const acceleration = new Vector3();

/** Bay thử trong không khí, bỏ qua va chạm. `visit` trả về true để dừng sớm. */
export function flyThrough(
  from: Vector3,
  velocity: Vector3,
  duration: number,
  config: BallConfig,
  { spin, float = 0 }: FlightOptions = {},
  visit?: (position: Vector3, time: number, velocity: Vector3) => boolean | void,
) {
  const body: BallBody = {
    position: from.clone(),
    velocity: velocity.clone(),
    spin: spin?.clone() ?? new Vector3(),
    float,
    floatTime: 0,
  };
  for (let time = 0; time < duration - 1e-9; ) {
    const dt = Math.min(FIXED_STEP, duration - time);
    body.spin.multiplyScalar(Math.exp(-config.angularDrag * dt));
    if (float > 0) body.floatTime += dt;
    getAirAcceleration(body, config, acceleration);
    body.position.addScaledVector(body.velocity, dt).addScaledVector(acceleration, 0.5 * dt * dt);
    body.velocity.addScaledVector(acceleration, dt);
    time += dt;
    if (visit?.(body.position, time, body.velocity)) break;
  }
  return body;
}

/** Vận tốc để bóng đi từ `from` tới đúng `to` sau `duration` giây, đã tính cản và xoay. */
export function solveLaunchVelocity(from: Vector3, to: Vector3, duration: number, config: BallConfig, options?: FlightOptions) {
  const velocity = to.clone().sub(from).divideScalar(duration);
  velocity.y += 0.5 * config.gravity * config.gravityScale * duration;
  for (let i = 0; i < 10; i++) {
    const { position } = flyThrough(from, velocity, duration, config, options);
    const error = position.sub(to);
    if (error.lengthSq() < 1e-6) break;
    velocity.addScaledVector(error, -1 / duration);
  }
  return velocity;
}

/** Thời gian bay của đường bóng có đỉnh cao `apex` mét. */
export function getArcDuration(fromY: number, toY: number, apex: number, { gravity, gravityScale }: BallConfig) {
  const g = gravity * gravityScale;
  const top = Math.max(apex, fromY + 0.05, toY + 0.05);
  return Math.sqrt((2 * (top - fromY)) / g) + Math.sqrt((2 * (top - toY)) / g);
}
