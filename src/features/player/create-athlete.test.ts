import { MathUtils, Quaternion, Scene, Vector3, type BufferGeometry, type MeshStandardMaterial, type SkinnedMesh } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { seededRandom } from "@/lib/random";
import { ATLAS_SIZE, getPalette, layoutAtlas, swatchUv } from "./athlete-atlas";
import { getClip } from "./clips";
import { createAthlete, createAthleteAssets, type Athlete, type AthleteAssets, type AthleteOptions } from "./create-athlete";
import { HEAD } from "./face";
import { AWAY_KIT, BODY_TYPES, DEFAULT_LOOKS, HAIR_STYLES, HOME_KIT, type BodyType, type HairId } from "./look";
import { BONE_NAMES, HAIR_BONE_NAMES, HAIR_REST, REST_POSITIONS, SKIN_BONE_NAMES, type Side } from "./skeleton";
import { createPoseSolver, getContactPoint } from "./solve-pose";

const STYLES = BODY_TYPES.flatMap((body) => HAIR_STYLES[body].map(({ id }) => [body, id] as [BodyType, HairId]));
const options = (overrides: Partial<AthleteOptions> = {}): AthleteOptions => ({ look: DEFAULT_LOOKS.male, kit: HOME_KIT, number: 7, fontFamily: "sans-serif", ...overrides });
const getMesh = ({ root }: Athlete) => root.children.find((child) => (child as SkinnedMesh).isSkinnedMesh) as SkinnedMesh;
const countTriangles = (geometry: BufferGeometry) => geometry.getIndex()!.count / 3;

/** Node không có canvas: thay bằng bản giả chỉ đếm lệnh vẽ. */
const painted = { fills: 0, texts: [] as string[] };
let assets: AthleteAssets;

beforeEach(() => {
  painted.fills = 0;
  painted.texts = [];
  const context = {
    beginPath() {}, moveTo() {}, lineTo() {},
    fill: () => void painted.fills++,
    fillText: (text: string) => void painted.texts.push(text),
  };
  vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => context }) });
  assets = createAthleteAssets();
});

afterEach(() => {
  assets.dispose();
  vi.unstubAllGlobals();
});

describe("hình học nhân vật", () => {
  it.each(STYLES)("%s %s nằm trong ngân sách tam giác ở cả hai mức chi tiết", (body, hair) => {
    const [near, far] = [assets.getGeometry(body, hair, "near"), assets.getGeometry(body, hair, "far")];
    expect(countTriangles(near)).toBeLessThanOrEqual(9000);
    expect(countTriangles(near)).toBeGreaterThan(5000);
    expect(countTriangles(far)).toBeLessThanOrEqual(3500);
    expect(countTriangles(far)).toBeLessThan(countTriangles(near) / 2.5);
  });

  it.each(STYLES)("%s %s: mọi đỉnh bám vào xương có thật với trọng số đã chuẩn hoá", (body, hair) => {
    for (const detail of ["near", "far"] as const) {
      const geometry = assets.getGeometry(body, hair, detail);
      const [index, weight, uv, position] = ["skinIndex", "skinWeight", "uv", "position"].map((name) => geometry.getAttribute(name));
      expect(position.count).toBeGreaterThan(0);
      for (let i = 0; i < position.count; i++) {
        let total = 0;
        for (let k = 0; k < 4; k++) {
          const share = weight.getComponent(i, k);
          expect(share).toBeGreaterThanOrEqual(0);
          expect(index.getComponent(i, k)).toBeLessThan(SKIN_BONE_NAMES.length);
          total += share;
        }
        expect(total).toBeCloseTo(1, 4);
        expect(uv.getX(i)).toBeGreaterThanOrEqual(0);
        expect(uv.getX(i)).toBeLessThanOrEqual(1);
        expect(uv.getY(i)).toBeGreaterThanOrEqual(0);
        expect(uv.getY(i)).toBeLessThanOrEqual(1);
        expect(Number.isFinite(position.getX(i) + position.getY(i) + position.getZ(i))).toBe(true);
      }
    }
  });

  it("kiểu tóc chỉ dùng xương tóc khi tóc cần đung đưa", () => {
    const usesHairBones = (body: BodyType, hair: HairId) => {
      const index = assets.getGeometry(body, hair, "near").getAttribute("skinIndex");
      const weight = assets.getGeometry(body, hair, "near").getAttribute("skinWeight");
      const used = new Set<string>();
      for (let i = 0; i < index.count; i++) for (let k = 0; k < 4; k++) if (weight.getComponent(i, k) > 0) used.add(SKIN_BONE_NAMES[index.getComponent(i, k)]);
      return HAIR_BONE_NAMES.filter((name) => used.has(name));
    };
    expect(usesHairBones("male", "crew")).toEqual([]);
    expect(usesHairBones("male", "messy")).toEqual(["hairFringe"]);
    expect(usesHairBones("female", "ponytail")).toEqual(HAIR_BONE_NAMES);
  });

  it("bàn tay, cẳng tay và bàn chân nằm đúng chỗ gameplay tính điểm chạm", () => {
    for (const body of BODY_TYPES) {
      const position = assets.getGeometry(body, DEFAULT_LOOKS[body].hair, "near").getAttribute("position");
      const points = Array.from({ length: position.count }, (_, i) => new Vector3().fromBufferAttribute(position, i));
      const wrist = REST_POSITIONS.leftHand;
      // Mặt lòng bàn tay (phía dưới ở tư thế gốc) cách trục bàn tay chừng 1,5 cm tại tâm lòng bàn tay.
      const palm = points.filter((p) => Math.abs(p.x - (wrist.x + 0.085)) < 0.025 && Math.abs(p.z) < 0.025 && Math.abs(p.y - wrist.y) < 0.03);
      const surface = wrist.y - Math.min(...palm.map((p) => p.y));
      expect(surface).toBeGreaterThan(0.012);
      expect(surface).toBeLessThan(0.021);
      // Ngón tay vươn tới quá tâm ngón (15 cm từ cổ tay) nhưng không dài quá 19 cm.
      const reach = Math.max(...points.filter((p) => Math.abs(p.y - wrist.y) < 0.03 && Math.abs(p.z) < 0.06).map((p) => p.x)) - wrist.x;
      expect(reach).toBeGreaterThan(0.155);
      expect(reach).toBeLessThan(0.19);
      // Cẳng tay tại điểm đệm bóng (72% từ khuỷu tới cổ tay) dày 3 tới 4 cm mỗi bên.
      const forearmAt = MathUtils.lerp(REST_POSITIONS.leftLowerArm.x, wrist.x, 0.72);
      const forearm = points.filter((p) => Math.abs(p.x - forearmAt) < 0.03 && Math.hypot(p.y - wrist.y, p.z) < 0.06);
      const radius = Math.max(...forearm.map((p) => Math.hypot(p.y - wrist.y, p.z)));
      expect(radius).toBeGreaterThan(0.026);
      expect(radius).toBeLessThan(0.04);
      // Đế giày chạm sàn, không lún xuống dưới.
      const lowest = Math.min(...points.map((p) => p.y));
      expect(lowest).toBeGreaterThanOrEqual(0);
      expect(lowest).toBeLessThan(0.004);
    }
  });
});

