import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute, Vector3 } from "three";
import type { Vec3 } from "./pose";
import { SKIN_BONE_NAMES, type SkinBoneName } from "./skeleton";

export type Weights = [bone: SkinBoneName, weight: number][];
/** `row` là hàng của đỉnh trong lưới, cho các dải tóc chia trọng số theo chiều dài. */
export type WeightRule = (point: Vector3, row: number) => Weights;
export type Uv = readonly [number, number];
/**
 * UV của một đỉnh khi nó thuộc ô (`band` dọc thân ống, `segment` quanh ống).
 * Hai ô kề nhau trả UV khác nhau thì đỉnh chung được nhân đôi, nhờ vậy mỗi ô
 * lấy đúng một màu trong bảng màu và đường may của áo không bị nhoè.
 */
export type Surface = (point: Vector3, band: number, segment: number) => Uv;
/** Một lát cắt elip: tâm và hai bán trục. `back` co giãn nửa phía âm của `v`. */
export type Ring = { center: Vec3; u: Vec3; v: Vec3; back?: number };

type GridOptions = {
  /** Cột cuối nối vòng về cột đầu. */
  closed?: boolean;
  /** Đỉnh chụp kín hai đầu. */
  start?: Vector3;
  end?: Vector3;
  /** Một điểm nằm phía trong, cho mảnh hở không tự suy ra được mặt ngoài. */
  inside?: Vector3;
};

const BONE_INDEX = new Map(SKIN_BONE_NAMES.map((name, i) => [name, i]));

