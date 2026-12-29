import { ShaderMaterial, Vector3 } from "three";
import { BALL_CONFIG } from "@/features/ball/ball-config";
import { createPulsePool, type PulseSpec } from "./pulse-pool";

export type FlashLimits = {
  /**
   * Lùi ra xa camera hơn điểm chạm một chút, mét: lúc vừa chạm, quả bóng (bán kính
   * 0,105) che mất phần giữa, chớp chỉ còn loé quanh viền.
   */
  setback: number;
  /** Trần độ đậm của mọi chớp và vòng, 0–1. */
  maxOpacity: number;
};

/** Hình của tấm chớp, gửi vào shader qua `aSize.w`. */
const SHAPE = { glow: 0, ring: 1, burst: 2 };
/** Giữ sáng gần hết đời rồi mới tắt: chớp chỉ dài vài khung hình, tan ngay từ đầu thì mắt không kịp thấy. */
const holdThenFade = (progress: number) => 1 - progress ** 2;

const vertexShader = /* glsl */ `
attribute vec3 aCenter;
attribute vec4 aSize;
attribute vec4 aColor;
uniform float uSetback;
uniform vec3 uBall;
varying vec3 vView;
varying vec3 vBall;
varying vec2 vPoint;
varying vec4 vColor;
varying float vProgress;
varying float vShape;
varying float vTurn;
varying float vHeight;

void main() {
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 back = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
  vec3 world = aCenter + (right * position.x + up * position.y) * aSize.y - back * uSetback;
  vPoint = position.xy * 2.0;
  vColor = aColor;
  vProgress = aSize.z;
  vShape = aSize.w;
  vTurn = fract(dot(aCenter, vec3(3.7, 5.3, 7.9)));
  vHeight = world.y / (0.5 * aSize.y);
  vec4 view = viewMatrix * vec4(world, 1.0);
  vView = view.xyz;
  vBall = (viewMatrix * vec4(uBall, 1.0)).xyz;
  gl_Position = projectionMatrix * view;
}
`;

// Chùm tia là các nét ngắn chạy từ trong ra ngoài rồi mảnh dần. Mỗi nét dài, dày và lệch một kiểu, khuyết hẳn
// một nét: tám nét đều tăm tắp trông như hình vẽ mặt trời chứ không phải cú va chạm.
// Bóng đang bay ra xa camera thì đã ở sau tấm chớp: khoét đúng hình tròn của bóng để không phủ lên nó.
const fragmentShader = /* glsl */ `
uniform float uMaxOpacity;
uniform float uBallRadius;
varying vec3 vView;
varying vec3 vBall;
varying vec2 vPoint;
varying vec4 vColor;
varying float vProgress;
varying float vShape;
varying float vTurn;
varying float vHeight;

const float TURN = 6.2831853;
const float SLOTS = 9.0;

float getSpokes(float r) {
  float turn = fract(atan(vPoint.y, vPoint.x) / TURN + vTurn) * SLOTS;
  float slot = floor(turn);
  float size = 0.65 + 0.35 * sin(slot * 2.4);
  float across = abs(fract(turn) - 0.5 - 0.22 * sin(slot * 4.1)) / SLOTS * TURN * r;
  float thickness = mix(0.08, 0.03, vProgress) * size;
  float inner = mix(0.36, 0.78, vProgress) * mix(0.8, 1.0, size);
  float outer = mix(0.8, 1.0, vProgress) * mix(0.75, 1.0, size);
  float along = smoothstep(inner - 0.1, inner + 0.08, r) * (1.0 - smoothstep(outer - 0.25, outer, r));
  return step(0.5, slot) * (1.0 - smoothstep(0.3 * thickness, thickness, across)) * along;
}

void main() {
  float r = length(vPoint);
  float glow = clamp(1.0 - r * r, 0.0, 1.0);
  float width = mix(0.18, 0.06, vProgress);
  float band = clamp(1.0 - abs(r - 1.0 + width) / width, 0.0, 1.0);
  float shape = vShape < 0.5 ? glow * glow : vShape < 1.5 ? band * band : getSpokes(r);
  float density = shape * smoothstep(0.0, 0.4, vHeight);
  float ballDepth = dot(vBall, normalize(vView));
  float gap = sqrt(max(0.0, dot(vBall, vBall) - ballDepth * ballDepth));
  float clear = ballDepth > length(vView) ? smoothstep(0.9, 1.15, gap / uBallRadius) : 1.0;
  gl_FragColor = vec4(vColor.rgb, min(vColor.a * density, uMaxOpacity) * clear);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Chớp mềm, vòng mảnh và chùm tia ngắn hướng về camera tại điểm va chạm, vẽ chung một lệnh. */
export function createImpactFlash({ capacity, setback, maxOpacity }: FlashLimits & { capacity: number }) {
  const ball = new Vector3();
  const material = new ShaderMaterial({
    uniforms: {
      uSetback: { value: setback },
      uMaxOpacity: { value: maxOpacity },
      uBall: { value: ball },
      uBallRadius: { value: BALL_CONFIG.radius },
    },
    vertexShader,
    fragmentShader,
    // Trộn thường chứ không cộng sáng: vàng cộng lên nền xanh thành trắng, mất nghĩa của màu.
    transparent: true,
    depthWrite: false,
  });
  const pulses = createPulsePool({ name: "Vfx_Impact_Flash", capacity, material, envelope: holdThenFade });
  pulses.mesh.renderOrder = 3;
  return {
    mesh: pulses.mesh,
    get activeCount() {
      return pulses.activeCount;
    },
    addFlash(spec: PulseSpec) {
      pulses.add(spec, SHAPE.glow);
    },
    addRing(spec: PulseSpec) {
      pulses.add(spec, SHAPE.ring);
    },
    addBurst(spec: PulseSpec) {
      pulses.add(spec, SHAPE.burst);
    },
    update(delta: number, ballPosition: Vector3) {
      ball.copy(ballPosition);
      pulses.update(delta);
    },
    clear: pulses.clear,
    dispose: pulses.dispose,
  };
}

export type ImpactFlash = ReturnType<typeof createImpactFlash>;
