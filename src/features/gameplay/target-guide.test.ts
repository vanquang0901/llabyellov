import { InstancedBufferGeometry, Mesh, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import type { TargetState } from "./play-state";
import { createTargetGuide, cutDashes, MAX_DASHES } from "./target-guide";

/** Cú đập nhanh dần đều rồi chậm lại: các điểm cách nhau rất không đều. */
const createPath = (length: number, points = 300) =>
  Array.from({ length: points }, (_, i) => new Vector3(4 - length * (i / (points - 1)) ** 2, 3, 0));

const createPreview = (over: Partial<NonNullable<TargetState["preview"]>> = {}) => ({
  path: createPath(10), landing: { x: -6, z: 1 }, inBounds: true, radius: 0.6, power: 0.5, ...over,
});
const createTarget = (over: Partial<TargetState> = {}): TargetState => ({ target: { x: -6, z: 0 }, isClamped: false, preview: null, ...over });

function cut(path: readonly Vector3[], spacing: number, offset: number) {
  const [from, to, distances] = [new Float32Array(MAX_DASHES * 3), new Float32Array(MAX_DASHES * 3), new Float32Array(MAX_DASHES)];
  const count = cutDashes(path, spacing, offset, from, to, distances);
  return Array.from({ length: count }, (_, i) => ({
    from: new Vector3().fromArray(from, i * 3), to: new Vector3().fromArray(to, i * 3), distance: distances[i],
  }));
}

describe("cắt đường bóng thành nét đứt", () => {
  it("nét dài bằng nhau và cách đều nhau dù bóng lúc nhanh lúc chậm", () => {
    // Nét đầu và nét cuối có thể bị cắt ở hai đầu đường.
    const middle = cut(createPath(10), 0.5, 0.3).slice(1, -1);
    expect(middle.length).toBeGreaterThan(15);
    middle.forEach(({ from, to }, i) => {
      expect(from.distanceTo(to)).toBeCloseTo(0.3, 3);
      if (i > 0) expect(from.distanceTo(middle[i - 1].from)).toBeCloseTo(0.5, 3);
    });
  });

  it("không vẽ gì ngoài hai đầu đường bóng, ở mọi thời điểm trôi", () => {
    for (let offset = 0; offset < 1; offset += 0.05) {
      const dashes = cut(createPath(7), 0.42, offset);
      for (const { from, to } of dashes) {
        expect(from.x).toBeLessThanOrEqual(4.0001);
        expect(to.x).toBeGreaterThanOrEqual(-3.0001);
        expect(to.x).toBeLessThan(from.x);
      }
      expect(dashes[0].from.x).toBeGreaterThan(4 - 0.42);
      expect(dashes.at(-1)!.to.x).toBeLessThan(-3 + 0.42);
    }
  });

  it("đường rất dài thì giãn nét ra chứ không cụt giữa chừng", () => {
    const dashes = cut(createPath(80), 0.42, 0.5);
    expect(dashes.length).toBeLessThanOrEqual(MAX_DASHES);
    expect(dashes.at(-1)!.distance).toBeGreaterThan(77);
  });

  it("đường chưa có, chỉ một điểm hoặc các điểm trùng nhau thì không có nét nào", () => {
    const still = new Vector3(1, 2, 3);
    expect(cut([], 0.4, 0)).toEqual([]);
    expect(cut([still], 0.4, 0)).toEqual([]);
    expect(cut([still, still.clone(), still.clone()], 0.4, 0)).toEqual([]);
    const doubled = cut(createPath(5).flatMap((point) => [point, point.clone()]), 0.4, 0.2);
    expect(doubled.every(({ from, to }) => Number.isFinite(from.lengthSq() + to.lengthSq()))).toBe(true);
  });
});

describe("hiện và ẩn phần ngắm", () => {
  const camera = new PerspectiveCamera();
  camera.position.set(17.4, 7.6, 0);

  function createShown(...states: (TargetState | null)[]) {
    const guide = createTargetGuide();
    for (const state of states) guide.show(state, camera, 1 / 60);
    const meshes = guide.group.children.filter((child) => child instanceof Mesh);
    const getCount = (name: string) => (meshes.find((mesh) => mesh.name === name)!.geometry as InstancedBufferGeometry).instanceCount;
    const floor = meshes.find(({ name }) => name === "Target_Floor")!.geometry;
    return {
      meshes,
      marks: getCount("Target_Floor"),
      dashes: getCount("Target_Path"),
      /** Mã hình của từng dấu trên sàn. */
      shapes: Array.from({ length: getCount("Target_Floor") }, (_, i) => floor.getAttribute("aShape").getX(i)),
      colors: Array.from({ length: getCount("Target_Floor") }, (_, i) => [0, 1, 2].map((k) => floor.getAttribute("aColor").getComponent(i, k))),
      center: Array.from({ length: getCount("Target_Floor") }, (_, i) => [floor.getAttribute("aSpot").getX(i), floor.getAttribute("aSpot").getY(i)]),
      radius: floor.getAttribute("aShape").getZ(0),
      /** Nửa cạnh của tấm vẽ dấu đầu tiên, mét. */
      size: floor.getAttribute("aSpot").getZ(0),
    };
  }

  it("ngoài pha bóng thì không vẽ gì, bình thường chỉ có vòng ngắm, lấy lực mới có đường bóng", () => {
    expect(createShown(null)).toMatchObject({ marks: 0, dashes: 0 });
    expect(createShown(createTarget())).toMatchObject({ marks: 1, dashes: 0, center: [[-6, 0]] });
    const charging = createShown(createTarget({ preview: createPreview() }));
    expect(charging.dashes).toBeGreaterThan(8);
    expect(charging.center).toEqual([[-6, 1], [-6, 0]]);
    expect(charging.radius).toBeCloseTo(0.6);
  });

  it("cú chắn không có vòng sai số: bán kính 0 vẫn vẽ đủ đường bóng và điểm rơi", () => {
    const plain = createShown(createTarget());
    const block = createShown(createTarget({ preview: createPreview({ radius: 0 }) }));
    expect(block.dashes).toBeGreaterThan(8);
    expect(block.center).toEqual([[-6, 1], [-6, 0]]);
    expect(block.radius).toBe(0);
    // Dấu điểm rơi to đúng bằng một dấu không có vòng, không phình ra theo bán kính.
    expect(block.size).toBeCloseTo(createShown(createTarget({ target: { x: -6, z: 1 } })).size);
    expect(plain.radius).toBe(0);
  });

  it("bán kính âm hoặc không phải số thì coi như không có vòng, dấu điểm rơi vẫn còn", () => {
    for (const radius of [-1, Number.NaN]) {
      const shown = createShown(createTarget({ preview: createPreview({ radius }) }));
      expect(shown.radius).toBe(0);
      expect(shown.size).toBeGreaterThan(0.5);
      expect(shown.dashes).toBeGreaterThan(8);
    }
  });

  it("đánh xong hoặc hết pha bóng thì không sót lại nét nào của lần trước", () => {
    const charging = createTarget({ preview: createPreview() });
    expect(createShown(charging, createTarget())).toMatchObject({ marks: 1, dashes: 0 });
    expect(createShown(charging, null)).toMatchObject({ marks: 0, dashes: 0 });
  });

  it("ngắm ra ngoài vùng được phép và bóng rơi ngoài sân đều đổi cả hình lẫn màu", () => {
    const normal = createShown(createTarget({ preview: createPreview() }));
    const clamped = createShown(createTarget({ isClamped: true, preview: createPreview() }));
    const out = createShown(createTarget({ preview: createPreview({ inBounds: false }) }));
    expect(new Set([...normal.shapes, clamped.shapes[1], out.shapes[0]]).size).toBe(4);
    expect(clamped.colors[1]).not.toEqual(normal.colors[1]);
    expect(out.colors[0]).not.toEqual(normal.colors[0]);
  });

  it("nhiều nhất bốn lệnh vẽ và không ghi đè chiều sâu lên bóng hay cầu thủ", () => {
    const { meshes } = createShown(createTarget({ preview: createPreview() }));
    expect(meshes.length).toBeLessThanOrEqual(4);
    for (const { material, castShadow } of meshes) {
      expect(material).toMatchObject({ depthWrite: false, toneMapped: false, transparent: true });
      expect(castShadow).toBe(false);
    }
  });
});
