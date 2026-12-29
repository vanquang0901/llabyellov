import { MathUtils } from "three";
import { jerseyUv, swatchUv, type SwatchName } from "./athlete-atlas";
import { chain, JERSEY, legWeights, level, rigid, spineWeights, torsoWeights, type BodyShape, type Quality } from "./body-shape";
import { REST_POSITIONS, SIDES, type Side } from "./skeleton";
import type { Ring, SkinBuilder, Surface } from "./skin-builder";

const { lerp, smoothstep } = MathUtils;

const flat = (name: SwatchName): Surface => {
  const uv = swatchUv(name);
  return () => uv;
};

/**
 * Thân trên theo [cao độ, nửa bề ngang, bề dày trước, bề dày sau] của dáng nam. Vai xuôi, cổ áo thấp để lộ cổ.
 * Góc vai của thân nằm khuất dưới bắp tay lúc tay buông; tay giơ lên thì nó nối sườn với gốc cánh tay.
 */
const TORSO: [y: number, x: number, front: number, back: number][] = [
  [JERSEY.hem + 0.02, 0.12, 0.082, 0.088], [JERSEY.hem, 0.152, 0.105, 0.109], [1.1, 0.15, 0.102, 0.106], [1.2, 0.146, 0.096, 0.099],
  [1.3, 0.146, 0.096, 0.097], [1.4, 0.15, 0.097, 0.096], [1.46, 0.158, 0.093, 0.094], [1.5, 0.15, 0.085, 0.089],
  [1.528, 0.118, 0.074, 0.08], [1.546, 0.086, 0.061, 0.067], [JERSEY.top, 0.054, 0.048, 0.052],
];
/** Hệ số bề ngang theo cao độ: hông, eo, ngực; lên tới vai thì nới ra một nửa vì khớp vai của mọi dáng người nằm cùng một chỗ. */
const getGirth = ({ hips, waist, chest }: BodyShape, y: number) =>
  y < 1.16 ? lerp(hips, waist, smoothstep(y, 1.0, 1.16)) : lerp(lerp(waist, chest, smoothstep(y, 1.16, 1.42)), (1 + chest) / 2, smoothstep(y, 1.42, 1.5));

/**
 * Áo thi đấu sát nách cổ chữ V, dài tới hông. Cả thân trên là một ống; cổ áo, nách áo, viền,
 * vệt chéo và số áo đều nằm trong texture nên đổi kiểu áo không tốn tam giác nào. Hình vẽ co
 * theo bề ngang thân, nên dáng người hẹp vẫn có nách áo và cổ áo cân đối như dáng nam.
 */
function addJersey(builder: SkinBuilder, shape: BodyShape, quality: Quality) {
  const rings = TORSO.filter((_, i) => quality.isFine || i % 2 === 1 || i === 0 || i === TORSO.length - 1).map(([y, x, front, back]) => {
    const girth = getGirth(shape, y);
    const depth = (1 + girth) / 2;
    return level(y, x * girth, front * depth, 0, -0.004, back * depth);
  });
  // Nửa trước của ống lấy mặt áo trước, nửa sau lấy mặt áo sau; đường may chạy dọc hai sườn.
  const surface: Surface = ({ x, y }, _band, segment) => jerseyUv(segment < quality.torso / 2 ? "front" : "back", x / getGirth(shape, y), y);
  builder.loft(rings, surface, torsoWeights, quality.torso);
}

/**
 * Quần đùi hộp: mỗi ống quần chạy liền một mạch từ cạp tới gấu nên hai bên hông là một
 * đường thẳng, sọc trắng nằm trên ống; giữa hai ống là khối đũng. Cạp lộ ra dưới gấu áo.
 */