describe("createAthlete", () => {
  it("vẽ bằng một draw call với một texture không quá 512 px", () => {
    const athlete = createAthlete(assets, options());
    const meshes: SkinnedMesh[] = [];
    athlete.root.traverse((child) => (child as SkinnedMesh).isMesh && meshes.push(child as SkinnedMesh));
    expect(meshes).toHaveLength(1);
    expect(ATLAS_SIZE).toBeLessThanOrEqual(512);
    const material = meshes[0].material as MeshStandardMaterial;
    expect(material.map).not.toBeNull();
    expect(meshes[0].skeleton.bones.map(({ name }) => name)).toEqual(SKIN_BONE_NAMES);
    expect(Object.keys(athlete.bones)).toEqual(BONE_NAMES);
    athlete.dispose();
  });

  it("cùng dáng người và kiểu tóc thì dùng chung hình học, dù khác màu và số áo", () => {
    const first = createAthlete(assets, options());
    const second = createAthlete(assets, options({ kit: AWAY_KIT, number: 12, look: { ...DEFAULT_LOOKS.male, skin: "#77492f", hairColor: "#d9d4cf", shoes: "#1fa36a" } }));
    const other = createAthlete(assets, options({ look: DEFAULT_LOOKS.female }));
    expect(getMesh(second).geometry).toBe(getMesh(first).geometry);
    expect(getMesh(other).geometry).not.toBe(getMesh(first).geometry);
    expect((getMesh(second).material as MeshStandardMaterial).map).not.toBe((getMesh(first).material as MeshStandardMaterial).map);
    for (const athlete of [first, second, other]) athlete.dispose();
  });

  it("setDetail đổi sang lưới xa dùng chung và đổi lại được, setShadow bật tắt đổ bóng", () => {
    const [first, second] = [createAthlete(assets, options()), createAthlete(assets, options({ number: 3 }))];
    const near = getMesh(first).geometry;
    first.setDetail("far");
    second.setDetail("far");
    expect(getMesh(first).geometry).toBe(assets.getGeometry("male", "messy", "far"));
    expect(getMesh(second).geometry).toBe(getMesh(first).geometry);
    expect(countTriangles(getMesh(first).geometry)).toBeLessThanOrEqual(3500);
    first.setDetail("near");
    expect(getMesh(first).geometry).toBe(near);

    expect(getMesh(first).castShadow).toBe(true);
    first.setShadow(false);
    expect(getMesh(first).castShadow).toBe(false);
    first.setShadow(true);
    expect(getMesh(first).castShadow).toBe(true);
    for (const athlete of [first, second]) athlete.dispose();
  });

  it("dispose trả hết tài nguyên riêng, kho hình học chỉ giải phóng khi chính nó dispose", () => {
    const scene = new Scene();
    const athlete = createAthlete(assets, options());
    scene.add(athlete.root);
    athlete.setDetail("far");
    const mesh = getMesh(athlete);
    const material = mesh.material as MeshStandardMaterial;
    const geometries = [assets.getGeometry("male", "messy", "near"), assets.getGeometry("male", "messy", "far")];
    const disposed = new Set<unknown>();
    for (const resource of [material, material.map!, ...geometries]) resource.addEventListener("dispose", () => disposed.add(resource));

    athlete.dispose();
    expect(athlete.root.parent).toBeNull();
    expect(disposed.has(material)).toBe(true);
    expect(disposed.has(material.map)).toBe(true);
    expect(mesh.skeleton.boneTexture).toBeNull();
    expect(geometries.some((geometry) => disposed.has(geometry))).toBe(false);

    assets.dispose();
    expect(geometries.every((geometry) => disposed.has(geometry))).toBe(true);
    // Kho dùng lại được sau khi dọn: dựng lưới mới chứ không trả lưới đã huỷ.
    expect(geometries).not.toContain(assets.getGeometry("male", "messy", "near"));
  });
});

