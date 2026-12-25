import { MathUtils, Vector3, type Camera } from "three";

/** Mờ hẳn khi khoảng hở tới tâm bóng dưới `inner`, rõ hẳn khi trên `outer` (mét). */
export type ClearanceOptions = { inner: number; outer: number };

/** Làm mờ những gì sát bóng hoặc chắn giữa camera và bóng, để lúc nào cũng nhìn rõ bóng. */
export function createBallClearance({ inner, outer }: ClearanceOptions) {
  const eye = new Vector3();
  const ball = new Vector3();
  const forward = new Vector3();
  let distance = 0;
  return {
    aim(camera: Camera, ballPosition: Vector3) {
      eye.copy(camera.position);
      ball.copy(ballPosition);
      forward.subVectors(ball, eye);
      distance = forward.length();
      forward.normalize();
    },
    /** Hệ số độ đậm 0–1 của một đốm tròn bán kính `radius`. */
    fade(x: number, y: number, z: number, radius: number) {
      const dx = x - eye.x;
      const dy = y - eye.y;
      const dz = z - eye.z;
      const depth = dx * forward.x + dy * forward.y + dz * forward.z;
      // Đốm gần camera hơn bóng được chiếu ra ngang bóng: khoảng hở đo được chính là khoảng hở mắt nhìn thấy.
      const zoom = depth > 0 ? Math.max(1, distance / depth) : 1;
      const gx = eye.x + dx * zoom - ball.x;
      const gy = eye.y + dy * zoom - ball.y;
      const gz = eye.z + dz * zoom - ball.z;
      return MathUtils.smoothstep(Math.sqrt(gx * gx + gy * gy + gz * gz) - radius * zoom, inner, outer);
    },
  };
}