function addShorts(builder: SkinBuilder, shape: BodyShape, quality: Quality) {
  // Ống quần bản xa vẫn đủ mặt để sọc trắng hẹp như bản gần.
  const segments = quality.isFine ? 16 : 12;
  const [cloth, stripe] = [swatchUv("shorts"), swatchUv("stripe")];
  const { hips, shortsHem: hem } = shape;
  const depth = (1 + hips) / 2;

  builder.loft(
    [
      level(0.905, 0.05 * hips, 0.06 * depth, 0, 0, 0.082 * depth), level(0.95, 0.092 * hips, 0.086 * depth, 0, 0, 0.105 * depth), level(1.0, 0.125 * hips, 0.097 * depth, 0, -0.002, 0.109 * depth),
      level(JERSEY.hem, 0.14 * hips, 0.097 * depth, 0, -0.003, 0.105 * depth), level(JERSEY.hem + 0.045, 0.118 * shape.waist, 0.078, 0, -0.004, 0.084),
    ],
    () => cloth,
    spineWeights,
    quality.isFine ? 16 : 8,
    { start: [0, 0.892, 0] },
  );

  for (const side of SIDES) {
    const sign = side === "left" ? 1 : -1;
    // Trên cạp ống quần hẹp theo hông, xuống gấu thì ôm quanh đùi và loe nhẹ.
    const ring = (y: number, x: number, z: number, cx: number) => level(y, x * hips, z * depth, cx * lerp(1, hips, smoothstep(y, hem, 1)) * sign, -0.002);
    // Mỗi bên hông hai sọc trắng, một chếch ra trước và một chếch ra sau đường may, nên nhìn chính diện hay nhìn từ sau đều thấy sọc nằm lùi vào trong mép quần.
    const half = segments / 2;
    const striped = side === "left" ? [1, segments - 2] : [half - 2, half + 1];
    builder.loft(
      [
        ring(JERSEY.hem + 0.035, 0.04, 0.06, 0.066), ring(JERSEY.hem, 0.074, 0.096, 0.072), ring(1.0, 0.08, 0.1, 0.078), ring(0.94, 0.084, 0.099, 0.083),
        ring(0.88, 0.085, 0.096, 0.089), ring(hem + 0.006, 0.086, 0.093, 0.096), ring(hem, 0.085, 0.092, 0.096), ring(hem + 0.014, 0.066, 0.068, 0.095),
      ],
      (_point, _band, segment) => (striped.includes(segment) ? stripe : cloth),
      legWeights(side),
      segments,
    );
    // Khối tròn đúng tâm khớp háng giữ mông đầy khi ngồi xổm và lao người.
    if (quality.isFine) {
      const { x, y, z } = REST_POSITIONS[`${side}UpperLeg`];
      builder.ball([x, y, z - 0.007], [0.046 * hips, 0.066 * hips, 0.064 * hips], () => cloth, rigid(`${side}UpperLeg`), 10, 6);
    }
  }
}

/** Đệm gối to bản, che từ trên gối xuống đầu bắp chân. */
function addKneePad(builder: SkinBuilder, side: Side, shape: BodyShape, quality: Quality) {
  const { x } = REST_POSITIONS[`${side}UpperLeg`];
  const knee = REST_POSITIONS[`${side}LowerLeg`].y;
  const pads = flat("pads");
  const ring = (dy: number, rx: number, front: number, back = front) => level(knee + dy, rx * shape.leg, front * shape.leg, x, 0, back * shape.leg);
  const rings = [
    ring(0.104, 0.06, 0.062), ring(0.098, 0.074, 0.077), ring(0.055, 0.08, 0.086, 0.074), ring(0, 0.081, 0.09, 0.072),
    ring(-0.05, 0.077, 0.084, 0.07), ring(-0.088, 0.068, 0.072), ring(-0.094, 0.052, 0.054),
  ];
  // Bản xa giữ đủ các lát: bỏ bớt thì ống đệm thẳng đuột, da chân bên trong phồng ra khi gập gối.
  builder.loft(rings, pads, legWeights(side), quality.limb);
  // Khối đệm cứng tại khớp gối lộ ra khi ống đệm bị xẹp lúc gập gối sâu.
  builder.ball([x, knee, 0.004], [0.07 * shape.leg, 0.07 * shape.leg, 0.075 * shape.leg], pads, rigid(`${side}LowerLeg`), quality.isFine ? 10 : 6, quality.isFine ? 6 : 4);
}