describe("texture của từng người", () => {
  it("đổi màu hay số áo chỉ đổi hình vẽ, không đụng tới hình học", () => {
    const base = { look: DEFAULT_LOOKS.female, kit: AWAY_KIT, number: 4 };
    const colors = (shapes: ReturnType<typeof layoutAtlas>) => new Set(shapes.map(({ color }) => color));
    const plain = layoutAtlas(base);
    expect(colors(plain)).toContain(AWAY_KIT.jersey);
    expect(colors(plain)).toContain(DEFAULT_LOOKS.female.skin);

    const recolored = layoutAtlas({ ...base, kit: { jersey: "#1fa36a", shorts: "#167a50" }, look: { ...base.look, skin: "#77492f", hairColor: "#1f1a1c", shoes: "#8d4bd1" } });
    for (const color of ["#1fa36a", "#167a50", "#77492f", "#1f1a1c", "#8d4bd1"]) expect(colors(recolored)).toContain(color);
    expect(colors(recolored)).not.toContain(AWAY_KIT.jersey);
    expect(recolored).toHaveLength(plain.length);

    const texts = (shapes: ReturnType<typeof layoutAtlas>) => shapes.flatMap((shape) => ("text" in shape ? [shape.text] : []));
    expect(texts(plain)).toEqual(["4", "4"]);
    expect(texts(layoutAtlas({ ...base, number: 18 }))).toEqual(["18", "18"]);
  });

  it("áo có vệt chéo sáng ở mặt trước và số to hơn ở mặt sau", () => {
    const shapes = layoutAtlas({ look: DEFAULT_LOOKS.male, kit: HOME_KIT, number: 9 });
    const half = ATLAS_SIZE / 2;
    const tints = shapes.filter((shape) => "points" in shape && shape.color !== HOME_KIT.jersey && shape.points.every(([x]) => x >= 0 && x <= half) && shape.points.some(([x]) => x === 0) && shape.points.some(([x]) => x > 200));
    // Ba dải chéo: nền sáng, sọc trắng và sọc trung gian, đều đi lên từ trái sang phải.
    expect(tints).toHaveLength(3);
    for (const tint of tints) if ("points" in tint) expect(tint.points[1][1]).toBeLessThan(tint.points[0][1]);
    const [front, back] = shapes.filter((shape) => "text" in shape) as { at: readonly [number, number]; size: number }[];
    expect(front.at[0]).toBeLessThan(half);
    expect(back.at[0]).toBeGreaterThan(half);
    expect(back.size).toBeGreaterThan(front.size * 2);
  });

  it("áo sáng màu thì viền và số đổi sang màu sẫm cho dễ đọc", () => {
    const dark = getPalette({ look: DEFAULT_LOOKS.male, kit: HOME_KIT });
    const light = getPalette({ look: DEFAULT_LOOKS.male, kit: { jersey: "#f4f5f7", shorts: "#1f3270" } });
    expect(dark.trim).toBe("#ffffff");
    expect(light.trim).toBe("#1f3270");
    expect(light.band).toBe("#1f3270");
    const number = layoutAtlas({ look: DEFAULT_LOOKS.male, kit: { jersey: "#f4f5f7", shorts: "#1f3270" }, number: 5 }).find((shape) => "text" in shape);
    expect(number?.color).toBe("#1f3270");
  });

  it("mỗi ô màu nằm gọn trong ô của nó và createAthlete vẽ đủ mọi hình", () => {
    const shapes = layoutAtlas({ look: DEFAULT_LOOKS.male, kit: HOME_KIT, number: 7 });
    const swatches = shapes.slice(-17);
    for (const name of ["skin", "hair", "jersey", "shorts", "accent", "sole"] as const) {
      const [u, v] = swatchUv(name);
      const [x, y] = [u * ATLAS_SIZE, (1 - v) * ATLAS_SIZE];
      const cell = swatches.find((shape) => "points" in shape && shape.points[0][0] < x && shape.points[2][0] > x && shape.points[0][1] < y && shape.points[2][1] > y);
      expect(cell?.color, name).toBe(getPalette({ look: DEFAULT_LOOKS.male, kit: HOME_KIT })[name]);
    }
    createAthlete(assets, options()).dispose();
    expect(painted.fills).toBe(shapes.filter((shape) => "points" in shape).length);
    expect(painted.texts).toEqual(["7", "7"]);
  });
});

/** Đặt bộ xương vào tư thế của clip tại `time`. */
function pose(athlete: Athlete, id: string, time: number) {
  const solved = createPoseSolver(getClip(id)).solve(time);
  for (const name of BONE_NAMES) athlete.bones[name].quaternion.copy(solved.locals[name]);
  athlete.bones.hips.position.copy(solved.hips);
  athlete.root.updateMatrixWorld(true);
  return solved;
}

const sameUv = (uv: readonly [number, number], name: Parameters<typeof swatchUv>[0]) => Math.hypot(uv[0] - swatchUv(name)[0], uv[1] - swatchUv(name)[1]) < 1e-6;

describe("đầu to không vướng tay và bóng", () => {
  const HEAD_BONES = new Set(SKIN_BONE_NAMES.flatMap((name, i) => (name === "head" || name.startsWith("hair") ? [i] : [])));
  const distanceToSegment = (point: Vector3, from: Vector3, to: Vector3) => {
    const along = to.clone().sub(from);
    const t = MathUtils.clamp(point.clone().sub(from).dot(along) / (along.lengthSq() || 1), 0, 1);
    return point.distanceTo(from.addScaledVector(along, t));
  };
  /** Chuyền cao tay lúc chạm bóng, chắn, đập và phát bóng (lúc tung và lúc đánh). */
  const MOMENTS: [clip: string, times: number[]][] = [["S01", [0.62]], ["B03", [0.58, 0.64, 0.73]], ["O07", [0.53, 0.62]], ["SV04", [0.2, 0.4, 0.52, 1.17, 1.26]]];
  /**
   * Các clip có tay lướt sát đầu nhất, soát cả clip: bắp tay ép sát tai (S08, O09, B09), tay đập và tay phát
   * vung qua hai bên đỉnh đầu và sau gáy (O08 tới O12, SV05, SV07), tay lùi về trước cằm (S05).
   */
  const SWEEPS = ["S05", "S08", "O08", "O09", "O10", "O11", "O12", "B09", "SV05", "SV07"];
  const STEP = 0.04;

  it.each(STYLES)("%s %s", (body, hair) => {
    const athlete = createAthlete(assets, options({ look: { ...DEFAULT_LOOKS[body], hair } }));
    const mesh = getMesh(athlete);
    const skinIndex = mesh.geometry.getAttribute("skinIndex");
    const vertices = Array.from({ length: skinIndex.count }, (_, i) => i).filter((i) => HEAD_BONES.has(skinIndex.getX(i)));
    const { position, uv } = mesh.geometry.attributes;
    const rest = Array.from({ length: position.count }, (_, i) => new Vector3().fromBufferAttribute(position, i));
    const [joint, elbow] = [REST_POSITIONS.leftUpperArm, REST_POSITIONS.leftLowerArm];
    /** Ống tay trái đo trên lưới ở dáng gốc quanh `x`: trục ống thấp hơn khớp vai bao nhiêu và bán kính chỗ to nhất. */
    const tubeAt = (x: number) => {
      const ring = rest.filter((p, i) => /^left(Upper|Lower)Arm$/.test(SKIN_BONE_NAMES[skinIndex.getX(i)]) && Math.abs(p.x - x) < 0.02);
      const drop = joint.y - (Math.max(...ring.map((p) => p.y)) + Math.min(...ring.map((p) => p.y))) / 2;
      return { drop, radius: Math.max(...ring.map((p) => Math.hypot(p.y - joint.y + drop, p.z))) };
    };
    const [root, upper, fore] = [tubeAt(MathUtils.lerp(joint.x, elbow.x, 0.12)), tubeAt(MathUtils.lerp(joint.x, elbow.x, 0.4)), tubeAt(elbow.x + 0.04)];
    // Má hay tai tựa vào bắp tay là hai mảng da cùng màu, lún vào nhau dưới 1 cm không lộ ra; tóc thì lộ ngay.
    const slack = vertices.map((i) => (sameUv([uv.getX(i), uv.getY(i)], "skin") ? 0.007 : 0));
    const at = new Vector3();
    const sweeps = SWEEPS.map((id): [string, number[]] => [id, Array.from({ length: Math.floor(getClip(id).duration / STEP) + 1 }, (_, i) => i * STEP)]);
    for (const [id, times] of [...MOMENTS, ...sweeps]) {
      const { ball } = getClip(id);
      for (const time of times) {
        const solved = pose(athlete, id, time);
        athlete.update(0);
        const { positions, rotations } = solved;
        const obstacles: [from: Vector3, to: Vector3, radius: number, isArm: boolean][] = (["left", "right"] as Side[]).flatMap((side) => {
          const tip = new Vector3(side === "left" ? 0.165 : -0.165, 0, 0).applyQuaternion(rotations[`${side}Hand`]).add(positions[`${side}Hand`]);
          const start = positions[`${side}UpperArm`].clone().lerp(positions[`${side}LowerArm`], 0.12).add(new Vector3(0, -root.drop, 0).applyQuaternion(rotations[`${side}UpperArm`]));
          return [
            [start, positions[`${side}LowerArm`], upper.radius, true],
            [positions[`${side}LowerArm`], positions[`${side}Hand`], fore.radius, true],
            [positions[`${side}Hand`], tip, 0.017, false],
          ];
        });
        if (ball?.contact && Math.abs(ball.contact.at - time) < 1e-6) obstacles.push([getContactPoint(solved, ball.contact.by), getContactPoint(solved, ball.contact.by), 0.105, false]);
        if (ball?.hold && time <= (ball.hold.release ?? Infinity)) obstacles.push([getContactPoint(solved, ball.hold.by), getContactPoint(solved, ball.hold.by), 0.105, false]);
        let deepest = -Infinity;
        vertices.forEach((i, k) => {
          mesh.getVertexPosition(i, at);
          for (const [from, to, radius, isArm] of obstacles) deepest = Math.max(deepest, radius - distanceToSegment(at, from.clone(), to) - (isArm ? slack[k] : 0));
        });
        // Tay là ống đúng bằng lưới (trục và bán kính đo ở trên); chạm quá 3 mm là thấy tay xuyên qua đầu hay tóc.
        expect(deepest, `${id} lúc ${time.toFixed(2)}s`).toBeLessThan(0.003);
      }
    }
    athlete.dispose();
  });
});

