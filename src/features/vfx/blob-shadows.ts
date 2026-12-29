import { DoubleSide, MathUtils, ShaderMaterial } from "three";
import { KEY_LIGHT_POSITION } from "@/features/arena/assets/arena-lighting";
import { BALL_CONFIG } from "@/features/ball/ball-config";
import type { VfxFrame } from "./events";
import { createQuadPool } from "./quad-pool";

/** Nằm trên vạch sân (0,008) để vạch dưới chân cũng tối đi, dưới bụi và vết chạm (0,01). Mét. */
const HEIGHT = 0.009;
/** Hai đội 6 người và quả bóng. */
const CAPACITY = 13;
/** Vật cao thêm một mét thì bóng lệch đi chừng này mét, đúng hướng bóng đổ thật của đèn chính. */
const [lightX, lightY, lightZ] = KEY_LIGHT_POSITION;
const SLOPE = { x: -lightX / lightY, z: -lightZ / lightY };

/** `fade` là độ cao (mét) mà bóng nhạt hết mức; `spread` là bóng to thêm bao nhiêu lần ở độ cao đó. */
const ACTOR = { radius: 0.42, opacity: 0.4, fade: 1.2, faintest: 0.45, spread: 0.3, lean: 0.5 };
const BALL = { radius: 0.14, opacity: 0.42, fade: 7, faintest: 0.25, spread: 1.2 };
/** Bàn chân đặt phẳng thì cổ chân cao chừng này, mét. */
const ANKLE_HEIGHT = 0.08;

const vertexShader = /* glsl */ `
attribute vec3 aSpot;
attribute float aAlpha;
varying vec2 vPoint;
varying float vAlpha;

void main() {
  vPoint = position.xy * 2.0;
  vAlpha = aAlpha;
  vec2 offset = vPoint * aSpot.z;
  gl_Position = projectionMatrix * viewMatrix * vec4(aSpot.x + offset.x, ${HEIGHT}, aSpot.y + offset.y, 1.0);
}
`;

const fragmentShader = /* glsl */ `
varying vec2 vPoint;
varying float vAlpha;

void main() {
  gl_FragColor = vec4(0.0, 0.0, 0.0, vAlpha * (1.0 - smoothstep(0.25, 1.0, length(vPoint))));
}
`;

/**
 * Bóng tròn mờ dưới chân người và dưới quả bóng, dùng khi cài đặt đồ hoạ tắt bóng đổ thật. Cả thảy một
 * lệnh vẽ, không cần shadow map. Vật càng cao thì bóng càng nhạt, càng to và càng lệch theo hướng đèn.
 */
export function createBlobShadows() {
  const pool = createQuadPool({
    name: "Vfx_Blob_Shadows",
    capacity: CAPACITY,
    attributes: { aSpot: 3, aAlpha: 1 },
    state: {},
    material: new ShaderMaterial({ vertexShader, fragmentShader, side: DoubleSide, transparent: true, depthWrite: false }),
  });
  // Vẽ trước lưới và mọi dấu khác trên sàn.
  pool.mesh.renderOrder = -2;
  const { aSpot, aAlpha } = pool.data;

  const add = (x: number, z: number, lift: number, style: typeof BALL, lean = 0) => {
    const i = pool.claim();
    const rise = Math.min(1, lift / style.fade);
    aSpot[i * 3] = x + SLOPE.x * (lift + lean);
    aSpot[i * 3 + 1] = z + SLOPE.z * (lift + lean);
    aSpot[i * 3 + 2] = style.radius * (1 + style.spread * rise);
    aAlpha[i] = style.opacity * MathUtils.lerp(1, style.faintest, rise);
  };

  return {
    mesh: pool.mesh,
    /** Gọi mỗi khung hình sau khi xương và bóng đã ở đúng chỗ. */
    update({ actors, ball }: VfxFrame) {
      pool.clear();
      for (let i = 0; i < actors.length && i < CAPACITY - 1; i++) {
        const { hips, leftFoot, rightFoot } = actors[i].bones;
        // Người đang nằm (lao cứu bóng) thì hông mới là chỗ thấp nhất.
        const lift = Math.max(0, Math.min(leftFoot.y, rightFoot.y, hips.y) - ANKLE_HEIGHT);
        add(hips.x, hips.z, lift, ACTOR, ACTOR.lean);
      }
      add(ball.position.x, ball.position.z, Math.max(0, ball.position.y - BALL_CONFIG.radius), BALL);
      pool.upload();
    },
    dispose: pool.dispose,
  };
}
