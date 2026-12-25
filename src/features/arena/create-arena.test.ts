import { Box3, Frustum, Matrix4, Texture, Vector3, type DirectionalLight, type InstancedMesh, type Mesh, type Object3D } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { FULL_SHADOW_SIZE, SHADOW_VOLUME } from "./assets/arena-lighting";
import { createArena } from "./create-arena";
import { FLOOR } from "./dimensions";
import { stubCanvas } from "./test-canvas";

beforeAll(stubCanvas);

const build = () => {
  const arena = createArena({ fontFamily: "sans-serif" });
  arena.root.updateMatrixWorld(true);
  return arena;
};
const getMeshes = (root: Object3D) => {
  const meshes: Mesh[] = [];
  root.traverse((object) => {
    if ((object as Mesh).geometry) meshes.push(object as Mesh);
  });
  return meshes;
};
const countTriangles = (mesh: Mesh) => {
  if ((mesh as unknown as { isPoints?: boolean }).isPoints) return 0;
  const { index } = mesh.geometry;
  const instances = (mesh as unknown as InstancedMesh).isInstancedMesh ? (mesh as unknown as InstancedMesh).count : 1;
  return ((index ? index.count : mesh.geometry.getAttribute("position").count) / 3) * instances;
};
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const find = <T extends Object3D = Mesh>(root: Object3D, name: string) => root.getObjectByName(name) as T;

/**
 * Số đo của nhà thi đấu trước khi gộp lưới (40 lệnh vẽ, 21 vật đổ bóng). Gộp chỉ được giảm số lệnh vẽ:
 * số tam giác và khối bao của từng nhóm phải y nguyên. Số đo ứng với sàn 27 × 18 m (vùng tự do 4,5 m).
 */
const BEFORE_MERGING: Record<string, { triangles: number; min: number[]; max: number[] }> = {
  Arena_Structure: { triangles: 7026, min: [-22.25, -0.3, -17.81], max: [22.25, 12, 17.81] },
  Volleyball_Court: { triangles: 66, min: [-13.5, 0, -9], max: [13.5, 0.008, 9] },
  Concrete_Bleachers: { triangles: 2904, min: [-22.25, 0, -17.75], max: [22.25, 4.58, 17.75] },
  Net_System: { triangles: 7432, min: [-0.17, 0, -5.42], max: [0.17, 3.23, 5.42] },
  Referee_Stand: { triangles: 3356, min: [-0.519, 0.01, 5.89], max: [0.639, 2.797, 6.85] },
  Scoreboard: { triangles: 14, min: [-21.9, 5.07, -3.58], max: [-21.69, 9.03, 3.58] },
  Arena_Lighting: { triangles: 7392, min: [-17.01, 9.24, -11.778], max: [17.01, 9.9, 11.778] },
  Arena_Props: { triangles: 2172, min: [-22.19, 0, -17.69], max: [22.19, 9.025, 17.69] },
};
const DRAWS = { Arena_Structure: 8, Volleyball_Court: 3, Concrete_Bleachers: 1, Net_System: 5, Referee_Stand: 1, Scoreboard: 2, Arena_Lighting: 3, Arena_Props: 8 };

