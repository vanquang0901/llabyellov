import { BoxGeometry, Group, InstancedMesh, Object3D, PlaneGeometry, Vector3 } from "three";
import { BAY, ROOM, STAND_DEPTH, STAND_HEIGHT } from "../dimensions";
import { createMesh, DRAW_ORDER, QuadBuilder, SIDES, type Point, type Side } from "../geometry";
import type { ArenaMaterials } from "../materials";
import { CORNER_SIZE, CORNERS, PORTAL, portalTransform } from "./corner-frame";

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** Tường tối dần ở góc phòng, sát mái và chân tường. */
function wallShade(s: number, y: number, halfSpan: number) {
  const corner = Math.min(1, 0.72 + ((halfSpan - Math.abs(s)) / 3) * 0.28);
  const ceiling = y > 8 ? 1 - ((y - 8) / (ROOM.height - 8)) * 0.6 : 1;
  const foot = y < 5.4 ? 0.72 + ((y - STAND_HEIGHT) / (5.4 - STAND_HEIGHT)) * 0.28 : 1;
  return corner * ceiling * Math.max(0.6, foot);
}

function buildWall(side: Side) {
  const isLongSide = side.outward[2] !== 0;
  const halfSpan = isLongSide ? ROOM.halfLength : ROOM.halfWidth;
  const builder = new QuadBuilder(side.toWorld);
  const inward: Point = [0, 0, -1];

  const columns = 24;
  const heights = [0, STAND_HEIGHT, 4.6, 5.4, 8, 9, 10, 11, ROOM.height];
  for (let i = 0; i < columns; i++) {
    const s0 = -halfSpan + (i / columns) * halfSpan * 2;
    const s1 = -halfSpan + ((i + 1) / columns) * halfSpan * 2;
    for (let j = 1; j < heights.length; j++) {
      const [y0, y1] = [heights[j - 1], heights[j]];
      builder.quad([[s0, y0, STAND_DEPTH], [s1, y0, STAND_DEPTH], [s1, y1, STAND_DEPTH], [s0, y1, STAND_DEPTH]], inward, [
        wallShade(s0, y0, halfSpan), wallShade(s1, y0, halfSpan), wallShade(s1, y1, halfSpan), wallShade(s0, y1, halfSpan),
      ]);
    }
  }

  // Tường dài: cột giữa các khoang. Tường đầu sân: chừa khoang giữa rộng gấp đôi cho bảng điểm.
  const firstPillar = isLongSide ? BAY / 2 : BAY;
  const pillars = range(0, 3).map((i) => firstPillar + i * BAY).filter((s) => s < halfSpan - 0.5);
  for (const s of pillars.flatMap((p) => [-p, p])) {
    builder.box([s - 0.3, STAND_HEIGHT, STAND_DEPTH - 0.4], [s + 0.3, 8, STAND_DEPTH], 1.06, 0.8);
    builder.box([s - 0.3, 8, STAND_DEPTH - 0.4], [s + 0.3, ROOM.height, STAND_DEPTH], 0.5, 1.06);
  }
  // Gờ bê tông chạy quanh chân tường phía sau lối đi trên cùng.
  builder.box([-halfSpan, STAND_HEIGHT, STAND_DEPTH - 0.18], [halfSpan, STAND_HEIGHT + 0.85, STAND_DEPTH], 0.92, 0.55);
  return builder.build();
}

/** Nền bê tông và bốn góc: tường chéo có cửa vào, phía trên là sàn nối các lối đi trên cùng. */
function buildBase() {
  const wall = new QuadBuilder().box([-ROOM.halfLength, -0.3, -ROOM.halfWidth], [ROOM.halfLength, -0.01, ROOM.halfWidth], 0.72);
  const voids = new QuadBuilder();
  const { halfWidth, height, depth, diagonal, setback } = PORTAL;
  const half = diagonal / 2;
  const front: Point = [0, 0, -1];

  for (const corner of CORNERS) {
    const top = STAND_HEIGHT;
    wall.use(portalTransform(corner));
    for (const side of [-1, 1]) {
      const [edge, jamb] = [side * half, side * halfWidth];
      wall.quad([[edge, 0, 0], [jamb, 0, 0], [jamb, top, 0], [edge, top, 0]], front, [0.55, 0.7, 1, 0.8]);
      wall.quad([[jamb, 0, 0], [jamb, 0, depth], [jamb, height, depth], [jamb, height, 0]], [-side, 0, 0], [0.7, 0.2, 0.15, 0.55]);
      wall.box([jamb - (side < 0 ? 0.35 : 0), 0, -0.14], [jamb + (side > 0 ? 0.35 : 0), height + 0.6, 0], 1.08, 0.7);
    }
    wall.quad([[-halfWidth, height, 0], [halfWidth, height, 0], [halfWidth, top, 0], [-halfWidth, top, 0]], front, 0.95);
    wall.quad([[-halfWidth, height, 0], [halfWidth, height, 0], [halfWidth, height, depth], [-halfWidth, height, depth]], [0, -1, 0], [0.45, 0.45, 0.12, 0.12]);
    wall.box([-halfWidth, height, -0.14], [halfWidth, height + 0.6, 0], 1.08, 0.9);
    // Gờ chắn mép sàn trên, làm chân cho lan can.
    wall.box([-half, top, -0.04], [half, top + 0.22, 0.16], 1.12, 0.9);

    voids.use(portalTransform(corner));
    voids.quad([[-halfWidth, 0, depth], [halfWidth, 0, depth], [halfWidth, height, depth], [-halfWidth, height, depth]], front);

    const deck = corner.toWorld;
    const up: Point = [0, 1, 0];
    const size = CORNER_SIZE;
    wall.use(deck);
    wall.quad([[0, top, setback], [setback, top, 0], [size, top, 0], [size, top, size]], up, [1, 1, 0.9, 0.7]);
    wall.quad([[0, top, setback], [size, top, size], [0, top, size], [0, top, setback]], up, [1, 0.7, 0.9, 1]);
    wall.quad([[size, 0, 0], [size, 0, size], [size, top, size], [size, top, 0]], [1, 0, 0]);
    wall.quad([[0, 0, size], [size, 0, size], [size, top, size], [0, top, size]], [0, 0, 1]);
  }
  return { concrete: wall.build(), voids: voids.build() };
}

