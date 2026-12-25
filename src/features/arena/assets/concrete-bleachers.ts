import { Group } from "three";
import { STAND, STAND_DEPTH, STAND_HEIGHT } from "../dimensions";
import { createMesh, DRAW_ORDER, QuadBuilder, SIDES, type Point } from "../geometry";
import type { ArenaMaterials } from "../materials";

const { rows, tread, riser, aisleWidth } = STAND;
const PARAPET_THICKNESS = 0.24;
/** Mép nhô sáng ở mũi bậc, giúp đọc được từng bậc từ xa. */
const NOSING = 0.05;

/** Chia cạnh khán đài thành các đoạn ngồi và lối cầu thang (hai đầu và giữa). */
function getSegments(halfSpan: number) {
  const aisle = aisleWidth / 2;
  const cuts = [-halfSpan, -halfSpan + aisleWidth, -aisle, aisle, halfSpan - aisleWidth, halfSpan];
  return cuts.slice(1).map((end, i) => ({ start: cuts[i], end, isAisle: i % 2 === 0 }));
}

function addStand(builder: QuadBuilder, halfSpan: number) {
  const front: Point = [0, 0, -1];
  const up: Point = [0, 1, 0];

  for (const { start, end, isAisle } of getSegments(halfSpan)) {
    const tone = isAisle ? 1.14 : 1;

    for (let row = 0; row < rows; row++) {
      const near = row * tread;
      const far = row === rows - 1 ? STAND_DEPTH : near + tread;
      const bottom = row * riser;
      const top = bottom + riser;
      const strip = (from: number, to: number, fromShade: number, toShade: number) =>
        builder.quad([[start, top, from], [end, top, from], [end, top, to], [start, top, to]], up, [
          fromShade * tone, fromShade * tone, toShade * tone, toShade * tone,
        ]);

      builder.quad([[start, bottom, near], [end, bottom, near], [end, top, near], [start, top, near]], front, [
        0.5 * tone, 0.5 * tone, 0.82 * tone, 0.82 * tone,
      ]);
      strip(near, near + NOSING, 1.2, 1.2);
      strip(near + NOSING, far - 0.3, 1, 0.96);
      strip(far - 0.3, far, 0.96, 0.55);

      // Bậc phụ cao bằng nửa hàng ghế để cầu thang bước vừa chân.
      if (isAisle) {
        builder.box([start, bottom, near - tread / 2], [end, bottom + riser / 2, near], 1.18, 0.7);
      }
    }
  }

  const span = halfSpan + PARAPET_THICKNESS;
  builder.quad(
    [[-span, 0, STAND_DEPTH], [span, 0, STAND_DEPTH], [span, STAND_HEIGHT, STAND_DEPTH], [-span, STAND_HEIGHT, STAND_DEPTH]],
    [0, 0, 1],
  );

  addParapets(builder, halfSpan);
}

/** Vách nghiêng ở hai đầu khối khán đài, chạy theo độ dốc của bậc. */
function addParapets(builder: QuadBuilder, halfSpan: number) {
  const lastRiser = (rows - 1) * tread;
  const profile: [depth: number, height: number][] = [
    [-0.14, 1],
    [0, 1.02],
    [lastRiser, STAND_HEIGHT + 0.8],
    [STAND_DEPTH, STAND_HEIGHT + 0.8],
  ];

  for (const side of [-1, 1]) {
    const inner = side * halfSpan;
    const outer = side * (halfSpan + PARAPET_THICKNESS);
    const [firstDepth, firstHeight] = profile[0];
    builder.quad(
      [[inner, 0, firstDepth], [outer, 0, firstDepth], [outer, firstHeight, firstDepth], [inner, firstHeight, firstDepth]],
      [0, 0, -1],
      [0.6, 0.6, 1, 1],
    );
    for (let i = 1; i < profile.length; i++) {
      const [d0, h0] = profile[i - 1];
      const [d1, h1] = profile[i];
      builder.quad([[inner, h0, d0], [outer, h0, d0], [outer, h1, d1], [inner, h1, d1]], [0, 1, -0.3], 1.15);
      for (const [s, facing] of [[inner, -side], [outer, side]]) {
        builder.quad([[s, 0, d0], [s, 0, d1], [s, h1, d1], [s, h0, d0]], [facing, 0, 0], [0.6, 0.6, 0.95, 0.95]);
      }
    }
  }
}

/** Concrete_Bleachers: bốn khối khán đài bê tông liền khối, không ghế, gộp chung một lệnh vẽ. */
export function createConcreteBleachers(materials: ArenaMaterials) {
  const group = new Group();
  group.name = "Concrete_Bleachers";
  const builder = new QuadBuilder();
  for (const { halfSpan, toWorld } of SIDES) addStand(builder.use(toWorld), halfSpan);
  group.add(createMesh("Bleachers", builder.build(), materials.concrete, { order: DRAW_ORDER.stand }));
  return group;
}