function addSock(builder: SkinBuilder, side: Side, shape: BodyShape, quality: Quality) {
  const { x } = REST_POSITIONS[`${side}UpperLeg`];
  const [sock, band] = [swatchUv("sock"), swatchUv("band")];
  const ring = (y: number, rx: number, rz: number, back = rz) => level(y, rx * shape.leg, rz * shape.leg, x, -0.002, back * shape.leg);
  builder.loft(
    [
      ring(0.296, 0.038, 0.038), ring(0.302, 0.051, 0.051, 0.055), ring(0.28, 0.0505, 0.0505, 0.055), ring(0.252, 0.049, 0.049, 0.053),
      ring(0.17, 0.043, 0.044, 0.046), ring(0.1, 0.04, 0.042), ring(0.06, 0.04, 0.042),
    ],
    // Một vạch màu đội ngay dưới cổ tất.
    (_point, ringBand) => (ringBand === 2 ? band : sock),
    legWeights(side),
    quality.limb,
  );
}

/** Giày thể thao mập và ngắn: mũi to tròn, đế sẫm dày chìa ra quanh thân giày, thân trắng, hai bên má và lưỡi gà có mảng màu nhấn. */
function addShoe(builder: SkinBuilder, side: Side, quality: Quality) {
  const { x } = REST_POSITIONS[`${side}Foot`];
  const weigh = chain((p) => p.z, [`${side}Foot`, `${side}Toes`], [[0.135, 0.03]]);
  const segments = quality.isFine ? 12 : 6;
  /** Lát cắt đứng ngang bàn chân tại `z`: nửa bề ngang, mép dưới và mép trên. */
  const slice = (z: number, half: number, low: number, high: number): Ring => ({
    center: [x, (low + high) / 2, z],
    u: [half, 0, 0],
    v: [0, (high - low) / 2, 0],
  });
  const [shoe, accent] = [swatchUv("shoe"), swatchUv("accent")];
  const upper = [
    slice(-0.082, 0.032, 0.03, 0.1), slice(-0.066, 0.05, 0.016, 0.136), slice(-0.03, 0.058, 0.012, 0.15), slice(0.008, 0.062, 0.012, 0.146),
    slice(0.034, 0.064, 0.012, 0.136), slice(0.06, 0.066, 0.012, 0.127), slice(0.086, 0.068, 0.012, 0.12), slice(0.11, 0.07, 0.012, 0.115),
    slice(0.136, 0.071, 0.012, 0.113), slice(0.166, 0.07, 0.012, 0.11), slice(0.192, 0.064, 0.012, 0.102), slice(0.212, 0.05, 0.018, 0.086),
  ];
  // Nửa trên của ống giày chia đều từ má ngoài qua mu giày sang má trong.
  const top = segments / 2 - 1;
  const paint: Surface = (_point, band, segment) => {
    if (segment > top) return shoe;
    const fromCheek = Math.min(segment, top - segment);
    // Bản xa: một mảng màu trên mỗi má. Bản gần: hai vạch dọc trên mỗi má, lưỡi gà và miếng sau gót.
    if (!quality.isFine) return fromCheek === 0 && band === 2 ? accent : shoe;
    return (fromCheek < 2 && (band === 4 || band === 6)) || (fromCheek === 2 && (band === 0 || band === 2 || band === 3)) ? accent : shoe;
  };
  builder.loft(quality.isFine ? upper : upper.filter((_, i) => [0, 2, 5, 8, 10, 11].includes(i)), paint, weigh, segments, { start: [x, 0.064, -0.09], end: [x, 0.05, 0.224] });

  const sole = [
    slice(-0.088, 0.036, 0, 0.04), slice(-0.068, 0.054, 0, 0.042), slice(0, 0.066, 0, 0.04), slice(0.08, 0.072, 0, 0.038),
    slice(0.146, 0.075, 0, 0.038), slice(0.198, 0.068, 0, 0.038), slice(0.222, 0.048, 0.002, 0.038),
  ];
  builder.loft(quality.isFine ? sole : sole.filter((_, i) => i % 2 === 0), flat("sole"), weigh, segments, { start: [x, 0.019, -0.096], end: [x, 0.02, 0.234] });
}

/** Đồng phục: áo, quần, đệm gối, tất và giày. Thêm bộ đồ khác là viết một hàm như thế này. */
export function addOutfit(builder: SkinBuilder, shape: BodyShape, quality: Quality) {
  addJersey(builder, shape, quality);
  addShorts(builder, shape, quality);
  for (const side of SIDES) {
    addKneePad(builder, side, shape, quality);
    addSock(builder, side, shape, quality);
    addShoe(builder, side, quality);
  }
}