describe("lưới của nhà thi đấu sau khi gộp", () => {
  it("từng nhóm giữ nguyên số tam giác và khối bao như trước khi gộp", () => {
    const { root } = build();
    expect(root.children.map(({ name }) => name)).toEqual(Object.keys(BEFORE_MERGING));
    for (const group of root.children) {
      const { triangles, min, max } = BEFORE_MERGING[group.name];
      expect(sum(getMeshes(group).map(countTriangles)), group.name).toBe(triangles);
      const box = new Box3().setFromObject(group, true);
      box.min.toArray().forEach((value, axis) => expect(value, `${group.name} min ${axis}`).toBeCloseTo(min[axis], 2));
      box.max.toArray().forEach((value, axis) => expect(value, `${group.name} max ${axis}`).toBeCloseTo(max[axis], 2));
    }
    expect(sum(getMeshes(root).map(countTriangles))).toBe(30_362);
  });

  it("31 lệnh vẽ thay vì 40, 11 vật đổ bóng thay vì 21", () => {
    const { root } = build();
    expect(Object.fromEntries(root.children.map((group) => [group.name, getMeshes(group).length]))).toEqual(DRAWS);
    expect(getMeshes(root).length).toBe(31);
    const casters = getMeshes(root).filter(({ castShadow }) => castShadow);
    expect(casters.map(({ name }) => name).sort()).toEqual(
      ["Antenna_Red", "Barriers_x-1", "Barriers_x1", "Barriers_z-1", "Barriers_z1", "Bleachers", "Net_Bands", "Net_Cables", "Net_Posts", "Officials_Table", "Stand"].sort(),
    );
    expect(sum(casters.map(countTriangles))).toBe(12_888);
  });

  it("không dùng thêm vật liệu nào: mỗi lưới vẽ bằng một vật liệu dùng chung của nhà thi đấu", () => {
    const { root } = build();
    const materials = new Set(getMeshes(root).map(({ material }) => material));
    expect(materials.size).toBeLessThanOrEqual(20);
    for (const mesh of getMeshes(root)) expect(Array.isArray(mesh.material), mesh.name).toBe(false);
  });

  it("vẽ từ gần sân ra xa: vật trên sân, vạch, sàn, khán đài, rồi mới tới tường và mái", () => {
    const { root } = build();
    const order = (name: string) => find(root, name).renderOrder;
    const opaque = getMeshes(root).filter(({ material }) => !(material as { transparent?: boolean }).transparent);
    for (const mesh of opaque) expect(mesh.renderOrder, mesh.name).toBeGreaterThanOrEqual(1);
    expect(order("Net_Posts")).toBeLessThan(order("Bleachers"));
    expect(order("Stand")).toBeLessThan(order("Bleachers"));
    expect(order("Bleachers")).toBeLessThan(order("Roof_Trusses"));
    expect(order("Roof_Trusses")).toBeLessThanOrEqual(order("Roof_Deck"));
    // Sàn gồm ba lớp chồng lên nhau: vẽ lớp trên trước để lớp dưới không phải tô những điểm bị che.
    const court = find<Object3D>(root, "Volleyball_Court");
    const layers = getMeshes(court).map((mesh) => ({ top: new Box3().setFromObject(mesh).max.y, order: mesh.renderOrder }));
    layers.sort((a, b) => b.top - a.top);
    layers.slice(1).forEach(({ order: next }, i) => expect(next).toBeGreaterThan(layers[i].order));
  });
});