/** Lưới ở tư thế hiện tại, kèm hàm bắn tia từ trong ra: trả UV của mặt ngoài cùng trong tầm `reach`. */
function snapshot(athlete: Athlete, detail: "near" | "far") {
  athlete.setDetail(detail);
  const mesh = getMesh(athlete);
  const { uv } = mesh.geometry.attributes;
  const index = mesh.geometry.getIndex()!;
  const points = Array.from({ length: uv.count }, (_, i) => mesh.getVertexPosition(i, new Vector3()));
  const [edge1, edge2, h, s, q] = Array.from({ length: 5 }, () => new Vector3());
  return (origin: Vector3, direction: Vector3, reach: number): [number, number] | null => {
    let [far, found] = [0, -1];
    for (let t = 0; t < index.count; t += 3) {
      const a = points[index.getX(t)];
      if (a.distanceToSquared(origin) > (reach + 0.2) ** 2) continue;
      edge1.subVectors(points[index.getX(t + 1)], a);
      edge2.subVectors(points[index.getX(t + 2)], a);
      h.crossVectors(direction, edge2);
      const det = edge1.dot(h);
      if (Math.abs(det) < 1e-12) continue;
      s.subVectors(origin, a);
      const u = s.dot(h) / det;
      q.crossVectors(s, edge1);
      const v = direction.dot(q) / det;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const distance = edge2.dot(q) / det;
      if (distance > far && distance <= reach) [far, found] = [distance, index.getX(t)];
    }
    return found < 0 ? null : [uv.getX(found), uv.getY(found)];
  };
}

