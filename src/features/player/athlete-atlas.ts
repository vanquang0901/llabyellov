import type { Texture } from "three";
import { createCanvas, toTexture } from "@/features/arena/textures";
import { JERSEY } from "./body-shape";
import { getLightness, mixColors, type Kit, type Look } from "./look";
import type { Uv } from "./skin-builder";

/**
 * Mỗi vận động viên có đúng một texture nhỏ: hai mặt áo (vệt chéo, viền, số áo)
 * ở trên và bảng màu ở dưới. Lưới da chỉ trỏ UV vào đây, nên đổi màu da, tóc,
 * đồng phục hay số áo chỉ là vẽ lại texture, không đụng tới hình học.
 */
export const ATLAS_SIZE = 512;

const PANEL = { width: 252, height: 400, backLeft: 260 };
/** Phần thân mà mặt áo phủ, mét: nửa bề ngang và hai mép dưới, trên. */
const SPAN = { half: 0.19, bottom: JERSEY.hem - 0.01, top: JERSEY.top + 0.015 };
const CELL = { width: 56, height: 56, top: 400, columns: 9 };

const SWATCHES = [
  "skin", "hair", "brow", "eye", "iris", "shine", "mouth", "jersey", "trim",
  "shorts", "stripe", "pads", "sock", "band", "shoe", "accent", "sole",
] as const;
export type SwatchName = (typeof SWATCHES)[number];

const INK = "#23262e";
/** Áo sáng hơn mức này thì viền, số và vệt chéo đổi sang màu sẫm cho dễ đọc. */
const LIGHT = 0.7;
const WHITE = "#ffffff";

type Point = readonly [x: number, y: number];
/** Đa giác tô đặc hoặc một dòng chữ canh giữa tại `at`, toạ độ điểm ảnh. */
export type AtlasShape =
  | { color: string; points: Point[] }
  | { color: string; text: string; at: Point; size: number };

const toUv = ([x, y]: Point): Uv => [x / ATLAS_SIZE, 1 - y / ATLAS_SIZE];

/** Tâm ô màu: mọi đỉnh của một tam giác trỏ vào cùng một điểm nên màu luôn phẳng, kể cả khi nhìn xa. */
export function swatchUv(name: SwatchName): Uv {
  const index = SWATCHES.indexOf(name);
  return toUv([(index % CELL.columns + 0.5) * CELL.width, CELL.top + (Math.floor(index / CELL.columns) + 0.5) * CELL.height]);
}

type Side = "front" | "back";

/** Chiếu thẳng một điểm trên thân (mét, tư thế gốc) lên mặt áo trước hoặc sau. Bề ngang bị chặn trong mặt áo để không lem sang mặt bên cạnh. */
function toPanel(side: Side, x: number, y: number): Point {
  const across = Math.min(1, Math.max(0, 0.5 + ((side === "front" ? x : -x) / SPAN.half) * 0.5));
  return [(side === "front" ? 0 : PANEL.backLeft) + across * PANEL.width, (1 - (y - SPAN.bottom) / (SPAN.top - SPAN.bottom)) * PANEL.height];
}

/** UV trên mặt áo của điểm cách trục thân `x` mét (tính theo bề ngang dáng nam) ở cao độ `y`. */
export const jerseyUv = (side: Side, x: number, y: number): Uv => toUv(toPanel(side, x, Math.min(SPAN.top, Math.max(SPAN.bottom, y))));

/** Mép khoét nách bên trái người mặc, từ gầm nách lên vai. */
const ARMHOLE: Point[] = [[0.22, 1.372], [0.156, 1.375], [0.14, 1.4], [0.127, 1.44], [0.113, 1.49], [0.099, 1.53], [0.088, 1.575]];
const TRIM = 0.012;
/** Mép trên của mặt áo, cao hơn cổ áo một chút để hình vẽ phủ kín tới mép lưới. */
const TOP = SPAN.top + 0.005;

export type AtlasOptions = { look: Look; kit: Kit; number: number };

/** Màu từng ô trong bảng màu, suy ra từ ngoại hình và đồng phục. */
export function getPalette({ look, kit }: Pick<AtlasOptions, "look" | "kit">): Record<SwatchName, string> {
  const isLight = getLightness(kit.jersey) > LIGHT;
  const ink = getLightness(kit.shorts) < 0.5 ? kit.shorts : INK;
  return {
    skin: look.skin,
    hair: look.hairColor,
    brow: mixColors(look.hairColor, "#1a1210", 0.35),
    eye: "#2a1c18",
    iris: "#7a4e33",
    shine: WHITE,
    mouth: mixColors(look.skin, "#2b1210", 0.9),
    jersey: kit.jersey,
    trim: isLight ? ink : WHITE,
    shorts: kit.shorts,
    stripe: getLightness(kit.shorts) > LIGHT ? ink : WHITE,
    pads: "#38393e",
    sock: "#f7f7f4",
    band: isLight ? ink : kit.jersey,
    shoe: "#f6f6f3",
    accent: look.shoes,
    sole: "#3c3f47",
  };
}

