import { Group, PlaneGeometry, Vector3, type BufferGeometry } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { BARRIER, BAY, FLOOR, ROOM, STAND_HEIGHT } from "../dimensions";
import { createMesh, DRAW_ORDER, merge, QuadBuilder, tube, type Point } from "../geometry";
import type { ArenaMaterials } from "../materials";
import { CORNERS, PORTAL, portalTransform } from "./corner-frame";

const GAP = 0.9;
/** Camera thấp hơn mức này và đứng ngoài hàng rào thì bị hàng rào che mất chân nhân vật. */
const BARRIER_VIEW_HEIGHT = 3.2;

type BarrierSide = { axis: "x" | "z"; sign: number; geometry: BufferGeometry };

/** Hàng rào đệm quanh sàn, mỗi tấm khoảng 2 m, chừa lối ra vào. Bốn cạnh tách rời để ẩn riêng được. */
function buildBarriers(): BarrierSide[] {
  const { height, thickness } = BARRIER;

  const addRun = (builder: QuadBuilder, from: number, to: number, place: (s0: number, s1: number) => [Point, Point]) => {
    const panels = Math.max(1, Math.round((to - from) / 2));
    const length = (to - from) / panels;
    for (let i = 0; i < panels; i++) {
      const start = from + i * length;
      builder.box(...place(start + 0.006, start + length - 0.006), 1, 0.62);
    }
  };

  const halfX = FLOOR.length / 2;
  const halfZ = FLOOR.width / 2;
  return [-1, 1].flatMap((sign): BarrierSide[] => {
    const nearZ = sign * halfZ;
    const nearX = sign * halfX;
    const alongX = (s0: number, s1: number): [Point, Point] => [
      [s0, 0, Math.min(nearZ, nearZ + sign * thickness)],
      [s1, height, Math.max(nearZ, nearZ + sign * thickness)],
    ];
    const alongZ = (s0: number, s1: number): [Point, Point] => [
      [Math.min(nearX, nearX + sign * thickness), 0, s0],
      [Math.max(nearX, nearX + sign * thickness), height, s1],
    ];
    const [side, end] = [new QuadBuilder(), new QuadBuilder()];
    const gapX = 7.5;
    addRun(side, -halfX - thickness, -gapX - GAP / 2, alongX);
    addRun(side, -gapX + GAP / 2, gapX - GAP / 2, alongX);
    addRun(side, gapX + GAP / 2, halfX + thickness, alongX);
    const gapZ = 3;
    addRun(end, -halfZ, gapZ - GAP / 2, alongZ);
    addRun(end, gapZ + GAP / 2, halfZ, alongZ);
    return [{ axis: "z", sign, geometry: side.build() }, { axis: "x", sign, geometry: end.build() }];
  });
}

function buildBanners() {
  const banner = (x: number, z: number, rotation: number) =>
    new PlaneGeometry(1.75, 3.95).rotateY(rotation).translate(x, 7.05, z);
  const wallX = ROOM.halfLength - 0.06;
  const wallZ = ROOM.halfWidth - 0.06;
  return merge([
    ...[-3, -1, 1, 3].flatMap((bay) => [
      banner(bay * BAY, -wallZ, 0),
      banner(bay * BAY, wallZ, Math.PI),
    ]),
    ...[-1.5, 1.5].flatMap((bay) => [
      banner(-wallX, bay * BAY, Math.PI / 2),
      banner(wallX, bay * BAY, -Math.PI / 2),
    ]),
  ]);
}

/** Lan can trên cửa góc và biển "LỐI VÀO". */
function buildPortalDetails() {
  const rails: BufferGeometry[] = [];
  const signs: BufferGeometry[] = [];
  const half = PORTAL.diagonal / 2;

  for (const corner of CORNERS) {
    const toWorld = portalTransform(corner);
    const pipe = (from: Point, to: Point, radius: number) => rails.push(tube(toWorld(from), toWorld(to), radius, 8));
    const base = STAND_HEIGHT + 0.22;
    for (const y of [base + 0.4, base + 0.8]) pipe([-half, y, 0.06], [half, y, 0.06], 0.022);
    for (let i = 0; i <= 5; i++) {
      const a = -half + (i / 5) * half * 2;
      pipe([a, base, 0.06], [a, base + 0.8, 0.06], 0.02);
    }

    const center = new Vector3(...toWorld([0, PORTAL.height + 0.3, -0.155]));
    const facing = new Vector3(-corner.signX, 0, -corner.signZ);
    signs.push(
      new PlaneGeometry(1.1, 0.32).rotateY(Math.atan2(facing.x, facing.z)).translate(center.x, center.y, center.z),
    );
  }
  return { rails: merge(rails), signs: merge(signs) };
}

/** Arena_Props: hàng rào, cờ phướn, lan can, biển chỉ dẫn và bàn thư ký. */
export function createArenaProps(materials: ArenaMaterials) {
  const group = new Group();
  group.name = "Arena_Props";
  const portal = buildPortalDetails();
  const table = new RoundedBoxGeometry(0.7, 0.75, 1.2, 3, 0.03).translate(-FLOOR.length / 2 + 0.7, 0.375, 0);

  const barriers = buildBarriers().map(({ axis, sign, geometry }) => ({
    axis,
    sign,
    limit: (axis === "x" ? FLOOR.length : FLOOR.width) / 2,
    mesh: createMesh(`Barriers_${axis}${sign}`, geometry, materials.barrier, { order: DRAW_ORDER.prop }),
  }));
  group.add(
    ...barriers.map(({ mesh }) => mesh),
    createMesh("Banners", buildBanners(), materials.banner, { cast: false, order: DRAW_ORDER.stand }),
    // Lan can ở bốn góc nằm ngoài vùng bóng của đèn chính.
    createMesh("Portal_Rails", portal.rails, materials.rail, { cast: false, order: DRAW_ORDER.stand }),
    createMesh("Portal_Signs", portal.signs, materials.sign, { cast: false, receive: false, order: DRAW_ORDER.stand }),
    createMesh("Officials_Table", table, materials.paddedBlue, { order: DRAW_ORDER.prop }),
  );

  /** Ẩn cạnh hàng rào đứng chắn giữa camera và sân. Trả về true nếu có cạnh vừa ẩn hoặc hiện lại. */
  const updateCutaway = (camera: { x: number; y: number; z: number }) => {
    let hasChanged = false;
    for (const { axis, sign, limit, mesh } of barriers) {
      const isVisible = camera[axis] * sign < limit || camera.y > BARRIER_VIEW_HEIGHT;
      hasChanged ||= mesh.visible !== isVisible;
      mesh.visible = isVisible;
    }
    return hasChanged;
  };
  return { group, updateCutaway };
}