describe("dáng người theo hình mẫu", () => {
  type Swatch = Parameters<typeof swatchUv>[0];
  /** Đỉnh ở dáng gốc kèm xương chính, và diện tích các tam giác tô bằng một ô màu. */
  function measure(body: BodyType, detail: "near" | "far", hair: HairId = DEFAULT_LOOKS[body].hair) {
    const geometry = assets.getGeometry(body, hair, detail);
    const { position, uv, skinIndex } = geometry.attributes;
    const index = geometry.getIndex()!;
    const points = Array.from({ length: position.count }, (_, i) => new Vector3().fromBufferAttribute(position, i));
    const is = (i: number, name: Swatch) => sameUv([uv.getX(i), uv.getY(i)], name);
    const bone = (i: number) => SKIN_BONE_NAMES[skinIndex.getX(i)];
    const of = (name: Swatch) => points.filter((_, i) => is(i, name));
    const area = (name: Swatch) => {
      let sum = 0;
      for (let t = 0; t < index.count; t += 3) {
        const [a, b, c] = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
        if (is(a, name) && is(b, name) && is(c, name)) sum += points[b].clone().sub(points[a]).cross(points[c].clone().sub(points[a])).length() / 2;
      }
      return sum;
    };
    // Hai mặt áo nằm phía trên bảng màu trong texture.
    const jersey = points.filter((_, i) => uv.getY(i) > swatchUv("skin")[1] + 0.05);
    return { points, is, bone, of, area, jersey };
  }
  const chin = HEAD.centre.y - HEAD.chin;
  const shoulder = REST_POSITIONS.leftUpperArm;

  it.each(BODY_TYPES)("%s: đầu kể cả tóc cao gần một phần tư người, rộng gần bằng vai, cổ lộ ra trên cổ áo", (body) => {
    for (const detail of ["near", "far"] as const) {
      const { points, bone, jersey } = measure(body, detail);
      const top = Math.max(...points.map((p) => p.y));
      expect((top - chin) / top, detail).toBeGreaterThan(0.235);
      expect((top - chin) / top, detail).toBeLessThan(0.27);
      const head = points.filter((_, i) => bone(i) === "head" || bone(i).startsWith("hair"));
      const width = 2 * Math.max(...head.map((p) => Math.abs(p.x)));
      // Khớp vai cố định theo gameplay, nên đầu to lên nhờ tóc phồng hai bên: đầu rộng hơn khoảng cách hai khớp vai và rộng hơn hẳn thân áo.
      expect(width, detail).toBeGreaterThan(2 * shoulder.x * 1.09);
      expect(width, detail).toBeGreaterThan(2 * Math.max(...jersey.map((p) => Math.abs(p.x))) * 1.3);
      // Cổ áo dừng dưới cằm ít nhất 2 cm để lộ cổ.
      expect(chin - Math.max(...jersey.map((p) => p.y)), detail).toBeGreaterThan(0.02);
    }
  });

  it.each(BODY_TYPES)("%s: buông tay thì hai vai hẹp hơn đầu kể cả tóc", (body) => {
    const athlete = createAthlete(assets, options({ look: DEFAULT_LOOKS[body] }));
    for (const [side, sign] of [["left", -1], ["right", 1]] as const) athlete.bones[`${side}UpperArm`].quaternion.setFromAxisAngle(new Vector3(0, 0, 1), sign * MathUtils.degToRad(75));
    athlete.root.updateMatrixWorld(true);
    const mesh = getMesh(athlete);
    const skinIndex = mesh.geometry.getAttribute("skinIndex");
    const [head, torso] = [[] as number[], [] as number[]];
    for (let i = 0; i < skinIndex.count; i++) {
      const name = SKIN_BONE_NAMES[skinIndex.getX(i)];
      const { x, y } = mesh.getVertexPosition(i, new Vector3());
      if (name === "head" || name.startsWith("hair")) head.push(Math.abs(x));
      else if (y > shoulder.y - 0.045) torso.push(Math.abs(x));
    }
    expect(Math.max(...torso) / Math.max(...head)).toBeLessThan(0.97);
    athlete.dispose();
  });

  it.each(BODY_TYPES)("%s: áo dài tới hông, quần đùi hộp lộ cạp dưới gấu áo, hai bên hông thẳng và có sọc trắng", (body) => {
    const hips = REST_POSITIONS.hips.y;
    for (const detail of ["near", "far"] as const) {
      const { jersey, of, area } = measure(body, detail);
      const hem = Math.min(...jersey.map((p) => p.y));
      expect(hem, detail).toBeGreaterThan(hips + 0.02);
      expect(hem, detail).toBeLessThan(hips + 0.09);
      const shorts = [...of("shorts"), ...of("stripe")];
      // Quần cao hơn gấu áo (cạp chui dưới áo) và dài quá nửa đùi, ống rộng hơn hông.
      expect(Math.max(...shorts.map((p) => p.y)), detail).toBeGreaterThan(hem);
      const bottom = Math.min(...shorts.map((p) => p.y));
      expect(hips - bottom, detail).toBeGreaterThan(0.15);
      expect(hips - bottom, detail).toBeLessThan(0.27);
      const widthAt = (y: number) => Math.max(...shorts.filter((p) => Math.abs(p.y - y) < 0.012).map((p) => Math.abs(p.x)));
      expect(widthAt(bottom + 0.008), detail).toBeGreaterThan(widthAt(hips - 0.055) - 0.004);
      // Mỗi ống quần liền một mạch từ gấu lên cạp: mép ngoài là một đường thẳng, không có khối hông phồng ra.
      const edgeAt = (y: number) => Math.max(...shorts.filter((p) => Math.abs(p.y - y) < 0.002).map((p) => Math.abs(p.x)));
      for (const y of [0.88, 0.94]) expect(Math.abs(edgeAt(y) - MathUtils.mapLinear(y, bottom, hips, edgeAt(bottom), edgeAt(hips))), `${detail} ${y}`).toBeLessThan(0.006);
      // Sọc chạy suốt từ cạp tới gấu quần ở cả hai bên.
      const stripe = of("stripe");
      for (const sign of [1, -1]) {
        const side = stripe.filter((p) => p.x * sign > 0.1);
        expect(Math.max(...side.map((p) => p.y)), detail).toBeGreaterThan(hips);
        expect(Math.min(...side.map((p) => p.y)), detail).toBeLessThan(bottom + 0.02);
      }
      expect(area("stripe"), detail).toBeGreaterThan(0.035);
    }
  });

  it.each(BODY_TYPES)("%s: miệng cười nhỏ gọn và lông mày ngắn đậm, bản xa vẫn còn đủ", (body) => {
    const [near, far] = [measure(body, "near"), measure(body, "far")];
    const brow = body === "male" ? 0.0015 : 0.0009;
    for (const [detail, { area, of }] of [["near", near], ["far", far]] as const) {
      expect(area("brow"), detail).toBeGreaterThan(brow);
      expect(area("mouth"), detail).toBeGreaterThan(0.0008);
      const mouth = of("mouth");
      // Miệng nhỏ: rộng chừng 20 tới 25 % bề ngang khuôn mặt.
      const half = Math.max(...mouth.map((p) => Math.abs(p.x)));
      expect(half / HEAD.width, detail).toBeGreaterThan(0.2);
      expect(half / HEAD.width, detail).toBeLessThan(0.25);
      // Khoé miệng cao hơn giữa miệng: miệng cười.
      const middle = mouth.filter((p) => Math.abs(p.x) < 0.01);
      const corner = mouth.filter((p) => Math.abs(p.x) > half * 0.8);
      expect(Math.min(...corner.map((p) => p.y)) - Math.min(...middle.map((p) => p.y)), detail).toBeGreaterThan(0.012);
      // Lông mày ngắn hơn bề ngang mắt một chút nhưng dày: tỉ lệ dày trên dài từ 1/6 trở lên.
      const one = of("brow").filter((p) => p.x > 0);
      const [length, thick] = [Math.max(...one.map((p) => p.x)) - Math.min(...one.map((p) => p.x)), Math.max(...one.map((p) => p.y)) - Math.min(...one.map((p) => p.y))];
      expect(length, detail).toBeLessThan(0.065);
      expect(thick / length, detail).toBeGreaterThan(1 / 6);
    }
  });

  it.each(BODY_TYPES)("%s: mắt to có vòng mống nâu và đốm sáng, tai to vểnh ra hai bên", (body) => {
    for (const detail of ["near", "far"] as const) {
      const { points, is, bone, of, area } = measure(body, detail);
      expect(area("iris"), detail).toBeGreaterThan(0.004);
      expect(area("shine"), detail).toBeGreaterThan(0.0005);
      // Vòng mống nằm lọt trong mắt, mỗi mắt rộng gần một phần năm khuôn mặt.
      const iris = of("iris").filter((p) => p.x > 0);
      const width = Math.max(...iris.map((p) => p.x)) - Math.min(...iris.map((p) => p.x));
      expect(width / 0.8 / (2 * HEAD.width), detail).toBeGreaterThan(0.18);
      const ears = points.filter((p, i) => bone(i) === "head" && is(i, "skin") && Math.abs(p.x) > HEAD.width + 0.002);
      expect(2 * Math.max(...ears.map((p) => Math.abs(p.x))), detail).toBeGreaterThan(0.4);
    }
  });

  it("tóc nam tua tủa chỏm nhọn dựng quá đỉnh sọ, mái rủ xuống trán; đuôi ngựa buông tới vai, lệch sang trái, có mái bằng và lọn mai ôm má", () => {
    const crown = HEAD.centre.y + HEAD.height;
    for (const detail of ["near", "far"] as const) {
      const messy = measure("male", detail, "messy");
      const spikes = messy.of("hair").filter((p) => p.y > crown + 0.045);
      expect(Math.max(...spikes.map((p) => p.y)) - crown, detail).toBeGreaterThan(0.08);
      // Các ngọn dựng nằm trong dải giữa đầu, tránh đường tay đập hai bên.
      expect(Math.max(...spikes.map((p) => Math.abs(p.x))), detail).toBeLessThan(0.09);
      // Mái rủ xuống trán tới sát lông mày, tóc mai buông trước tai tới ngang mắt.
      const lowest = (hair: Vector3[]) => Math.min(...hair.map((p) => p.y));
      expect(lowest(messy.of("hair").filter((p) => p.z > 0.1 && Math.abs(p.x) < 0.06)), detail).toBeLessThan(HEAD.centre.y + 0.03);
      for (const sign of [1, -1]) expect(lowest(messy.of("hair").filter((p) => p.x * sign > 0.12 && p.z > 0.03)), detail).toBeLessThan(HEAD.centre.y - 0.03);

      const tail = measure("female", detail, "ponytail");
      expect(lowest(tail.of("hair").filter((p) => p.z > 0.1 && Math.abs(p.x) < 0.06)), detail).toBeLessThan(HEAD.centre.y + 0.03);
      const tip = tail.points.filter((_, i) => tail.bone(i) === "hairTail3");
      expect(Math.min(...tip.map((p) => p.y)) - shoulder.y, detail).toBeLessThan(0.08);
      expect(Math.min(...tip.map((p) => p.y)) - shoulder.y, detail).toBeGreaterThan(0.02);
      expect(tip.reduce((sum, p) => sum + p.x, 0) / tip.length, detail).toBeGreaterThan(0.08);
      for (const sign of [1, -1]) {
        const strand = tail.of("hair").filter((p) => p.x * sign > 0.08 && p.z > 0.03 && p.y < HEAD.centre.y - 0.06);
        expect(strand.length, detail).toBeGreaterThan(0);
        expect(Math.min(...strand.map((p) => p.y)), detail).toBeLessThan(HEAD.centre.y - 0.1);
      }
    }
  });

  it("tay chân mập tròn, tay thuôn đều từ vai tới cổ tay không có bậc, bàn tay kiểu găng to và dày về phía mu; giày đế dày, mũi tròn cao, có sọc màu", () => {
    for (const body of BODY_TYPES) {
      const { points, is, bone, of, area } = measure(body, "near");
      // Tay chân dáng nữ mảnh hơn dáng nam một chút.
      const slim = body === "male" ? 1 : 0.88;
      const [elbow, wrist] = [REST_POSITIONS.leftLowerArm.x, REST_POSITIONS.leftHand.x];
      const arm = points.filter((_, i) => bone(i) === "leftUpperArm" || bone(i) === "leftLowerArm");
      // Bề dày lớn nhất trong khoảng 3 cm quanh `x`: đường bao của ống tay, không phụ thuộc chỗ đặt các vòng đỉnh.
      const depthAt = (x: number) => Math.max(0, ...arm.filter((p) => Math.abs(p.x - x) < 0.03).map((p) => Math.abs(p.z)));
      const depths = Array.from({ length: 27 }, (_, i) => depthAt(shoulder.x + 0.08 + i * 0.02)).filter((depth, i) => depth > 0 && shoulder.x + 0.08 + i * 0.02 < wrist - 0.005);
      expect(depths.length).toBeGreaterThan(12);
      for (let i = 1; i < depths.length; i++) {
        expect(depths[i], `lát ${i}`).toBeLessThan(depths[i - 1] + 0.0012);
        expect(depths[i - 1] - depths[i], `lát ${i}`).toBeLessThan(0.0045);
      }
      expect(depths[0] - depths[depths.length - 1]).toBeGreaterThan(0.006);
      // Bắp tay dáng nam dày gần bằng cổ (nửa bề ngang cổ 4,7 cm), cẳng tay không kém bao nhiêu.
      expect(depthAt(shoulder.x + 0.1)).toBeGreaterThan(0.044 * slim);
      expect(depthAt(elbow + 0.04)).toBeGreaterThan(0.039 * slim);
      const hand = points.filter((_, i) => bone(i) === "leftHand" || bone(i) === "leftFingers");
      expect(Math.max(...hand.map((p) => Math.abs(p.z)))).toBeGreaterThan(depths[depths.length - 1] + 0.012);
      // Bàn tay (không kể ngón cái chìa về phía trước) rộng gấp rưỡi cổ tay trở lên.
      const span = -2 * Math.min(...hand.map((p) => p.z));
      expect(span).toBeGreaterThan(0.104);
      expect(span).toBeGreaterThan(1.5 * 2 * depths[depths.length - 1]);
      // Bàn tay dày lên về phía mu; mặt lòng vẫn cách trục xương 1,5 tới 2 cm, đúng chỗ gameplay đặt bóng.
      const palm = hand.filter((p) => Math.abs(p.x - wrist - 0.07) < 0.03 && Math.abs(p.z) < 0.03).map((p) => p.y - shoulder.y);
      expect(Math.max(...palm)).toBeGreaterThan(0.022);
      expect(-Math.min(...palm)).toBeGreaterThan(0.014);
      expect(-Math.min(...palm)).toBeLessThan(0.022);

      // Đùi to hơn hẳn bắp chân dưới: gấp rưỡi trở lên.
      const leg = points.filter((_, i) => is(i, "skin") && (bone(i) === "leftUpperLeg" || bone(i) === "leftLowerLeg"));
      const halfAt = (y: number) => {
        const ring = leg.filter((p) => Math.abs(p.y - y) < 0.025).map((p) => p.x);
        return (Math.max(...ring) - Math.min(...ring)) / 2;
      };
      expect(halfAt(0.7)).toBeGreaterThan(0.072 * slim);
      expect(halfAt(0.7) / halfAt(0.3)).toBeGreaterThan(1.5);

      const sole = of("sole");
      expect(Math.max(...sole.map((p) => p.y))).toBeGreaterThan(0.038);
      const shoe = points.filter((p) => p.x > 0 && p.y < 0.11);
      expect(Math.max(...shoe.map((p) => p.x)) - Math.min(...shoe.map((p) => p.x))).toBeGreaterThan(0.13);
      // Mũi giày tròn và cao: cách mũi 5 cm giày vẫn cao hơn 7 cm.
      const toe = Math.max(...shoe.map((p) => p.z));
      expect(Math.max(...shoe.filter((p) => p.z > toe - 0.06).map((p) => p.y))).toBeGreaterThan(0.07);
      expect(area("accent")).toBeGreaterThan(0.01);
      // Cả hai má giày đều có vạch màu.
      const marks = of("accent").filter((p) => p.x > 0 && p.y < 0.2).map((p) => p.x - REST_POSITIONS.leftFoot.x);
      expect(Math.max(...marks)).toBeGreaterThan(0.05);
      expect(Math.min(...marks)).toBeLessThan(-0.05);
    }
  });
});

