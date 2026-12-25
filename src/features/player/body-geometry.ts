import { MathUtils } from "three";
import { swatchUv } from "./athlete-atlas";
import { armWeights, BODY_SHAPES, chain, legWeights, level, QUALITY, rigid, type BodyShape, type Detail, type Quality } from "./body-shape";
import { addHead } from "./face";
import { HAIR } from "./hair";
import type { BodyType, HairId } from "./look";
import { addOutfit } from "./outfit";
import { REST_POSITIONS, SIDES, type Side } from "./skeleton";
import { SkinBuilder, type Ring, type Surface } from "./skin-builder";

const { smoothstep } = MathUtils;

const SKIN_UV = swatchUv("skin");
const skin: Surface = () => SKIN_UV;

/** Trục ống tay ở vai nằm thấp hơn khớp chừng này (tư thế gốc): buông tay thì vai thu vào trong và xuôi xuống, giơ tay thì bắp tay xa đầu hơn. */
const SHOULDER_DROP = 0.03;

/**
 * Tay mập tròn, thuôn đều từ vai tới cổ tay, không có nấc ở khuỷu và cổ tay; bàn tay
 * kiểu găng to và dày. Tâm lòng bàn tay cách cổ tay 8,5 cm; mặt lòng bàn tay và đường
 * cẳng tay nằm đúng chỗ gameplay tính điểm chạm bóng (xem `getContactPoint`), nên bàn
 * tay chỉ to ra về phía mu và bề ngang.
 */
function addArm(builder: SkinBuilder, side: Side, shape: BodyShape, quality: Quality) {
  const sign = side === "left" ? 1 : -1;
  const [shoulder, elbow, wrist, knuckle] = (["UpperArm", "LowerArm", "Hand", "Fingers"] as const).map((name) => Math.abs(REST_POSITIONS[`${side}${name}`].x));
  const { y } = REST_POSITIONS[`${side}UpperArm`];
  const weigh = armWeights(side);
  /** Trục ống trở về đúng trục xương trước khi tới khuỷu, nên cẳng tay và bàn tay không lệch. */
  const drop = (x: number) => SHOULDER_DROP * (1 - smoothstep(x, shoulder, elbow - 0.06));
  const slice = (x: number, ry: number, rz: number): Ring => ({ center: [x * sign, y - drop(x), 0], u: [0, ry * shape.arm, 0], v: [0, 0, rz * shape.arm] });

  const arm = [
    slice(shoulder - 0.021, 0.022, 0.027), slice(shoulder - 0.011, 0.032, 0.039), slice(shoulder + 0.004, 0.037, 0.0445), slice(shoulder + 0.024, 0.039, 0.0458), slice(0.245, 0.0415, 0.046),
    slice(0.29, 0.0435, 0.046), slice(0.36, 0.0435, 0.0455), slice(0.44, 0.042, 0.044), slice(elbow - 0.035, 0.041, 0.043),
    slice(elbow, 0.0405, 0.0422), slice(elbow + 0.035, 0.04, 0.0415), slice(0.6, 0.0385, 0.04), slice(0.66, 0.0365, 0.038), slice(0.72, 0.034, 0.0358),
    slice(0.77, 0.031, 0.0335), slice(wrist + 0.006, 0.0295, 0.0322),
  ];
  // Đầu ống tay bo tròn thành chỏm vai.
  builder.loft(quality.isFine ? arm : arm.filter((_, i) => [1, 2, 4, 9, 12, 15].includes(i)), skin, weigh, quality.limb, { start: [(shoulder - 0.026) * sign, y - SHOULDER_DROP, 0] });
  // Mỏm vai thuộc về thân (bám xương đòn), gần đồng trục với ống tay ở tư thế gốc: tay giơ ngang hay giơ cao thì nó nối thân với ống tay, tay buông thì nó nằm khuất trong ống tay.
  const stub = (x: number, ry: number, rz: number): Ring => ({ center: [x * sign, y - SHOULDER_DROP + 0.004, 0], u: [0, ry * shape.arm, 0], v: [0, 0, rz * shape.arm] });
  builder.loft([stub(shoulder - 0.05, 0.026, 0.035), stub(shoulder - 0.028, 0.031, 0.041), stub(shoulder - 0.01, 0.03, 0.04)], skin, rigid(`${side}Shoulder`), quality.limb, {
    start: [(shoulder - 0.066) * sign, y - SHOULDER_DROP, 0],
    end: [shoulder * sign, y - SHOULDER_DROP, 0],
  });
  // Khối tròn tại khuỷu không đổi hình khi xương xoay: khuỷu không xẹp hay xoắn kẹo khi gập sâu.
  if (quality.isFine) builder.ball([elbow * sign, y, 0], [0.04 * shape.arm, 0.04 * shape.arm, 0.0418 * shape.arm], skin, rigid(`${side}LowerArm`), 8, 6);

  const hand = rigid(`${side}Hand`);
  /** Lát cắt bàn tay tại `x`: nửa bề ngang, bề dày phía mu (trên) và phía lòng (dưới). */
  const palm = (x: number, half: number, top: number, bottom: number): Ring => ({ center: [x * sign, y, 0], u: [0, 0, half], v: [0, top, 0], back: bottom / top });
  // Lát đầu trùng cỡ với cổ tay để không lộ nấc.
  builder.loft(
    [
      palm(wrist - 0.012, 0.033 * shape.arm, 0.0305 * shape.arm, 0.0305 * shape.arm), palm(wrist + 0.022, 0.043, 0.0255, 0.021), palm(wrist + 0.056, 0.052, 0.0255, 0.0185),
      palm(knuckle - 0.004, 0.054, 0.0235, 0.0172), palm(knuckle + 0.008, 0.049, 0.0175, 0.0125),
    ],
    skin,
    hand,
    quality.limb,
    { end: [(knuckle + 0.013) * sign, y + 0.002, 0] },
  );
  const fingers = chain((p) => Math.abs(p.x), [`${side}Hand`, `${side}Fingers`], [[knuckle, 0.012]]);
  const finger = (z: number, length: number, spread: number, rz: number, segments: number) => {
    const joint = (t: number, scale: number): Ring => ({ center: [(knuckle - 0.012 + (length + 0.012) * t) * sign, y + 0.002, z + spread * t], u: [0, 0.0155 * scale, 0], v: [0, 0, rz * scale] });
    builder.loft([joint(0, 1), joint(0.5, 1.02), joint(0.86, 0.9)], skin, fingers, segments, { end: joint(1, 0).center });
  };
  if (quality.isFine) {
    // Bốn ngón ngắn, mập, nằm sát nhau như găng tay có rãnh.
    for (const [z, length, spread] of [[0.0384, 0.055, 0.003], [0.0128, 0.066, 0.001], [-0.0128, 0.063, -0.001], [-0.0384, 0.052, -0.003]]) finger(z, length, spread, 0.0142, 6);
  } else {
    // Nhìn xa bốn ngón gộp thành một khối găng.
    finger(0, 0.064, 0, 0.05, quality.limb);
  }
  const thumb = (t: number, scale: number): Ring => ({
    center: [(wrist + 0.028 + 0.042 * t) * sign, y - 0.003 - 0.01 * t, 0.034 + 0.056 * t],
    u: [0, 0.0165 * scale, 0],
    v: [-0.0135 * scale * sign, 0, 0.0108 * scale],
  });
  builder.loft([thumb(0, 1), thumb(0.5, 0.97), thumb(0.85, 0.82)], skin, hand, quality.isFine ? 6 : 4, { end: thumb(1, 0).center });
}

