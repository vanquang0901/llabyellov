import { NormalBlending, ShaderMaterial, Vector3, type Blending, type Camera, type Color } from "three";
import { seededRandom } from "@/features/arena/textures";
import { createBallClearance, type ClearanceOptions } from "./ball-clearance";
import { createQuadPool } from "./quad-pool";
import { createSprite, type SpriteKind } from "./sprites";

export type ParticleStyle = {
  /** Mỗi hạt lấy ngẫu nhiên một màu. */
  colors: readonly Color[];
  /** Độ đậm lúc rõ nhất, 0–1. */
  opacity: number;
  /** Giây. */
  life: number;
  /** Phần đời giữ nguyên độ đậm trước khi bắt đầu tan, từ 0 tới dưới 1. */
  hold: number;
  /** Kích thước lúc sinh ra, mét. */
  size: number;
  /** Lúc tan thì lớn thêm bao nhiêu lần kích thước ban đầu. */
  growth: number;
  /** Nhân với 9,81 m/s². */
  gravity: number;
  /** Sức cản không khí, 1/s. */
  drag: number;
  /** Tốc độ xoay tối đa trong mặt phẳng nhìn, rad/s. */
  spin: number;
  /** Tốc độ lật của tờ giấy, rad/s; bỏ trống thì không lật. */
  tumble?: number;
  /** Bán kính rải quanh điểm sinh theo mặt ngang, mét. */
  radius: number;
  /** Vận tốc toả ra xa điểm sinh theo mặt ngang, m/s. */
  outward: number;
  /** Vận tốc ngẫu nhiên theo mọi hướng, m/s. */
  jitter: number;
};

export type EmitSpec = {
  /** Phải là object cố định: phần lẻ của `count` được cộng dồn riêng theo từng style. */
  style: ParticleStyle;
  /** Được phép lẻ. */
  count: number;
  position: Vector3;
  /** Vận tốc chung của cả cụm, m/s. */
  velocity?: Vector3;
  /** Nhân với kích thước, vùng rải và tốc độ toả, mặc định 1. */
  scale?: number;
  /** Nhân với độ đậm, mặc định 1. */
  strength?: number;
  /** Hiệu ứng phụ, bỏ qua khi kho gần đầy. */
  isMinor?: boolean;
};

type ParticlesOptions = { capacity: number; texture: SpriteKind; clearance: ClearanceOptions; blending?: Blending };

const GRAVITY = 9.81;
const STILL = new Vector3();
/** Phần đời đầu tiên dùng để hiện dần. */
const ATTACK = 0.1;
/** Giấy lật tới đâu lượn sang bên tới đó, m/s. */
const FLUTTER = 0.4;
/**
 * Hạt rơi tới sàn chỉ nảy nhẹ rồi nằm lại. `maxRest` (mét) là luỹ thừa của 2 để Float32Array
 * giữ đúng giá trị, nếu không hạt đang nằm sẽ bị coi là vừa chạm sàn ở mọi khung hình.
 */
const FLOOR = { maxRest: 1 / 32, bounce: 0.2, grip: 0.4 };
/** Phần giữa của hình hạt đủ đặc để che bóng, tính theo kích thước. */
const DENSE_RADIUS = 0.3;

