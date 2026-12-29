import { BoxGeometry, Group, type BufferGeometry } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { COURT, NET } from "../dimensions";
import { createMesh, DRAW_ORDER, merge, tube, type Point } from "../geometry";
import type { ArenaMaterials } from "../materials";

const PLATFORM_Y = 1.72;

/** Thu nhỏ dần về phía trên để thân bục có dáng hình thang như concept. */
function taper(geometry: BufferGeometry, height: number, amount: number) {
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const scale = 1 - amount * (position.getY(i) / height);
    position.setXYZ(i, position.getX(i) * scale, position.getY(i), position.getZ(i) * scale);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** Referee_Stand: bục trọng tài đặt ngoài cột lưới, ghế quay mặt vào sân (-Z). */
export function createRefereeStand(materials: ArenaMaterials) {
  const group = new Group();
  group.name = "Referee_Stand";
  group.position.set(0, 0, COURT.width / 2 + NET.postOffset + 1.12);

  const body = [
    new RoundedBoxGeometry(1.02, 0.07, 0.96, 2, 0.02).translate(0, 0.045, 0),
    taper(new RoundedBoxGeometry(0.7, 0.8, 0.64, 3, 0.03).translate(0, 0.48, 0), PLATFORM_Y, 0.16),
    taper(new RoundedBoxGeometry(0.7, 0.8, 0.64, 3, 0.03).translate(0, 1.29, 0), PLATFORM_Y, 0.16),
    new BoxGeometry(0.7, 0.05, 0.66).translate(0, PLATFORM_Y, 0),
    new RoundedBoxGeometry(0.44, 0.09, 0.4, 3, 0.03).translate(0, 2.02, 0.02),
    new RoundedBoxGeometry(0.42, 0.56, 0.08, 3, 0.035).rotateX(0.1).translate(0, 2.36, 0.24),
    new BoxGeometry(0.1, 0.26, 0.1).translate(0, 1.86, 0.04),
  ];

  const frame: BufferGeometry[] = [];
  const pipe = (from: Point, to: Point, radius = 0.018) => frame.push(tube(from, to, radius));
  const topY = 2.78;
  pipe([-0.31, topY, 0.3], [0.31, topY, 0.3]);
  for (const x of [-0.31, 0.31]) {
    pipe([x, PLATFORM_Y, 0.3], [x, topY, 0.3]);
    pipe([x, 2.24, 0.3], [x, 2.24, -0.26]);
    pipe([x, PLATFORM_Y, -0.26], [x, 2.24, -0.26]);
  }

  // Thang leo bên +X, hai thanh chống đối xứng bên -X.
  const railTop = 0.33;
  const railBottom = 0.62;
  for (const z of [-0.22, 0.22]) {
    pipe([railBottom, 0.03, z], [railTop, 2.24, z], 0.02);
    pipe([-0.5, 0.06, z], [-railTop, PLATFORM_Y, z], 0.02);
  }
  for (let y = 0.3; y < PLATFORM_Y; y += 0.28) {
    const x = railBottom + ((railTop - railBottom) * y) / 2.24;
    pipe([x, y, -0.22], [x, y, 0.22], 0.016);
  }

  group.add(createMesh("Stand", merge([...body, ...frame]), materials.paddedBlue, { order: DRAW_ORDER.prop }));
  return group;
}
