import { DataTexture, LinearFilter, LinearMipmapLinearFilter, MathUtils, RedFormat } from "three";
import { seededRandom } from "@/features/arena/textures";

/** Độ đặc tại một điểm, toạ độ chạy từ -1 tới 1. */
type Shape = (x: number, y: number) => number;
type Lobe = { x: number; y: number; radius: number; weight: number };

const { clamp } = MathUtils;
const SIZE = 64;

/** Cụm bụi: vài múi lớn làm thân, nhiều múi nhỏ làm viền lổn nhổn. */
function createPuff(): Shape {
  const random = seededRandom(11);
  const scatter = (count: number, reach: number, radius: number, weight: number): Lobe[] =>
    Array.from({ length: count }, () => {
      const angle = random() * Math.PI * 2;
      const distance = reach * Math.sqrt(random());
      return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance, radius: radius * (0.7 + random() * 0.6), weight };
    });
  const lobes = [...scatter(7, 0.4, 0.34, 0.45), ...scatter(18, 0.68, 0.15, 0.4)];
  return (x, y) => {
    const density = lobes.reduce((sum, lobe) => sum + lobe.weight * Math.exp(-((x - lobe.x) ** 2 + (y - lobe.y) ** 2) / lobe.radius ** 2), 0);
    return (1 - Math.exp(-density)) * clamp((1 - Math.hypot(x, y)) * 2.5, 0, 1);
  };
}

const chip: Shape = (x, y) => {
  const angle = Math.atan2(y, x);
  const edge = 0.62 + 0.18 * Math.sin(angle * 3 + 1) + 0.1 * Math.sin(angle * 5);
  return (edge - Math.hypot(x, y)) * 5;
};

const paper: Shape = (x, y) => Math.min(0.92 - Math.abs(x), 0.56 - Math.abs(y)) * 14;

const SHAPES = { dust: createPuff, grain: () => chip, paper: () => paper } satisfies Record<string, () => Shape>;
export type SpriteKind = keyof typeof SHAPES;

/** Ảnh một kênh chứa độ đặc của hạt, dựng bằng số nên chạy được cả khi không có DOM. */
export function createSprite(kind: SpriteKind) {
  const shape = SHAPES[kind]();
  const data = new Uint8Array(SIZE * SIZE);
  for (let i = 0; i < data.length; i++) {
    const x = (((i % SIZE) + 0.5) / SIZE) * 2 - 1;
    const y = ((Math.floor(i / SIZE) + 0.5) / SIZE) * 2 - 1;
    data[i] = Math.round(clamp(shape(x, y), 0, 1) * 255);
  }
  const texture = new DataTexture(data, SIZE, SIZE, RedFormat);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
