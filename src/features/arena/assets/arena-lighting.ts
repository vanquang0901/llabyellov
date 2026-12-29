import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  CylinderGeometry,
  DirectionalLight,
  Float32BufferAttribute,
  Group,
  HemisphereLight,
  MathUtils,
  Points,
  PointsMaterial,
  Vector3,
} from "three";
import { BAY, ROOM, STAND_FRONT } from "../dimensions";
import { createMesh, DRAW_ORDER, merge } from "../geometry";
import type { ArenaMaterials } from "../materials";
import { createGlowTexture } from "../textures";

const TILT = MathUtils.degToRad(32);
/** Đèn chính rọi từ điểm này về giữa sân. */
export const KEY_LIGHT_POSITION = [5, 24, -6] as const;

/** Vùng có vật chuyển động đổ bóng: sàn đấu và lối đi quanh sàn, cao tới tầm tay chắn bóng. Mét. */
export const SHADOW_VOLUME = { halfLength: STAND_FRONT.x, halfWidth: STAND_FRONT.z, height: 3.6 };
/** Chừa thêm quanh vùng đó để mép bóng nhoè không bị cắt, mét. */
const SHADOW_MARGIN = 0.15;
/** Cạnh dài của shadow map ở mức đồ hoạ cao nhất. */
export const FULL_SHADOW_SIZE = 2048;
/** Độ nhoè mép bóng tính bằng texel của cỡ đầy đủ; cỡ nhỏ hơn thì giảm theo để mép bóng rộng như cũ. */
const SHADOW_BLUR = 5;

/**
 * Xoay khối chiếu của đèn cho thẳng theo sân rồi thu vừa khít `SHADOW_VOLUME`: mọi texel đều nằm ở chỗ
 * có người và bóng, bốn góc sàn không bị hụt. Trả về tỉ lệ cao trên rộng của khối chiếu.
 */
function fitShadowCamera(key: DirectionalLight) {
  const camera = key.shadow.camera;
  camera.up.set(0, 0, -1);
  camera.position.copy(key.position);
  camera.lookAt(key.target.position);
  camera.updateMatrixWorld();

  const { halfLength, halfWidth, height } = SHADOW_VOLUME;
  const corner = new Vector3();
  let [left, right, bottom, top] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const x of [-halfLength, halfLength]) {
    for (const y of [0, height]) {
      for (const z of [-halfWidth, halfWidth]) {
        corner.set(x, y, z).applyMatrix4(camera.matrixWorldInverse);
        [left, right] = [Math.min(left, corner.x), Math.max(right, corner.x)];
        [bottom, top] = [Math.min(bottom, corner.y), Math.max(top, corner.y)];
      }
    }
  }
  Object.assign(camera, {
    left: left - SHADOW_MARGIN, right: right + SHADOW_MARGIN, bottom: bottom - SHADOW_MARGIN, top: top + SHADOW_MARGIN, near: 8, far: 36,
  });
  camera.updateProjectionMatrix();
  return (camera.top - camera.bottom) / (camera.right - camera.left);
}

type LampPosition = [x: number, z: number];

function getLampPositions() {
  const positions: LampPosition[] = [];
  for (let bay = -3; bay <= 3; bay++) {
    for (const z of [-11.5, -5.7, 5.7, 11.5]) {
      positions.push([bay * BAY - 0.5, z], [bay * BAY + 0.5, z]);
    }
  }
  return positions;
}

/** Arena_Lighting: đèn pha treo dưới dàn mái và nguồn sáng thật của cảnh. */
export function createArenaLighting(materials: ArenaMaterials) {
  const group = new Group();
  group.name = "Arena_Lighting";

  const lampY = ROOM.trussBottom - 0.5;
  const lamps = getLampPositions();
  // Đèn pha nghiêng về phía sân; gốc của mỗi đèn là tâm mặt kính.
  const aim = (geometry: BufferGeometry, [x, z]: LampPosition) =>
    geometry.rotateX(Math.sign(z) * TILT).translate(x, lampY, z);
  const housings = lamps.flatMap((lamp) => [
    aim(new CylinderGeometry(0.2, 0.31, 0.2, 24).translate(0, 0.105, 0), lamp),
    new BoxGeometry(0.05, 0.4, 0.05).translate(lamp[0], lampY + 0.3, lamp[1]),
  ]);
  const lenses = lamps.map((lamp) => aim(new CircleGeometry(0.28, 24).rotateX(Math.PI / 2), lamp));

  const glowGeometry = new BufferGeometry();
  glowGeometry.setAttribute(
    "position",
    new Float32BufferAttribute(lamps.flatMap(([x, z]) => [x, lampY - 0.12, z]), 3),
  );
  const glow = new Points(
    glowGeometry,
    new PointsMaterial({
      map: createGlowTexture(),
      size: 3.4,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: AdditiveBlending,
    }),
  );
  glow.name = "Lamp_Glow";

  // Hàng chục đèn pha được gộp thành một nguồn chính đổ bóng và một nguồn nền.
  const key = new DirectionalLight("#fffaf4", 1.75);
  key.name = "Key_Light";
  key.position.set(...KEY_LIGHT_POSITION);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.03;
  const shadowAspect = fitShadowCamera(key);

  /** `size` là cạnh dài của shadow map; 0 là tắt bóng đổ và trả lại bộ nhớ của nó. */
  const setShadowMapSize = (size: number) => {
    key.castShadow = size > 0;
    if (size > 0) {
      key.shadow.mapSize.set(size, Math.ceil((size * shadowAspect) / 16) * 16);
      key.shadow.radius = (SHADOW_BLUR * size) / FULL_SHADOW_SIZE;
    } else if (key.shadow.map) {
      key.shadow.dispose();
      key.shadow.map = null;
    }
    key.shadow.needsUpdate = true;
  };
  setShadowMapSize(FULL_SHADOW_SIZE);

  const fixtures = new Group();
  fixtures.name = "Lamp_Fixtures";
  fixtures.add(
    createMesh("Lamp_Housings", merge(housings), materials.steel, { cast: false, receive: false, order: DRAW_ORDER.shell }),
    createMesh("Lamp_Lenses", merge(lenses), materials.lamp, { cast: false, receive: false, order: DRAW_ORDER.shell }),
    glow,
  );

  group.add(fixtures, key, new HemisphereLight("#ffffff", "#c4c0be", 1.9));
  return { group, fixtures, glow, key, setShadowMapSize };
}
