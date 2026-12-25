import { Color, Group, Texture, type BufferGeometry, type Material, type Vector3 } from "three";
import { createArenaLighting } from "./assets/arena-lighting";
import { createArenaProps } from "./assets/arena-props";
import { createArenaStructure } from "./assets/arena-structure";
import { createConcreteBleachers } from "./assets/concrete-bleachers";
import { createNetSystem } from "./assets/net-system";
import { createRefereeStand } from "./assets/referee-stand";
import { createScoreboard } from "./assets/scoreboard";
import { createVolleyballCourt } from "./assets/volleyball-court";
import { ROOM } from "./dimensions";
import { createMaterials } from "./materials";

const NEUTRAL_FLOOR = new Color("#a3a5a8");

/**
 * Dựng toàn bộ nhà thi đấu. Không phụ thuộc React hay renderer, nên thêm `root`
 * vào scene nào cũng được. Lấy từng asset bằng `root.getObjectByName("Net_System")`.
 */
export function createArena({ fontFamily }: { fontFamily: string }) {
  const materials = createMaterials(fontFamily);
  const structure = createArenaStructure(materials);
  const net = createNetSystem(materials);
  const scoreboard = createScoreboard(materials);
  const lighting = createArenaLighting(materials);
  const props = createArenaProps(materials);

  const root = new Group();
  root.name = "Volleyball_Arena";
  root.add(
    structure.group,
    createVolleyballCourt(materials),
    createConcreteBleachers(materials),
    net.group,
    createRefereeStand(materials),
    scoreboard,
    lighting.group,
    props.group,
  );

  return {
    root,
    setNetHeight: net.setHeight,
    setNetDent: net.setDent,
    /** Bóng đổ của đèn chính: `autoUpdate`, `needsUpdate` quyết định khi nào shadow map được vẽ lại. */
    shadow: lighting.key.shadow,
    setShadowMapSize: lighting.setShadowMapSize,

    /** Mức lọc bất đẳng hướng của mọi bề mặt; thấp thì nhẹ máy hơn, sàn và bê tông nhìn xiên bị nhoè hơn. */
    setAnisotropy(level: number) {
      for (const material of Object.values(materials)) {
        for (const value of Object.values(material)) {
          if (!(value instanceof Texture) || value.anisotropy === level) continue;
          value.anisotropy = level;
          value.needsUpdate = true;
        }
      }
    },

    /**
     * Chạy `bake` với mặt sàn màu trung tính và không có quầng đèn. Nếu chụp
     * environment map bằng màu sàn thật, cả khán đài sẽ bị ám cam.
     */
    withNeutralFloor(bake: () => void) {
      const floors = [materials.court, materials.freeZone];
      const colors = floors.map(({ color }) => color.clone());
      floors.forEach(({ color }) => color.copy(NEUTRAL_FLOOR));
      lighting.glow.visible = false;
      bake();
      floors.forEach(({ color }, i) => color.copy(colors[i]));
      lighting.glow.visible = true;
    },

    /**
     * Ẩn những phần che mất sân: mái và tường khi nhìn từ bên ngoài, lưới khi đứng sát. Trả về true nếu
     * một vật đổ bóng (lưới, hàng rào) vừa ẩn hoặc hiện lại, tức là shadow map phải vẽ lại.
     */
    updateCutaway(camera: Vector3) {
      const { x, y, z } = camera;
      const hasNetChanged = net.updateCutaway(camera);
      const hasBarrierChanged = props.updateCutaway(camera);
      const isBelowRoof = y < ROOM.trussBottom;
      structure.roof.visible = isBelowRoof;
      lighting.fixtures.visible = isBelowRoof;
      for (const { object, outward } of structure.walls) {
        const limit = outward[0] !== 0 ? ROOM.halfLength : ROOM.halfWidth;
        object.visible = x * outward[0] + z * outward[2] < limit;
      }
      scoreboard.visible = x > -ROOM.halfLength;
      return hasNetChanged || hasBarrierChanged;
    },

    dispose() {
      const used = new Set<Material>(Object.values(materials));
      root.traverse((object) => {
        const { geometry, material } = object as { geometry?: BufferGeometry; material?: Material };
        geometry?.dispose();
        if (material) used.add(material);
        object.dispose();
      });
      for (const material of used) {
        for (const value of Object.values(material)) {
          if (value instanceof Texture) value.dispose();
        }
        material.dispose();
      }
    },
  };
}
