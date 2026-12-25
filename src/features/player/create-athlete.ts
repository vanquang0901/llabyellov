import { Bone, Group, Matrix4, MeshStandardMaterial, Skeleton, SkinnedMesh, type BufferGeometry } from "three";
import { createAtlasTexture } from "./athlete-atlas";
import { buildAthleteGeometry } from "./body-geometry";
import type { Detail } from "./body-shape";
import { HAIR } from "./hair";
import { createHairSpring } from "./hair-spring";
import type { BodyType, HairId, Kit, Look } from "./look";
import { createBones, createHairBones, SKIN_BONE_NAMES, type BoneName } from "./skeleton";

/**
 * Kho hình học dùng chung: mỗi tổ hợp dáng người × kiểu tóc × mức chi tiết chỉ
 * dựng một lần, lúc có người cần tới. Mọi vận động viên của cả hai đội lấy lưới
 * từ đây, nên thêm người không tốn thêm bộ nhớ hình học.
 */
export function createAthleteAssets() {
  const geometries = new Map<string, BufferGeometry>();
  return {
    getGeometry(body: BodyType, hair: HairId, detail: Detail) {
      const key = `${body}:${hair}:${detail}`;
      let geometry = geometries.get(key);
      if (!geometry) {
        geometry = buildAthleteGeometry(body, hair, detail);
        geometries.set(key, geometry);
      }
      return geometry;
    },
    dispose() {
      for (const geometry of geometries.values()) geometry.dispose();
      geometries.clear();
    },
  };
}

export type AthleteAssets = ReturnType<typeof createAthleteAssets>;

export type AthleteOptions = { look: Look; kit: Kit; number: number; fontFamily: string };

/**
 * Một vận động viên: một SkinnedMesh trên bộ xương humanoid, dựng hoàn toàn
 * bằng code. Màu da, tóc, đồng phục và số áo nằm trong một texture riêng của
 * người đó, còn hình học thì dùng chung.
 */
export function createAthlete(assets: AthleteAssets, { look, kit, number, fontFamily }: AthleteOptions) {
  const root = new Group();
  root.name = `Athlete_${number}`;
  const bones = createBones();
  const hairBones = createHairBones(bones.head);
  root.add(bones.hips);
  root.updateMatrixWorld(true);

  const all: Record<string, Bone> = { ...bones, ...hairBones };
  const skeleton = new Skeleton(SKIN_BONE_NAMES.map((name) => all[name]));
  const map = createAtlasTexture({ look, kit, number, fontFamily });
  const material = new MeshStandardMaterial({ map, roughness: 0.82 });
  const mesh = new SkinnedMesh(assets.getGeometry(look.body, look.hair, "near"), material);
  mesh.name = "Body";
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  // Tư thế thay đổi liên tục nên khung bao tĩnh sẽ cắt mất nhân vật.
  mesh.frustumCulled = false;
  mesh.bind(skeleton, new Matrix4());
  root.add(mesh);

  const spring = createHairSpring(hairBones, HAIR[look.hair].moves);

  return {
    root,
    bones: bones as Record<BoneName, Bone>,
    /** Chuyển động phụ (tóc). Gọi mỗi khung hình một lần, sau khi tư thế đã chốt. */
    update: spring.update,
    /** Nhìn xa thì đổi sang lưới ít tam giác hơn; bộ xương và texture giữ nguyên. */
    setDetail(detail: Detail) {
      mesh.geometry = assets.getGeometry(look.body, look.hair, detail);
    },
    setShadow(cast: boolean) {
      mesh.castShadow = cast;
    },
    dispose() {
      root.removeFromParent();
      skeleton.dispose();
      map.dispose();
      material.dispose();
    },
  };
}

export type Athlete = ReturnType<typeof createAthlete>;