/**
 * Danh sách hình cần vẽ, theo thứ tự chồng lên nhau. Hàm thuần nên test được
 * không cần canvas; `createAtlasTexture` chỉ việc tô từng hình.
 */
export function layoutAtlas(options: AtlasOptions): AtlasShape[] {
  const palette = getPalette(options);
  const { jersey, trim, skin } = palette;
  const isLight = getLightness(jersey) > LIGHT;
  const shapes: AtlasShape[] = [];
  const rect = (color: string, x: number, y: number, width: number, height: number) =>
    shapes.push({ color, points: [[x, y], [x + width, y], [x + width, y + height], [x, y + height]] });

  for (const side of ["front", "back"] as const) {
    const left = side === "front" ? 0 : PANEL.backLeft;
    const fill = (color: string, points: Point[]) => shapes.push({ color, points: points.map(([x, y]) => toPanel(side, x, y)) });
    // Tô lấn ra rãnh giữa hai mặt để mipmap không kéo màu lạ vào mép áo.
    rect(jersey, left - 4, 0, PANEL.width + 8, PANEL.height);

    if (side === "front") {
      // Vệt chéo sáng từ gấu áo bên phải người mặc lên sườn trái, có hai sọc chạy dọc mép.
      const [low, high] = [JERSEY.hem + 0.01, 1.4];
      const slash = (color: string, from: number, to: number) =>
        fill(color, [[-SPAN.half, low - from], [SPAN.half, high - from], [SPAN.half, high - to], [-SPAN.half, low - to]]);
      slash(mixColors(jersey, trim, isLight ? 0.16 : 0.72), 0, 0.6);
      slash(mixColors(jersey, trim, isLight ? 0.8 : 1), 0, 0.034);
      slash(mixColors(jersey, trim, isLight ? 0.4 : 0.42), 0.078, 0.118);
    }

    for (const sign of [1, -1]) {
      const edge = ARMHOLE.map(([x, y]): Point => [x * sign, y]);
      fill(trim, [...edge.map(([x, y]): Point => [x - TRIM * sign, y - TRIM * 0.8]), [0.22 * sign, TOP]]);
      fill(skin, [...edge, [0.22 * sign, TOP]]);
    }

    if (side === "front") {
      fill(trim, [[-0.076, TOP], [0, 1.44], [0.076, TOP]]);
      fill(skin, [[-0.06, TOP], [0, 1.464], [0.06, TOP]]);
    } else {
      const neckline = (half: number, depth: number) =>
        Array.from({ length: 9 }, (_, i): Point => {
          const angle = (i / 8) * Math.PI;
          return [-Math.cos(angle) * half, TOP - Math.sin(angle) * depth];
        });
      fill(trim, neckline(0.072, 0.052));
      fill(skin, neckline(0.059, 0.04));
    }

    const [at, size] = side === "front" ? [toPanel(side, -0.058, 1.405), 0.07] : [toPanel(side, 0, 1.3), 0.17];
    shapes.push({ color: trim, text: String(options.number), at, size: (size / (SPAN.top - SPAN.bottom)) * PANEL.height });
  }
  // Bảng màu vẽ sau cùng, đè lên phần vệt chéo tràn xuống dưới gấu áo.
  SWATCHES.forEach((name, i) => rect(palette[name], (i % CELL.columns) * CELL.width, CELL.top + Math.floor(i / CELL.columns) * CELL.height, CELL.width, CELL.height));
  return shapes;
}

export function createAtlasTexture(options: AtlasOptions & { fontFamily: string }): Texture {
  const { canvas, context } = createCanvas(ATLAS_SIZE, ATLAS_SIZE);
  context.textAlign = "center";
  context.textBaseline = "middle";
  for (const shape of layoutAtlas(options)) {
    context.fillStyle = shape.color;
    if ("text" in shape) {
      context.font = `800 ${shape.size}px ${options.fontFamily}`;
      context.fillText(shape.text, shape.at[0], shape.at[1]);
      continue;
    }
    context.beginPath();
    shape.points.forEach(([x, y], i) => (i === 0 ? context.moveTo(x, y) : context.lineTo(x, y)));
    context.fill();
  }
  return toTexture(canvas);
}
