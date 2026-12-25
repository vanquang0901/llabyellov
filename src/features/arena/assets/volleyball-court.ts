import { Group, PlaneGeometry } from "three";
import { COURT, FLOOR } from "../dimensions";
import { createMesh, DRAW_ORDER, merge } from "../geometry";
import type { ArenaMaterials } from "../materials";

const HALF_LENGTH = COURT.length / 2;
const HALF_WIDTH = COURT.width / 2;
const LINE = COURT.lineWidth;

/** Mặt phẳng nằm ngang, UV theo mét (1 ô vinyl = 2 m). */
function flat(length: number, width: number, x: number, y: number, z: number) {
  const geometry = new PlaneGeometry(length, width).rotateX(-Math.PI / 2).translate(x, y, z);
  const position = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, position.getX(i) / 2, position.getZ(i) / 2);
  return geometry;
}

/** Volleyball_Court: sân 18 × 9 m, vùng tự do và toàn bộ vạch theo luật FIVB. */
export function createVolleyballCourt(materials: ArenaMaterials) {
  const group = new Group();
  group.name = "Volleyball_Court";

  const y = 0.008;
  const line = (length: number, width: number, x: number, z: number) => flat(length, width, x, y, z);
  // Vạch nằm trọn trong kích thước sân nên tâm vạch lùi vào nửa bề rộng.
  const lines = [
    line(COURT.length, LINE, 0, HALF_WIDTH - LINE / 2),
    line(COURT.length, LINE, 0, -HALF_WIDTH + LINE / 2),
    line(LINE, COURT.width, HALF_LENGTH - LINE / 2, 0),
    line(LINE, COURT.width, -HALF_LENGTH + LINE / 2, 0),
    line(LINE, COURT.width, 0, 0),
  ];

  for (const end of [-1, 1]) {
    const attackX = end * (COURT.attackLine - LINE / 2);
    lines.push(line(LINE, COURT.width, attackX, 0));

    for (const side of [-1, 1]) {
      // Vạch tấn công kéo dài: 5 nét đứt 15 cm, cách nhau 20 cm.
      for (let i = 0; i < 5; i++) {
        lines.push(line(LINE, 0.15, attackX, side * (HALF_WIDTH + 0.2 + 0.075 + i * 0.35)));
      }
      // Vạch giới hạn khu phát bóng: dài 15 cm, sau vạch cuối sân 20 cm.
      lines.push(line(0.15, LINE, end * (HALF_LENGTH + 0.2 + 0.075), side * (HALF_WIDTH - LINE / 2)));
    }
  }

  group.add(
    createMesh("Free_Zone", flat(FLOOR.length, FLOOR.width, 0, 0, 0), materials.freeZone, { cast: false, order: DRAW_ORDER.floor }),
    createMesh("Court_Surface", flat(COURT.length, COURT.width, 0, y / 2, 0), materials.court, { cast: false, order: DRAW_ORDER.court }),
    createMesh("Court_Lines", merge(lines), materials.line, { cast: false, order: DRAW_ORDER.line }),
  );
  return group;
}