// `aShape` gồm kích thước, góc xoay và góc lật. Nửa trên của hạt sáng hơn vì đèn nhà thi đấu rọi từ trên xuống.
const vertexShader = /* glsl */ `
attribute vec3 aCenter;
attribute vec3 aShape;
attribute vec4 aColor;
varying vec2 vUv;
varying vec4 vColor;
varying float vHeight;

void main() {
  float flip = cos(aShape.z);
  vec2 corner = position.xy * vec2(1.0, max(0.2, abs(flip)));
  float c = cos(aShape.y);
  float s = sin(aShape.y);
  corner = vec2(c * corner.x - s * corner.y, s * corner.x + c * corner.y);
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 world = aCenter + (right * corner.x + up * corner.y) * aShape.x;
  float shade = (0.8 + 0.2 * flip) * (0.93 + 0.14 * corner.y);
  vUv = position.xy + 0.5;
  vColor = vec4(aColor.rgb * shade, aColor.a);
  vHeight = world.y / (0.5 * aShape.x);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

// Hạt tan dần khi sát sàn, tránh vệt cắt thẳng ở chỗ nó xuyên mặt sàn.
const fragmentShader = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv;
varying vec4 vColor;
varying float vHeight;

void main() {
  float alpha = texture2D(uMap, vUv).r * vColor.a * smoothstep(0.0, 0.6, vHeight);
  gl_FragColor = vec4(vColor.rgb, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Bụi, vụn và giấy: các tấm nhỏ luôn quay mặt về camera, vẽ chung một lệnh. */
export function createParticles({ capacity, texture, clearance: options, blending = NormalBlending }: ParticlesOptions) {
  const sprite = createSprite(texture);
  const material = new ShaderMaterial({
    uniforms: { uMap: { value: sprite } },
    vertexShader,
    fragmentShader,
    blending,
    transparent: true,
    depthWrite: false,
  });
  const pool = createQuadPool({
    name: `Vfx_Particles_${texture}`,
    capacity,
    material,
    attributes: { aCenter: 3, aShape: 3, aColor: 4 },
    state: { velocity: 3, age: 1, life: 1, size: 1, growth: 1, opacity: 1, hold: 1, gravity: 1, drag: 1, turn: 1, spin: 1, flip: 1, tumble: 1 },
  });
  pool.mesh.renderOrder = 2;
  const { aCenter, aShape, aColor, velocity, age, life, size, growth, opacity, hold, gravity, drag, turn, spin, flip, tumble } = pool.data;

  const clearance = createBallClearance(options);
  const random = seededRandom(23);
  const between = (min: number, max: number) => min + random() * (max - min);
  let remainders = new WeakMap<ParticleStyle, number>();

  /** Cộng dồn phần lẻ: 0,4 hạt mỗi lần thì đúng 2 lần trong 5 lần có hạt, không cần xúc xắc. */
  const takeWhole = (style: ParticleStyle, count: number) => {
    const owed = (remainders.get(style) ?? 0.5) + count;
    const whole = Math.floor(owed);
    remainders.set(style, owed - whole);
    return whole;
  };

  /** Hạt to thì tâm cũng chỉ cách sàn tối đa `maxRest`: bụi là đà sát đất. */
  const getRestHeight = (i: number) => Math.min(FLOOR.maxRest, size[i] / 2);

  const move = (i: number, delta: number) => {
    const x = i * 3;
    const y = x + 1;
    const z = x + 2;
    const slow = Math.exp(-drag[i] * delta);
    velocity[x] *= slow;
    velocity[y] = (velocity[y] - GRAVITY * gravity[i] * delta) * slow;
    velocity[z] *= slow;
    turn[i] += spin[i] * delta;
    flip[i] += tumble[i] * delta;
    const sway = tumble[i] === 0 ? 0 : Math.sin(flip[i]) * FLUTTER;
    aCenter[x] += (velocity[x] + sway) * delta;
    aCenter[y] += velocity[y] * delta;
    aCenter[z] += velocity[z] * delta;

    const rest = getRestHeight(i);
    if (aCenter[y] >= rest) return;
    aCenter[y] = rest;
    velocity[x] *= FLOOR.grip;
    velocity[y] *= -FLOOR.bounce;
    velocity[z] *= FLOOR.grip;
    spin[i] = 0;
    tumble[i] = 0;
  };

  const paint = (i: number) => {
    const progress = age[i] / life[i];
    const current = size[i] * (1 + growth[i] * progress * (2 - progress));
    aShape[i * 3] = current;
    aShape[i * 3 + 1] = turn[i];
    aShape[i * 3 + 2] = flip[i];
    const visible = clearance.fade(aCenter[i * 3], aCenter[i * 3 + 1], aCenter[i * 3 + 2], current * DENSE_RADIUS);
    const envelope = Math.min(1, progress / ATTACK) * Math.min(1, (1 - progress) / (1 - hold[i])) ** 1.5;
    aColor[i * 4 + 3] = opacity[i] * envelope * visible;
  };

  return {
    mesh: pool.mesh,
    get activeCount() {
      return pool.count;
    },
    /** `share` nhân với số hạt, gồm mức chất lượng và khoảng cách tới camera. Trả về số hạt vừa sinh ra. */
    emit({ style, count, position, velocity: drift = STILL, scale = 1, strength = 1, isMinor }: EmitSpec, share = 1) {
      const whole = takeWhole(style, count * share);
      for (let n = 0; n < whole; n++) {
        const i = pool.claim(isMinor);
        if (i < 0) return n;
        const x = i * 3;
        const y = x + 1;
        const z = x + 2;
        // Chia đều góc để vài hạt cũng toả ra đủ mọi phía.
        const angle = ((n + random()) / whole) * Math.PI * 2;
        const dx = Math.cos(angle);
        const dz = Math.sin(angle);
        size[i] = style.size * scale * between(0.75, 1.25);
        const reach = style.radius * scale * Math.sqrt(random());
        const push = style.outward * scale * between(0.5, 1);
        aCenter[x] = position.x + dx * reach;
        aCenter[y] = Math.max(position.y, getRestHeight(i));
        aCenter[z] = position.z + dz * reach;
        velocity[x] = drift.x + dx * push + between(-1, 1) * style.jitter;
        velocity[y] = drift.y + between(-1, 1) * style.jitter;
        velocity[z] = drift.z + dz * push + between(-1, 1) * style.jitter;
        turn[i] = random() * Math.PI * 2;
        flip[i] = style.tumble ? random() * Math.PI * 2 : 0;
        style.colors[Math.floor(random() * style.colors.length)].toArray(aColor, i * 4);
        age[i] = 0;
        life[i] = style.life * between(0.7, 1.3);
        growth[i] = style.growth;
        opacity[i] = style.opacity * strength;
        hold[i] = style.hold;
        gravity[i] = style.gravity;
        drag[i] = style.drag;
        spin[i] = style.spin * between(-1, 1);
        tumble[i] = (style.tumble ?? 0) * between(0.6, 1.4);
      }
      return whole;
    },
    update(delta: number, camera: Camera, ballPosition: Vector3) {
      clearance.aim(camera, ballPosition);
      for (let i = pool.count - 1; i >= 0; i--) {
        age[i] += delta;
        if (age[i] >= life[i]) {
          pool.remove(i);
          continue;
        }
        if (delta > 0) move(i, delta);
        paint(i);
      }
      pool.upload();
    },
    clear() {
      pool.clear();
      remainders = new WeakMap();
    },
    dispose() {
      pool.dispose();
      sprite.dispose();
    },
  };
}

export type Particles = ReturnType<typeof createParticles>;
