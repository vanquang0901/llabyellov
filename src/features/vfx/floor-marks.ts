import { DoubleSide, ShaderMaterial } from "three";
import { seededRandom } from "@/features/arena/textures";
import { createPulsePool, type PulseSpec } from "./pulse-pool";

/** Nằm giữa vạch sân (0,008) và dấu điểm rơi (0,012), mét. */
const HEIGHT = 0.01;

/** Hàm GLSL trả độ đặc tại `vPoint` (-1 tới 1, trục x dọc theo hướng của vệt). */
const SHAPES = {
  ring: /* glsl */ `
    float width = mix(0.2, 0.05, vProgress);
    float d = length(vPoint) - (0.95 - width);
    float band = clamp(1.0 - (d > 0.0 ? d / width : -d / (2.5 * width)), 0.0, 1.0);
    return band * band * (0.65 + 0.35 * grain(vPoint * 7.0 + vSeed));
  `,
  smudge: /* glsl */ `
    float r = length(vPoint);
    float blob = 1.0 - smoothstep(0.2, 0.85, r + 0.5 * (grain(vPoint * 3.0 + vSeed) - 0.5));
    return blob * (1.0 - smoothstep(0.75, 1.0, r)) * (0.55 + 0.45 * grain(vPoint * 10.0 + vSeed));
  `,
  skid: /* glsl */ `
    float streaks = smoothstep(0.3, 0.85, grain(vec2(vPoint.x * 1.5, vPoint.y * 7.0) + vSeed));
    return streaks * (1.0 - vPoint.y * vPoint.y) * (1.0 - smoothstep(0.4, 1.0, abs(vPoint.x)));
  `,
  sweep: /* glsl */ `
    float d = (vPoint.x - mix(-1.0, 1.0, vProgress)) / 0.35;
    return exp(-d * d) * (1.0 - vPoint.y * vPoint.y) * (1.0 - smoothstep(0.6, 1.0, abs(vPoint.x)));
  `,
};
/** Dải sáng đậm nhất đúng lúc lướt qua giữa quãng đường, không hiện ra hay tắt đi đột ngột. */
const swell = (progress: number) => Math.sin(Math.PI * progress);

/** Vòng xung kích, vết chạm, vệt trượt, và dải sáng lướt dọc theo hướng. */
export type FloorMarkKind = keyof typeof SHAPES;

const vertexShader = /* glsl */ `
attribute vec3 aCenter;
attribute vec4 aSize;
attribute vec2 aTurn;
attribute vec4 aColor;
varying vec2 vPoint;
varying vec4 vColor;
varying float vProgress;
varying float vSeed;

void main() {
  vec2 local = position.xy * aSize.xy;
  vec2 turned = vec2(aTurn.x * local.x - aTurn.y * local.y, aTurn.y * local.x + aTurn.x * local.y);
  vPoint = position.xy * 2.0;
  vColor = aColor;
  vProgress = aSize.z;
  vSeed = aSize.w;
  gl_Position = projectionMatrix * viewMatrix * vec4(aCenter.x + turned.x, ${HEIGHT}, aCenter.z + turned.y, 1.0);
}
`;

const createFragmentShader = (kind: FloorMarkKind) => /* glsl */ `
varying vec2 vPoint;
varying vec4 vColor;
varying float vProgress;
varying float vSeed;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float grain(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float top = mix(hash(cell), hash(cell + vec2(1.0, 0.0)), f.x);
  float bottom = mix(hash(cell + vec2(0.0, 1.0)), hash(cell + vec2(1.0, 1.0)), f.x);
  return mix(top, bottom, f.y);
}

float getDensity() {
  ${SHAPES[kind]}
}

void main() {
  gl_FragColor = vec4(vColor.rgb, vColor.a * getDensity());
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Vệt phẳng trên sàn, mỗi loại một lệnh vẽ. `position` là tâm vệt, độ cao bị bỏ qua. */
export function createFloorMarks({ kind, capacity }: { kind: FloorMarkKind; capacity: number }) {
  const material = new ShaderMaterial({
    vertexShader,
    fragmentShader: createFragmentShader(kind),
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
  });
  const pulses = createPulsePool({ name: `Vfx_Floor_${kind}`, capacity, material, envelope: kind === "sweep" ? swell : undefined });
  // Vẽ trước lưới và dấu điểm rơi để không đè lên chúng.
  pulses.mesh.renderOrder = -1;
  const random = seededRandom(41);
  return {
    mesh: pulses.mesh,
    get activeCount() {
      return pulses.activeCount;
    },
    add(spec: PulseSpec) {
      pulses.add(spec, random() * 50);
    },
    update: pulses.update,
    clear: pulses.clear,
    dispose: pulses.dispose,
  };
}

export type FloorMarks = ReturnType<typeof createFloorMarks>;