describe("bóng đổ của đèn chính", () => {
  const getFrustum = (key: DirectionalLight) => {
    key.updateMatrixWorld(true);
    key.target.updateMatrixWorld(true);
    key.shadow.updateMatrices(key);
    return new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(key.shadow.camera.projectionMatrix, key.shadow.camera.matrixWorldInverse));
  };

  it("khối chiếu thẳng theo sân, phủ kín sàn đấu, lối đi và tầm tay chắn bóng ở cả bốn góc", () => {
    const { root } = build();
    const key = find<DirectionalLight>(root, "Key_Light");
    const frustum = getFrustum(key);
    const { halfLength, halfWidth, height } = SHADOW_VOLUME;
    expect(halfLength).toBeGreaterThanOrEqual(FLOOR.length / 2);
    expect(halfWidth).toBeGreaterThanOrEqual(FLOOR.width / 2);
    for (const x of [-halfLength, 0, halfLength]) {
      for (const y of [0, height]) {
        for (const z of [-halfWidth, 0, halfWidth]) expect(frustum.containsPoint(new Vector3(x, y, z)), `${x},${y},${z}`).toBe(true);
      }
    }
    // Khối chiếu cũ (30 × 23 m, xoay chéo 40°) bỏ sót hai góc sàn này.
    const [cornerX, cornerZ] = [FLOOR.length / 2, FLOOR.width / 2];
    for (const [x, z] of [[cornerX, -cornerZ], [-cornerX, cornerZ]]) expect(frustum.containsPoint(new Vector3(x, 0, z))).toBe(true);
    // Vừa khít: không phí texel cho khán đài phía sau. Phần dôi ra chỉ là mép nhoè và bề cao của khối khi đèn chiếu xiên.
    const { left, right, top, bottom } = key.shadow.camera;
    expect((right - left) * (top - bottom)).toBeLessThan(halfLength * 2 * halfWidth * 2 * 1.2);
    expect(frustum.containsPoint(new Vector3(halfLength + 3, 0, 0))).toBe(false);
  });

  it("vật nào còn đổ bóng thì đều chạm khối chiếu; vật nằm trọn trong vùng thi đấu thì nằm trọn trong khối chiếu", () => {
    const { root } = build();
    const frustum = getFrustum(find<DirectionalLight>(root, "Key_Light"));
    const point = new Vector3();
    for (const mesh of getMeshes(root).filter(({ castShadow }) => castShadow)) {
      const position = mesh.geometry.getAttribute("position");
      let inside = 0;
      for (let i = 0; i < position.count; i++) {
        if (frustum.containsPoint(point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld))) inside++;
      }
      expect(inside, mesh.name).toBeGreaterThan(0);
      if (mesh.name !== "Bleachers") expect(inside, mesh.name).toBe(position.count);
    }
  });

  it("vật đã thôi đổ bóng (bệ bê tông, lan can cổng, băng rôn) không có đỉnh nào trong khối chiếu", () => {
    const { root } = build();
    const frustum = getFrustum(find<DirectionalLight>(root, "Key_Light"));
    const point = new Vector3();
    for (const name of ["Portal_Rails", "Banners"]) {
      const mesh = find(root, name);
      expect(mesh.castShadow).toBe(false);
      const position = mesh.geometry.getAttribute("position");
      for (let i = 0; i < position.count; i++) {
        expect(frustum.containsPoint(point.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)), name).toBe(false);
      }
    }
    // Bệ bê tông nằm dưới mặt sàn hoặc ngoài khán đài: phần trong khối chiếu đều thấp hơn mặt sàn.
    const base = find(root, "Concrete_Base");
    expect(base.castShadow).toBe(false);
    const position = base.geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).applyMatrix4(base.matrixWorld);
      if (frustum.containsPoint(point)) expect(point.y).toBeLessThanOrEqual(0);
    }
  });

  it("đổi cỡ shadow map giữ nguyên tỉ lệ và bề rộng mép nhoè; cỡ 0 là tắt hẳn", () => {
    const arena = build();
    const key = find<DirectionalLight>(arena.root, "Key_Light");
    expect(arena.shadow).toBe(key.shadow);
    expect(key.castShadow).toBe(true);
    expect(key.shadow.mapSize.toArray()).toEqual([FULL_SHADOW_SIZE, 1536]);
    expect(key.shadow.radius).toBe(5);
    // Texel vuông: tỉ lệ của map khớp tỉ lệ của khối chiếu, và mỗi texel chừng 1,42 cm, vẫn mịn hơn 1,46 cm của khối chiếu chéo cũ.
    const { left, right, top, bottom } = key.shadow.camera;
    expect((right - left) / FULL_SHADOW_SIZE).toBeCloseTo((top - bottom) / 1536, 3);
    expect((right - left) / FULL_SHADOW_SIZE).toBeLessThan(0.0146);

    arena.setShadowMapSize(1024);
    // Chiều ngắn làm tròn lên bội của 16.
    expect(key.shadow.mapSize.toArray()).toEqual([1024, 768]);
    expect(key.shadow.radius).toBe(2.5);
    expect(key.shadow.needsUpdate).toBe(true);

    arena.setShadowMapSize(0);
    expect(key.castShadow).toBe(false);
    arena.setShadowMapSize(FULL_SHADOW_SIZE);
    expect(key.castShadow).toBe(true);
    expect(key.shadow.mapSize.toArray()).toEqual([FULL_SHADOW_SIZE, 1536]);
    expect(key.shadow.radius).toBe(5);
  });

  it("đèn và bóng vẫn như cũ: vị trí, cường độ, độ lệch chống hở bóng", () => {
    const key = find<DirectionalLight>(build().root, "Key_Light");
    expect(key.position.toArray()).toEqual([5, 24, -6]);
    expect(key.intensity).toBe(1.75);
    expect(key.shadow.bias).toBe(-0.0004);
    expect(key.shadow.normalBias).toBe(0.03);
  });
});

