import {
  BufferGeometry,
  CylinderGeometry,
  Float32BufferAttribute,
  Mesh,
  Quaternion,
  Vector3,
  type Material,
} from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { STAND, STAND_FRONT } from "./dimensions";

export type Point = readonly [x: number, y: number, z: number];
export type Transform = (point: Point) => Point;
/** Độ sáng tại mỗi đỉnh, dùng để nướng sẵn bóng khe (ambient occlusion). */
export type Shade = number | readonly [number, number, number, number];

/** Một ô texture bê tông ứng với 4 m ngoài thực tế. */
const TEXTURE_TILE = 4;
const UP = new Vector3(0, 1, 0);

/**
 * Dựng hình từ các mặt tứ giác trong hệ toạ độ cục bộ rồi đưa về thế giới qua
 * `transform`. Tự lật mặt theo hướng `facing` và tính UV theo mét, nên texture
 * không bị kéo giãn giữa các khối to nhỏ khác nhau.
 */
export class QuadBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly colors: number[] = [];
  private readonly indices: number[] = [];

  constructor(private transform: Transform = (point) => point) {}

  use(transform: Transform) {
    this.transform = transform;
    return this;
  }

  /** Bốn đỉnh đi vòng quanh mặt; `facing` là hướng nhìn thấy được, trong hệ cục bộ. */
  quad(corners: readonly [Point, Point, Point, Point], facing: Point, shade: Shade = 1) {
    const [a, b, c, d] = corners.map((p) => new Vector3(...this.transform(p)));
    const origin = new Vector3(...this.transform([0, 0, 0]));
    const outward = new Vector3(...this.transform(facing)).sub(origin);

    // Tích có hướng của hai đường chéo vẫn đúng khi mặt suy biến thành tam giác.
    const normal = c.clone().sub(a).cross(d.clone().sub(b)).normalize();
    const flipped = normal.dot(outward) < 0;
    if (flipped) normal.negate();

    const tangent = Math.abs(normal.y) > 0.99 ? new Vector3(1, 0, 0) : UP.clone().cross(normal).normalize();
    const bitangent = normal.clone().cross(tangent);
    const base = this.positions.length / 3;

    [a, b, c, d].forEach((p, i) => {
      const value = typeof shade === "number" ? shade : shade[i];
      this.positions.push(p.x, p.y, p.z);
      this.normals.push(normal.x, normal.y, normal.z);
      this.uvs.push(p.dot(tangent) / TEXTURE_TILE, p.dot(bitangent) / TEXTURE_TILE);
      this.colors.push(value, value, value);
    });
    this.indices.push(
      ...(flipped ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]).map((i) => base + i),
    );
    return this;
  }

  /** Khối hộp theo hai góc đối diện. `bottomShade` làm tối chân khối. */
  box([x0, y0, z0]: Point, [x1, y1, z1]: Point, shade = 1, bottomShade = shade) {
    const side: Shade = [bottomShade, bottomShade, shade, shade];
    this.quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], side);
    this.quad([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], [0, 0, -1], side);
    this.quad([[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], [1, 0, 0], side);
    this.quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], side);
    this.quad([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0, 1, 0], shade);
    this.quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], bottomShade);
    return this;
  }

  build() {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(this.uvs, 2));
    geometry.setAttribute("color", new Float32BufferAttribute(this.colors, 3));
    geometry.setIndex(this.indices);
    return geometry;
  }
}

/** Ống tròn nối hai điểm. */
export function tube(from: Point, to: Point, radius: number, segments = 10) {
  const start = new Vector3(...from);
  const direction = new Vector3(...to).sub(start);
  const geometry = new CylinderGeometry(radius, radius, direction.length(), segments);
  const middle = start.clone().addScaledVector(direction, 0.5);
  geometry.applyQuaternion(new Quaternion().setFromUnitVectors(UP, direction.normalize()));
  return geometry.translate(middle.x, middle.y, middle.z);
}

export function merge(geometries: BufferGeometry[]) {
  return mergeGeometries(geometries.map((g) => (g.index ? g.toNonIndexed() : g)));
}

/**
 * Thứ tự vẽ vật đặc, từ gần tới xa: nhân vật và bóng (0) rồi tới đồ đạc trên sân, mặt sàn từ lớp trên
 * xuống lớp dưới, cuối cùng là khán đài, tường và mái. Phần bị che vì thế bị loại ngay ở bước so độ sâu,
 * không tốn công tô màu. Hình vẽ ra không đổi.
 */
export const DRAW_ORDER = { prop: 1, line: 2, court: 3, floor: 4, stand: 5, shell: 6, roof: 7 } as const;

export function createMesh(
  name: string,
  geometry: BufferGeometry,
  material: Material,
  { cast = true, receive = true, order = 0 } = {},
) {
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.castShadow = cast;
  mesh.receiveShadow = receive;
  mesh.renderOrder = order;
  return mesh;
}

const HALF_SPAN_X = STAND_FRONT.x - STAND.cornerInset;
const HALF_SPAN_Z = STAND_FRONT.z - STAND.cornerInset;

/**
 * Bốn cạnh nhà thi đấu dùng chung hệ toạ độ cục bộ [s, y, d]:
 * s chạy dọc cạnh, d là khoảng cách tính từ mép trước khán đài ra phía tường.
 */
export const SIDES = [
  { name: "North", halfSpan: HALF_SPAN_X, outward: [0, 0, -1], toWorld: ([s, y, d]) => [s, y, -(STAND_FRONT.z + d)] },
  { name: "South", halfSpan: HALF_SPAN_X, outward: [0, 0, 1], toWorld: ([s, y, d]) => [s, y, STAND_FRONT.z + d] },
  { name: "East", halfSpan: HALF_SPAN_Z, outward: [1, 0, 0], toWorld: ([s, y, d]) => [STAND_FRONT.x + d, y, s] },
  { name: "West", halfSpan: HALF_SPAN_Z, outward: [-1, 0, 0], toWorld: ([s, y, d]) => [-(STAND_FRONT.x + d), y, s] },
] as const satisfies readonly {
  name: string;
  /** Nửa chiều dài khối khán đài thẳng ở cạnh này. */
  halfSpan: number;
  outward: Point;
  toWorld: Transform;
}[];

export type Side = (typeof SIDES)[number];