/** Chân mập tròn: đùi to hơn hẳn bắp chân, bắp chân nở về sau rồi thon nhanh xuống cổ chân. Phần trên nằm trong ống quần, phần dưới trong tất. */
function addLeg(builder: SkinBuilder, side: Side, shape: BodyShape, quality: Quality) {
  const { x } = REST_POSITIONS[`${side}UpperLeg`];
  const knee = REST_POSITIONS[`${side}LowerLeg`].y;
  const ring = (y: number, rx: number, rz: number, dz = 0, back = rz) => level(y, rx * shape.leg, rz * shape.leg, x, dz, back * shape.leg);
  const leg = [
    ring(0.86, 0.078, 0.082), ring(0.78, 0.078, 0.081), ring(0.7, 0.075, 0.077), ring(0.62, 0.069, 0.071), ring(knee + 0.035, 0.064, 0.065),
    ring(knee, 0.061, 0.062), ring(knee - 0.045, 0.059, 0.058, -0.003, 0.062), ring(0.42, 0.058, 0.055, -0.005, 0.066), ring(0.35, 0.054, 0.052, -0.005, 0.062),
    ring(0.28, 0.046, 0.046, -0.003, 0.051), ring(0.2, 0.04, 0.041),
  ];
  builder.loft(quality.isFine ? leg : leg.filter((_, i) => i % 2 === 0 || i === 5), skin, legWeights(side), quality.limb);
}

/** Dựng trọn một nhân vật thành một lưới duy nhất: thân, mặt, tóc và đồng phục. */
export function buildAthleteGeometry(body: BodyType, hair: HairId, detail: Detail) {
  const [shape, quality] = [BODY_SHAPES[body], QUALITY[detail]];
  const builder = new SkinBuilder();
  for (const side of SIDES) {
    addArm(builder, side, shape, quality);
    addLeg(builder, side, shape, quality);
  }
  addHead(builder, shape, quality);
  HAIR[hair].build(builder, quality);
  addOutfit(builder, shape, quality);
  return builder.build();
}
