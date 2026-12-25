import { DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, type ShaderMaterial } from "three";

/** Tên mảng và số thành phần của mỗi phần tử. */
type Layout = Record<string, number>;
type Columns<L extends Layout> = { [Name in keyof L]: Float32Array };

type QuadPoolOptions<A extends Layout, S extends Layout> = {
  name: string;
  capacity: number;
  /** Gửi lên GPU, mỗi tấm một phần tử. */
  attributes: A;
  /** Chỉ dùng để mô phỏng. */
  state: S;
  material: ShaderMaterial;
};

/**
 * Phần kho dành cho hiệu ứng phụ (bước chân, luồng khí). Mười hai người cùng chạy cũng chỉ
 * lấp tới đây, phần còn lại luôn chờ sẵn cho cú đập, cú chắn và cú lao người.
 */
const MINOR_SHARE = 0.6;

/**
 * Kho tấm chữ nhật cấp phát một lần và vẽ chung một lệnh. Tấm đang sống luôn dồn
 * về đầu mảng nên chỉ phải gửi lên GPU đúng phần đang dùng.
 */
export function createQuadPool<A extends Layout, S extends Layout>({ name, capacity, attributes, state, material }: QuadPoolOptions<A, S>) {
  const columns: { array: Float32Array; size: number }[] = [];
  const allocate = <L extends Layout>(layout: L) =>
    Object.fromEntries(
      Object.entries(layout).map(([key, size]) => {
        const array = new Float32Array(capacity * size);
        columns.push({ array, size });
        return [key, array];
      }),
    ) as Columns<L>;
  const shown = allocate(attributes);
  const data = { ...shown, ...allocate(state) };

  const quad = new PlaneGeometry(1, 1);
  const geometry = new InstancedBufferGeometry();
  geometry.setIndex(quad.index);
  geometry.setAttribute("position", quad.getAttribute("position"));
  geometry.instanceCount = 0;
  const uploads = Object.entries(shown).map(([key, array]) => {
    const attribute = new InstancedBufferAttribute(array, attributes[key]).setUsage(DynamicDrawUsage);
    geometry.setAttribute(key, attribute);
    return { attribute, range: { start: 0, count: 0 } };
  });

  // Luôn để hiện dù chưa có tấm nào: shader được dịch ngay khung hình đầu, không khựng ở cú chạm đầu tiên.
  const mesh = new Mesh(geometry, material);
  mesh.name = name;
  mesh.frustumCulled = false;

  let count = 0;
  let cursor = 0;
  return {
    mesh,
    data,
    get count() {
      return count;
    },
    /** Chỗ cho một tấm mới, -1 nếu không còn. Kho đầy thì lần lượt ghi đè tấm cũ, riêng hiệu ứng phụ phải nhường. */
    claim(isMinor = false) {
      if (capacity === 0 || (isMinor && count >= capacity * MINOR_SHARE)) return -1;
      if (count < capacity) return count++;
      cursor = (cursor + 1) % capacity;
      return cursor;
    },
    /** Tấm cuối được dời vào chỗ trống, nên vòng lặp có xoá phải chạy ngược từ cuối. */
    remove(index: number) {
      count--;
      for (const { array, size } of columns) array.copyWithin(index * size, count * size, (count + 1) * size);
    },
    upload() {
      geometry.instanceCount = count;
      if (count === 0) return;
      for (const { attribute, range } of uploads) {
        range.count = count * attribute.itemSize;
        // Gán lại đúng một khoảng thay vì addUpdateRange, để không tạo object mới mỗi khung hình.
        attribute.updateRanges[0] = range;
        attribute.needsUpdate = true;
      }
    },
    clear() {
      count = 0;
      geometry.instanceCount = 0;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
