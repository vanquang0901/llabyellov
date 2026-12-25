import { MathUtils, type Color, type ShaderMaterial, type Vector3 } from "three";
import { createQuadPool } from "./quad-pool";

/** Hình dạng của một nhịp loé hoặc vệt sàn: lớn nhanh lúc đầu rồi chậm lại. */
export type PulseStyle = {
  color: Color;
  /** Độ đậm lúc rõ nhất, 0–1. */
  opacity: number;
  /** Giây. */
  life: number;
  /** Bề ngang lúc hiện và lúc tan, mét. */
  size: readonly [from: number, to: number];
};

export type PulseSpec = {
  style: PulseStyle;
  position: Vector3;
  /** Nhân với kích thước, mặc định 1. */
  scale?: number;
  /** Nhân với độ đậm, mặc định 1. */
  strength?: number;
  /** Thay cho màu của `style`. */
  color?: Color;
  /** Hướng nằm ngang của vệt; bỏ trống khi hình tròn. */
  direction?: Vector3;
  /** Chiều dài theo `direction`, mét; bỏ trống thì bằng bề ngang. */
  length?: number;
  /** Hiệu ứng phụ, bỏ qua khi kho gần đầy. */
  isMinor?: boolean;
};

type PulsePoolOptions = {
  name: string;
  capacity: number;
  material: ShaderMaterial;
  /** Độ đậm 0–1 theo tiến độ 0–1; mặc định rõ nhất lúc mới hiện rồi tan. */
  envelope?: (progress: number) => number;
};

const fadeOut = (progress: number) => (1 - progress) ** 1.5;

/**
 * Phần chung của vệt sàn và chớp va chạm. Shader nhận `aCenter`, `aTurn` (cos, sin của hướng),
 * `aColor` và `aSize` (dài, ngang, tiến độ 0–1, số riêng `variant` của từng nhịp).
 */
export function createPulsePool({ name, capacity, material, envelope = fadeOut }: PulsePoolOptions) {
  const pool = createQuadPool({
    name,
    capacity,
    material,
    attributes: { aCenter: 3, aSize: 4, aTurn: 2, aColor: 4 },
    state: { age: 1, life: 1, from: 1, to: 1, length: 1, opacity: 1 },
  });
  const { aCenter, aSize, aTurn, aColor, age, life, from, to, length: fixedLength, opacity } = pool.data;

  const paint = (i: number) => {
    const progress = age[i] / life[i];
    const size = MathUtils.lerp(from[i], to[i], 1 - (1 - progress) ** 3);
    aSize[i * 4] = fixedLength[i] || size;
    aSize[i * 4 + 1] = size;
    aSize[i * 4 + 2] = progress;
    aColor[i * 4 + 3] = opacity[i] * envelope(progress);
  };

  return {
    mesh: pool.mesh,
    get activeCount() {
      return pool.count;
    },
    add({ style, position, scale = 1, strength = 1, color = style.color, direction, length = 0, isMinor }: PulseSpec, variant: number) {
      const i = pool.claim(isMinor);
      if (i < 0) return;
      position.toArray(aCenter, i * 3);
      color.toArray(aColor, i * 4);
      const heading = direction ? Math.atan2(direction.z, direction.x) : 0;
      aTurn[i * 2] = Math.cos(heading);
      aTurn[i * 2 + 1] = Math.sin(heading);
      aSize[i * 4 + 3] = variant;
      age[i] = 0;
      life[i] = style.life;
      from[i] = style.size[0] * scale;
      to[i] = style.size[1] * scale;
      fixedLength[i] = length;
      opacity[i] = style.opacity * strength;
    },
    /** Vẽ trước rồi mới cộng tuổi, để chớp ngắn hơn một khung hình vẫn hiện được một lần. */
    update(delta: number) {
      for (let i = pool.count - 1; i >= 0; i--) {
        // Tạm dừng thì giữ nguyên hình đã vẽ, kể cả nhịp vừa hết đời ở khung hình trước.
        if (delta === 0 && age[i] > 0) continue;
        if (age[i] >= life[i]) {
          pool.remove(i);
          continue;
        }
        paint(i);
        age[i] += delta;
      }
      pool.upload();
    },
    clear: pool.clear,
    dispose: pool.dispose,
  };
}