/** Gom mọi bộ phận của nhân vật thành một lưới có trọng số xương, vẽ bằng một draw call. */
export class SkinBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly skinIndices: number[] = [];
  private readonly skinWeights: number[] = [];
  private readonly indices: number[] = [];

  get triangles() {
    return this.indices.length / 3;
  }

  /** Lưới điểm tuỳ ý: `rows[hàng][cột]`. Mọi hình khác đều dựng trên hàm này. */
  grid(rows: Vector3[][], surface: Surface, weigh: WeightRule, { closed = true, start, end, inside }: GridOptions = {}) {
    const columns = rows[0].length;
    const points = [...rows.flat(), ...(start ? [start] : []), ...(end ? [end] : [])];
    const startIndex = start ? rows.length * columns : -1;
    const endIndex = end ? points.length - 1 : -1;
    const spans = closed ? columns : columns - 1;
    const at = (row: number, column: number) => row * columns + (column % columns);

    const triangles: [a: number, b: number, c: number, band: number, segment: number][] = [];
    for (let r = 0; r < rows.length - 1; r++) {
      for (let i = 0; i < spans; i++) {
        const [a, b, c, d] = [at(r, i), at(r, i + 1), at(r + 1, i + 1), at(r + 1, i)];
        triangles.push([a, b, c, r, i], [a, c, d, r, i]);
      }
    }
    const lastBand = Math.max(0, rows.length - 2);
    for (let i = 0; i < spans; i++) {
      if (start) triangles.push([startIndex, at(0, i + 1), at(0, i), 0, i]);
      if (end) triangles.push([endIndex, at(rows.length - 1, i), at(rows.length - 1, i + 1), lastBand, i]);
    }

    const faces = triangles.map(([a, b, c]) => points[b].clone().sub(points[a]).cross(points[c].clone().sub(points[a])));
    // Chiều quấn phụ thuộc hướng đi của các lát cắt nên phải tự kiểm tra.
    let outward = 0;
    if (inside) {
      triangles.forEach(([a], i) => (outward += faces[i].dot(points[a].clone().sub(inside))));
    } else {
      const centre = (row: Vector3[]) => row.reduce((sum, point) => sum.add(point), new Vector3()).divideScalar(row.length);
      const first = centre(rows[0]);
      const axis = (end ?? centre(rows[rows.length - 1])).clone().sub(start ?? first);
      const turn = new Vector3();
      for (let i = 0; i < columns; i++) turn.add(rows[0][i].clone().sub(first).cross(rows[0][(i + 1) % columns].clone().sub(first)));
      outward = turn.dot(axis);
    }
    const isFlipped = outward < 0;

    const normals = points.map(() => new Vector3());
    triangles.forEach(([a, b, c], i) => {
      for (const index of [a, b, c]) normals[index].add(faces[i]);
    });
    for (const normal of normals) normal.normalize().multiplyScalar(isFlipped ? -1 : 1);

    const weights = points.map((point, index) => {
      const row = index === startIndex ? 0 : Math.min(rows.length - 1, Math.floor(index / columns));
      const list = weigh(point, row).filter(([, weight]) => weight > 0.001).sort((a, b) => b[1] - a[1]).slice(0, 4);
      const total = list.reduce((sum, [, weight]) => sum + weight, 0);
      return list.map(([bone, weight]): [number, number] => [BONE_INDEX.get(bone)!, weight / total]);
    });

    const emitted = new Map<string, number>();
    const emit = (index: number, band: number, segment: number) => {
      const [u, v] = surface(points[index], band, segment);
      const key = `${index}:${u}:${v}`;
      let vertex = emitted.get(key);
      if (vertex === undefined) {
        vertex = this.positions.length / 3;
        emitted.set(key, vertex);
        this.positions.push(...points[index].toArray());
        this.normals.push(...normals[index].toArray());
        this.uvs.push(u, v);
        for (let k = 0; k < 4; k++) {
          this.skinIndices.push(weights[index][k]?.[0] ?? 0);
          this.skinWeights.push(weights[index][k]?.[1] ?? 0);
        }
      }
      return vertex;
    };
    for (const [a, b, c, band, segment] of triangles) {
      const corners = isFlipped ? [a, c, b] : [a, b, c];
      this.indices.push(...corners.map((index) => emit(index, band, segment)));
    }
    return this;
  }

  /** Ống đi qua các lát cắt elip; `start`/`end` là đỉnh bo tròn hai đầu. */
  loft(rings: Ring[], surface: Surface, weigh: WeightRule, segments: number, caps: { start?: Vec3; end?: Vec3 } = {}) {
    const rows = rings.map(({ center, u, v, back = 1 }) => {
      const [c, a, b] = [new Vector3(...center), new Vector3(...u), new Vector3(...v)];
      return Array.from({ length: segments }, (_, i) => {
        const angle = (i / segments) * Math.PI * 2;
        const sin = Math.sin(angle);
        return c.clone().addScaledVector(a, Math.cos(angle)).addScaledVector(b, sin < 0 ? sin * back : sin);
      });
    });
    return this.grid(rows, surface, weigh, {
      start: caps.start && new Vector3(...caps.start),
      end: caps.end && new Vector3(...caps.end),
    });
  }

  /** Khối bầu dục theo ba trục `x`, `y`, `z` (mặc định là trục toạ độ), hai cực nằm trên trục `y`. */
  ball(center: Vec3, radius: Vec3, surface: Surface, weigh: WeightRule, segments = 10, stacks = 6, axes: [Vec3, Vec3, Vec3] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
    const [x, y, z] = axes.map((axis, i) => new Vector3(...axis).normalize().multiplyScalar(radius[i]));
    const origin = new Vector3(...center);
    const along = (amount: number) => origin.clone().addScaledVector(y, amount);
    const rings = Array.from({ length: stacks - 1 }, (_, i): Ring => {
      const angle = ((i + 1) / stacks) * Math.PI;
      const scale = Math.sin(angle);
      return { center: along(-Math.cos(angle)).toArray(), u: x.clone().multiplyScalar(scale).toArray(), v: z.clone().multiplyScalar(scale).toArray() };
    });
    return this.loft(rings, surface, weigh, segments, { start: along(-1).toArray(), end: along(1).toArray() });
  }

  build() {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(this.uvs, 2));
    geometry.setAttribute("skinIndex", new Uint16BufferAttribute(this.skinIndices, 4));
    geometry.setAttribute("skinWeight", new Float32BufferAttribute(this.skinWeights, 4));
    geometry.setIndex(this.indices);
    return geometry;
  }
}
