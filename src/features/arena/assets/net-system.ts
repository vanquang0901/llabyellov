import { BoxGeometry, Group, PlaneGeometry, type BufferGeometry } from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { COURT, NET, NET_HEIGHTS, type NetHeight } from "../dimensions";
import { createMesh, DRAW_ORDER, merge, tube } from "../geometry";
import type { ArenaMaterials } from "../materials";

const POST_Z = COURT.width / 2 + NET.postOffset;
const SIDELINE_Z = COURT.width / 2;
/** Chia nhỏ tấm lưới để uốn được khi bóng tỳ vào. */
const NET_SEGMENTS = { length: 96, depth: 10 };
const CAMERA_CLEARANCE = 0.9;
const DENT_RADIUS = { along: 0.55, down: 0.38 };

/** Hai cột lưới cùng đệm bọc, gộp chung một lệnh vẽ. */
function buildPosts() {
  return merge(
    [-1, 1].flatMap((side) => {
      const z = side * POST_Z;
      return [
        new RoundedBoxGeometry(0.34, 1.2, 0.34, 3, 0.035).translate(0, 0.62, z),
        new RoundedBoxGeometry(0.34, 0.72, 0.34, 3, 0.035).translate(0, 1.59, z),
        tube([0, 0, z], [0, NET.postHeight, z], 0.055, 20),
        tube([0, NET.postHeight, z], [0, NET.postHeight + 0.03, z], 0.07, 20),
      ];
    }),
  );
}

/** Các khoanh đỏ và trắng của hai ăng-ten, toạ độ tính từ mép trên lưới. */
function buildAntennas() {
  const stripe = 0.1;
  const count = Math.round((NET.depth + NET.antennaAbove) / stripe);
  const red: BufferGeometry[] = [];
  const white: BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const z = side * (SIDELINE_Z + 0.01);
    for (let i = 0; i < count; i++) {
      const bottom = -NET.depth + i * stripe;
      (i % 2 === 0 ? white : red).push(tube([0.02, bottom, z], [0.02, bottom + stripe, z], 0.011, 8));
    }
  }
  return { red, white };
}

/** Số đỉnh của một hình sau khi `merge` tách nó thành từng tam giác rời. */
const countMergedVertices = (geometry: BufferGeometry) => geometry.index?.count ?? geometry.getAttribute("position").count;

/** Net_System: lưới, cột bọc đệm và ăng-ten. Đổi chiều cao bằng `setHeight`. */
export function createNetSystem(materials: ArenaMaterials) {
  const group = new Group();
  group.name = "Net_System";

  // Gốc toạ độ của nhóm này nằm ở mép trên lưới.
  const net = new Group();
  net.name = "Net";

  const meshGeometry = new PlaneGeometry(NET.length, NET.depth, NET_SEGMENTS.length, NET_SEGMENTS.depth).rotateY(Math.PI / 2).translate(0, -NET.depth / 2, 0);
  const uv = meshGeometry.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * NET.length * 10, uv.getY(i) * NET.depth * 10);

  const band = (height: number, length: number, y: number, z: number) =>
    new BoxGeometry(0.018, height, length, 1, 1, length > 1 ? NET_SEGMENTS.length : 1).translate(0, y, z);
  const bands = [
    band(0.07, NET.length, -0.035, 0),
    band(0.05, NET.length, -NET.depth + 0.025, 0),
    ...[-1, 1].flatMap((side) => [
      band(NET.depth, 0.05, -NET.depth / 2, side * (SIDELINE_Z - 0.025)),
      band(NET.depth, 0.04, -NET.depth / 2, side * (NET.length / 2 - 0.02)),
    ]),
  ];
  const cables = [-1, 1].flatMap((side) =>
    [-0.035, -NET.depth + 0.025].map((y) =>
      tube([0, y, side * (NET.length / 2)], [0, y, side * POST_Z], 0.008, 6),
    ),
  );

  // Khoanh trắng của ăng-ten cùng vật liệu với băng viền nên vẽ chung; chúng nằm sau các đỉnh của băng viền.
  const antennas = buildAntennas();
  const bandGeometry = merge([...bands, ...antennas.white]);
  const bandVertices = bands.reduce((sum, geometry) => sum + countMergedVertices(geometry), 0);
  net.add(
    createMesh("Net_Mesh", meshGeometry, materials.netMesh, { cast: false, receive: false }),
    createMesh("Net_Bands", bandGeometry, materials.netBand, { order: DRAW_ORDER.prop }),
    createMesh("Net_Cables", merge(cables), materials.rail, { order: DRAW_ORDER.prop }),
    createMesh("Antenna_Red", merge(antennas.red), materials.antennaRed, { order: DRAW_ORDER.prop }),
  );
  group.add(net, createMesh("Net_Posts", buildPosts(), materials.paddedBlue, { order: DRAW_ORDER.prop }));

  const setHeight = (height: NetHeight) => {
    net.position.y = NET_HEIGHTS[height];
  };
  setHeight("men");

  // Chỉ tấm lưới và băng viền bị uốn; ăng-ten cứng nên đứng yên.
  const soft = [[meshGeometry, meshGeometry.getAttribute("position").count] as const, [bandGeometry, bandVertices] as const].map(([geometry, count]) => {
    const position = geometry.getAttribute("position");
    return { position, count, restX: Float32Array.from({ length: count }, (_, i) => position.getX(i)) };
  });
  let isDented = false;
  /** Uốn lưới quanh điểm bóng tỳ vào. `x` là độ lún, `y` tính từ mép trên lưới. */
  const setDent = ({ x, y, z }: { x: number; y: number; z: number }) => {
    const amount = Math.abs(x) < 1e-3 ? 0 : x;
    if (amount === 0 && !isDented) return;
    isDented = amount !== 0;
    for (const { position, count, restX } of soft) {
      for (let i = 0; i < count; i++) {
        const along = (position.getZ(i) - z) / DENT_RADIUS.along;
        const down = (position.getY(i) - Math.min(0, y)) / DENT_RADIUS.down;
        position.setX(i, restX[i] + amount * Math.exp(-along * along - down * down));
      }
      position.needsUpdate = true;
    }
  };

  /** Camera kề sát lưới thì mắt lưới che kín khung hình, nên tạm ẩn lưới đi. Trả về true nếu lưới vừa ẩn hoặc hiện lại. */
  const updateCutaway = ({ x, y, z }: { x: number; y: number; z: number }) => {
    const isBeside = Math.abs(z) < NET.length / 2 + CAMERA_CLEARANCE && y < net.position.y + CAMERA_CLEARANCE;
    const isVisible = !(isBeside && Math.abs(x) < CAMERA_CLEARANCE);
    const hasChanged = net.visible !== isVisible;
    net.visible = isVisible;
    return hasChanged;
  };
  return { group, setHeight, setDent, updateCutaway };
}