type Member = [from: Point, to: Point, thickness: number];

/** Dàn thép mái: dàn chính theo Z tại mỗi khoang, dàn phụ và xà gồ theo X. */
function getTrussMembers() {
  const members: Member[] = [];
  const { trussBottom: low, trussTop: high, halfLength, halfWidth } = ROOM;
  const panels = 12;
  const stepZ = (halfWidth * 2) / panels;
  const nodeZ = range(0, panels).map((i) => -halfWidth + i * stepZ);
  const frames = [-halfLength + 0.1, ...range(-3, 3).map((i) => i * BAY), halfLength - 0.1];

  for (const x of frames) {
    members.push([[x, low, -halfWidth], [x, low, halfWidth], 0.17], [[x, high, -halfWidth], [x, high, halfWidth], 0.17]);
    nodeZ.forEach((z, i) => {
      members.push([[x, low, z], [x, high, z], 0.08]);
      const next = nodeZ[i + 1];
      if (next === undefined) return;
      members.push(i % 2 === 0 ? [[x, low, z], [x, high, next], 0.09] : [[x, high, z], [x, low, next], 0.09]);
    });
  }

  nodeZ.forEach((z, i) => {
    members.push([[-halfLength, high + 0.12, z], [halfLength, high + 0.12, z], 0.1]);
    if (i % 3 !== 0) return;
    members.push([[-halfLength, low, z], [halfLength, low, z], 0.12]);
    frames.slice(1).forEach((x1, bay) => {
      const x0 = frames[bay];
      const middle = (x0 + x1) / 2;
      members.push([[x0, low, z], [middle, high, z], 0.08], [[middle, high, z], [x1, low, z], 0.08]);
    });
  });

  // Giằng chéo nằm ngang ở cánh dưới, cách một khoang một lần.
  frames.slice(1).forEach((x1, bay) => {
    if (bay % 2 !== 0) return;
    for (let i = 0; i < panels; i += 3) {
      const [z0, z1] = [nodeZ[i], nodeZ[i + 3]];
      members.push([[frames[bay], low, z0], [x1, low, z1], 0.06], [[frames[bay], low, z1], [x1, low, z0], 0.06]);
    }
  });
  return members;
}

function createRoof(materials: ArenaMaterials) {
  const roof = new Group();
  roof.name = "Roof";

  const members = getTrussMembers();
  const trusses = new InstancedMesh(new BoxGeometry(1, 1, 1), materials.steel, members.length);
  trusses.name = "Roof_Trusses";
  trusses.renderOrder = DRAW_ORDER.shell;
  const dummy = new Object3D();
  members.forEach(([from, to, thickness], i) => {
    const start = new Vector3(...from);
    const end = new Vector3(...to);
    dummy.position.copy(start).lerp(end, 0.5);
    dummy.lookAt(end);
    dummy.scale.set(thickness, thickness, start.distanceTo(end));
    dummy.updateMatrix();
    trusses.setMatrixAt(i, dummy.matrix);
  });

  const deck = new PlaneGeometry(ROOM.halfLength * 2, ROOM.halfWidth * 2).rotateX(Math.PI / 2).translate(0, ROOM.height, 0);
  roof.add(trusses, createMesh("Roof_Deck", deck, materials.roof, { cast: false, receive: false, order: DRAW_ORDER.roof }));
  return roof;
}

/** Arena_Structure: nền, tường, bốn góc có cửa vào và mái dàn thép. */
export function createArenaStructure(materials: ArenaMaterials) {
  const group = new Group();
  group.name = "Arena_Structure";

  const walls = SIDES.map((side) => {
    const wall = createMesh(`Wall_${side.name}`, buildWall(side), materials.wall, { cast: false, order: DRAW_ORDER.shell });
    group.add(wall);
    return { object: wall, outward: side.outward };
  });

  const base = buildBase();
  const roof = createRoof(materials);
  group.add(
    // Nền và bốn góc nằm ngoài vùng bóng của đèn chính nên không cần vẽ vào shadow map.
    createMesh("Concrete_Base", base.concrete, materials.concrete, { cast: false, order: DRAW_ORDER.stand }),
    createMesh("Portal_Voids", base.voids, materials.dark, { cast: false, receive: false, order: DRAW_ORDER.stand }),
    roof,
  );
  return { group, walls, roof };
}