describe("bản xa che kín như bản gần", () => {
  it.each(STYLES)("%s %s: chỗ nào bản gần là tóc thì bản xa cũng là tóc, không hở da đầu hay vành tai", (body, hair) => {
    const athlete = createAthlete(assets, options({ look: { ...DEFAULT_LOOKS[body], hair } }));
    athlete.root.updateMatrixWorld(true);
    const [turns, tilts] = [36, 27];
    const direction = (turn: number, tilt: number) => {
      const [around, up] = [(turn / turns) * Math.PI * 2, MathUtils.degToRad(-40 + tilt * 5)];
      return new Vector3(Math.cos(around) * Math.cos(up), Math.sin(up), Math.sin(around) * Math.cos(up));
    };
    const isHair = (cast: ReturnType<typeof snapshot>) =>
      Array.from({ length: tilts }, (_, tilt) => Array.from({ length: turns }, (_, turn) => {
        const hit = cast(HEAD.centre, direction(turn, tilt), 0.6);
        return hit !== null && sameUv(hit, "hair");
      }));
    const [near, far] = [isHair(snapshot(athlete, "near")), isHair(snapshot(athlete, "far"))];
    let covered = 0;
    for (let tilt = 1; tilt < tilts - 1; tilt++) {
      for (let turn = 0; turn < turns; turn++) {
        // Chỉ xét phần nằm hẳn trong mảng tóc; sát chân tóc hai mức chi tiết được phép lệch nhau một chút.
        const isInside = [-1, 0, 1].every((dy) => [-1, 0, 1].every((dx) => near[tilt + dy][(turn + dx + turns) % turns]));
        if (!isInside) continue;
        covered++;
        expect(far[tilt][turn], `hướng ${turn * 10} độ, ngẩng ${-40 + tilt * 5} độ`).toBe(true);
      }
    }
    expect(covered).toBeGreaterThan(200);
    athlete.dispose();
  });

  it.each(BODY_TYPES)("%s: đệm gối bản xa không nứt hở da khi gập gối", (body) => {
    const athlete = createAthlete(assets, options({ look: DEFAULT_LOOKS[body] }));
    // Vừa đủ ra tới mặt ngoài của đệm, để tia không với sang chân bên kia.
    const REACH = 0.095;
    let checked = 0;
    for (const [id, time] of [["A02", 0], ["A05", 0.16], ["O07", 0.62], ["S01", 0.62], ["B03", 0.4]] as const) {
      const solved = pose(athlete, id, time);
      const [near, far] = [snapshot(athlete, "near"), snapshot(athlete, "far")];
      for (const side of ["left", "right"] as Side[]) {
        const knee = solved.positions[`${side}LowerLeg`];
        const ends = [solved.positions[`${side}UpperLeg`], solved.positions[`${side}Foot`]];
        for (const [towards, opposite] of [ends, [...ends].reverse()]) {
          const axis = towards.clone().sub(knee).normalize();
          const fold = opposite.clone().sub(knee).normalize();
          const across = new Vector3(1, 0, 0).cross(axis).normalize();
          const other = axis.clone().cross(across);
          for (const offset of [0.02, 0.04, 0.055]) {
            const origin = knee.clone().addScaledVector(axis, offset);
            for (let k = 0; k < 12; k++) {
              const angle = (k / 12) * Math.PI * 2;
              const ray = across.clone().multiplyScalar(Math.cos(angle)).addScaledVector(other, Math.sin(angle));
              // Tia chĩa vào nếp gập sẽ gặp nửa chân bên kia, không nói lên điều gì về đệm gối.
              if (ray.dot(fold) > 0.05) continue;
              const hit = near(origin, ray, REACH);
              if (!hit || !sameUv(hit, "pads")) continue;
              checked++;
              const seen = far(origin, ray, REACH);
              expect(seen !== null && sameUv(seen, "pads"), `${id} gối ${side}, cách khớp ${offset} m, tia ${k}`).toBe(true);
            }
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(300);
    athlete.dispose();
  });
});

describe("tóc đung đưa", () => {
  const getDeflection = (athlete: Athlete) => {
    const bones = getMesh(athlete).skeleton.bones;
    return Math.max(...HAIR_BONE_NAMES.map((name) => {
      const bone = bones[SKIN_BONE_NAMES.indexOf(name)];
      expect(Number.isFinite(bone.quaternion.lengthSq())).toBe(true);
      return 2 * Math.acos(Math.min(1, Math.abs(bone.quaternion.w)));
    }));
  };
  const ponytail = () => createAthlete(assets, options({ look: DEFAULT_LOOKS.female }));

  it("đứng yên thì tóc giữ nguyên dáng gốc", () => {
    const athlete = ponytail();
    for (let i = 0; i < 30; i++) athlete.update(1 / 60);
    expect(getDeflection(athlete)).toBeLessThan(1e-4);
    athlete.dispose();
  });

  it("chạy rồi dừng: tóc trễ lại phía sau rồi lắng về dáng gốc", () => {
    const athlete = ponytail();
    athlete.update(1 / 60);
    let peak = 0;
    for (let i = 0; i < 30; i++) {
      athlete.root.position.z += 6 / 60;
      athlete.update(1 / 60);
      peak = Math.max(peak, getDeflection(athlete));
    }
    expect(peak).toBeGreaterThan(MathUtils.degToRad(4));
    for (let i = 0; i < 180; i++) athlete.update(1 / 60);
    expect(getDeflection(athlete)).toBeLessThan(MathUtils.degToRad(0.5));
    athlete.dispose();
  });

  /** Góc lệch của từng xương tóc so với dáng gốc, radian. */
  const getAngles = (athlete: Athlete) =>
    HAIR_BONE_NAMES.map((name) => 2 * Math.acos(Math.min(1, Math.abs(getMesh(athlete).skeleton.bones[SKIN_BONE_NAMES.indexOf(name)].quaternion.w))));

  it.each([60, 165, 240, 360])("tăng tốc lên nước rút ở %i khung hình mỗi giây: tóc lệch đi rồi về, không bật về dáng gốc giữa chừng", (fps) => {
    const athlete = ponytail();
    athlete.update(1 / fps);
    let [speed, before, jump, peak] = [0, getAngles(athlete), 0, 0];
    for (let frame = 0; frame < 3 * fps; frame++) {
      speed = Math.min(6.5, speed + 12 / fps);
      athlete.root.position.z += speed / fps;
      athlete.update(1 / fps);
      const angles = getAngles(athlete);
      // Đổi góc trong một khung hình, quy về tốc độ góc để so được giữa các tần số quét.
      jump = Math.max(jump, ...angles.map((angle, i) => Math.abs(angle - before[i]) * fps));
      peak = Math.max(peak, ...angles);
      before = angles;
    }
    expect(peak).toBeGreaterThan(MathUtils.degToRad(3));
    expect(jump).toBeLessThan(MathUtils.degToRad(200));
    athlete.dispose();
  });

  it.each([
    ["chạy tới", 0, 4.8],
    ["bước ngang", 3.9, 0],
    ["lùi", 0, -2.9],
    ["chạy chéo", 3, 3],
  ])("%s với vận tốc đều: tóc nằm yên ở dáng gốc chứ không dạt mãi về một phía", (_name, left, forward) => {
    const athlete = ponytail();
    athlete.update(1 / 60);
    let peak = 0;
    for (let frame = 0; frame < 240; frame++) {
      const ease = Math.min(1, frame / 30);
      athlete.root.position.x += (left * ease) / 60;
      athlete.root.position.z += (forward * ease) / 60;
      athlete.update(1 / 60);
      if (frame < 60) peak = Math.max(peak, getDeflection(athlete));
    }
    // Lúc lấy đà tóc có lệch, nhưng chưa chạm trần 40 độ; chạy đều thì tóc lắng lại.
    expect(peak).toBeGreaterThan(MathUtils.degToRad(1));
    expect(peak).toBeLessThan(MathUtils.degToRad(36));
    expect(getDeflection(athlete)).toBeLessThan(MathUtils.degToRad(1.5));
    athlete.dispose();
  });

  it("hãm gấp: tóc dạt về phía trước theo quán tính", () => {
    const athlete = ponytail();
    const fringe = getMesh(athlete).skeleton.bones[SKIN_BONE_NAMES.indexOf("hairFringe")];
    const tip = new Vector3(...HAIR_REST.hairFringe[2]);
    athlete.update(1 / 60);
    for (let frame = 0; frame < 120; frame++) {
      athlete.root.position.z += Math.min(4.8, frame * 0.2) / 60;
      athlete.update(1 / 60);
    }
    let forward = 0;
    for (let frame = 0; frame < 20; frame++) {
      athlete.root.position.z += Math.max(0, 4.8 - (frame + 1) * 1.1) / 60;
      athlete.update(1 / 60);
      forward = Math.max(forward, tip.clone().applyQuaternion(fringe.quaternion).z - tip.z);
    }
    expect(forward).toBeGreaterThan(0.01);
    athlete.dispose();
  });

  it("đầu cúi ngang thì đuôi tóc rủ theo trọng lực", () => {
    const athlete = ponytail();
    athlete.bones.hips.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
    for (let i = 0; i < 60; i++) athlete.update(1 / 60);
    expect(getDeflection(athlete)).toBeGreaterThan(MathUtils.degToRad(8));
    athlete.dispose();
  });

  it.each([1 / 15, 1 / 30, 1 / 60, 1 / 144, 1 / 500])("ổn định khi mỗi khung hình dài %f giây, kể cả lúc vung đầu thật mạnh", (step) => {
    const athlete = ponytail();
    const random = seededRandom(4);
    const limit = MathUtils.degToRad(40) + 1e-3;
    const tail = getMesh(athlete).skeleton.bones[SKIN_BONE_NAMES.indexOf("hairTail1")];
    const rest = new Vector3(...HAIR_REST.hairTail1[2]).normalize();
    for (let time = 0; time < 4; time += step) {
      athlete.root.position.set(Math.sin(time * 9) * 2, Math.abs(Math.sin(time * 7)), Math.cos(time * 5) * 2);
      athlete.bones.head.quaternion.setFromAxisAngle(new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize(), Math.sin(time * 20));
      athlete.update(step);
      expect(getDeflection(athlete)).toBeLessThanOrEqual(limit * 2);
      expect(rest.clone().applyQuaternion(tail.quaternion).angleTo(rest)).toBeLessThanOrEqual(limit);
    }
    athlete.root.position.set(0, 0, 0);
    athlete.bones.head.quaternion.identity();
    for (let time = 0; time < 3; time += step) athlete.update(step);
    expect(getDeflection(athlete)).toBeLessThan(MathUtils.degToRad(0.5));
    athlete.dispose();
  });

  it("nhân vật bị dời chỗ tức thời, khung hình bằng 0 hay quá dài: tóc không văng", () => {
    const athlete = ponytail();
    for (let i = 0; i < 10; i++) athlete.update(1 / 60);
    for (const [jump, step] of [[12, 1 / 60], [-30, 0], [5, 3], [0.6, 1 / 240], [8, Number.NaN]]) {
      athlete.root.position.x += jump;
      athlete.update(step);
      expect(getDeflection(athlete), `dời ${jump} m trong ${step}s`).toBeLessThan(1e-4);
      athlete.update(1 / 60);
      expect(getDeflection(athlete)).toBeLessThan(1e-4);
    }
    athlete.dispose();
  });

  it("kiểu tóc không có lọn động thì không đụng tới xương tóc", () => {
    const athlete = createAthlete(assets, options({ look: { ...DEFAULT_LOOKS.male, hair: "crew" } }));
    const bones = getMesh(athlete).skeleton.bones.slice(BONE_NAMES.length);
    const marker = new Quaternion(0.1, 0.2, 0.3, 0.9).normalize();
    for (const bone of bones) bone.quaternion.copy(marker);
    athlete.root.position.x += 0.05;
    athlete.update(1 / 60);
    for (const bone of bones) expect(bone.quaternion.equals(marker)).toBe(true);
    athlete.dispose();
  });
});