describe("lưới và các vật che camera", () => {
  it("bóng tỳ vào thì tấm lưới và băng viền lún theo, ăng-ten đứng yên", () => {
    const arena = build();
    const read = (name: string) => Array.from(find(arena.root, name).geometry.getAttribute("position").array);
    const names = ["Net_Mesh", "Net_Bands", "Antenna_Red"];
    const rest = names.map(read);
    // Tỳ ngay mép trên lưới, sát ăng-ten.
    arena.setNetDent({ x: 0.2, y: 0, z: 4.5 });
    const [mesh, bands, red] = names.map(read);
    const countMoved = (now: number[], before: number[]) => now.filter((value, i) => Math.abs(value - before[i]) > 1e-4).length;
    expect(countMoved(mesh, rest[0])).toBeGreaterThan(0);
    expect(countMoved(bands, rest[1])).toBeGreaterThan(0);
    expect(countMoved(red, rest[2])).toBe(0);
    // Khoanh trắng của ăng-ten vẽ chung lưới với băng viền. Phần nhô lên trên mép lưới (y > 0) chỉ có ăng-ten.
    let stripeVertices = 0;
    for (let i = 0; i < bands.length; i += 3) {
      if (rest[1][i + 1] <= 0.001) continue;
      stripeVertices++;
      expect(bands[i]).toBe(rest[1][i]);
    }
    expect(stripeVertices).toBeGreaterThan(0);

    arena.setNetDent({ x: 0, y: 0, z: 0 });
    names.map(read).forEach((now, i) => expect(countMoved(now, rest[i])).toBe(0));
  });

  it("`updateCutaway` chỉ báo khi một vật đổ bóng vừa ẩn hoặc hiện lại", () => {
    const arena = build();
    const [far, close, above] = [new Vector3(0, 8, 14), new Vector3(0.05, 1.5, 0), new Vector3(0, 30, 14)];
    arena.updateCutaway(far);
    expect(arena.updateCutaway(far)).toBe(false);
    expect(arena.updateCutaway(close)).toBe(true);
    expect(find<Object3D>(arena.root, "Net").visible).toBe(false);
    expect(arena.updateCutaway(close)).toBe(false);
    expect(arena.updateCutaway(far)).toBe(true);
    expect(find<Object3D>(arena.root, "Net").visible).toBe(true);
    // Mái không đổ bóng: ẩn nó đi không cần vẽ lại shadow map.
    expect(find<Object3D>(arena.root, "Roof").visible).toBe(true);
    expect(arena.updateCutaway(above)).toBe(false);
    expect(find<Object3D>(arena.root, "Roof").visible).toBe(false);
    // Hàng rào thì có: camera hạ xuống sau hàng rào làm nó ẩn đi.
    expect(arena.updateCutaway(new Vector3(0, 1, 15))).toBe(true);
    expect(find(arena.root, "Barriers_z1").visible).toBe(false);
  });
});

describe("mức lọc bất đẳng hướng", () => {
  it("áp cho mọi texture bề mặt của nhà thi đấu và chỉ gửi lại GPU những texture thật sự đổi", () => {
    const arena = build();
    const textures = new Set<Texture>();
    // Quầng đèn là điểm luôn quay mặt về camera nên không cần lọc bất đẳng hướng.
    for (const { name, material } of getMeshes(arena.root)) {
      if (name === "Lamp_Glow") continue;
      for (const value of Object.values(material)) if (value instanceof Texture) textures.add(value);
    }
    expect(textures.size).toBeGreaterThan(3);
    for (const texture of textures) expect(texture.anisotropy).toBe(8);

    const versions = () => [...textures].map(({ version }) => version);
    const before = versions();
    arena.setAnisotropy(8);
    expect(versions()).toEqual(before);
    arena.setAnisotropy(2);
    for (const texture of textures) expect(texture.anisotropy).toBe(2);
    versions().forEach((version, i) => expect(version).toBe(before[i] + 1));
  });
});
