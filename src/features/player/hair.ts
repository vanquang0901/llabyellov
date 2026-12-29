import { MathUtils, Vector3 } from "three";
import { swatchUv } from "./athlete-atlas";
import type { Quality } from "./body-shape";
import { getSkullHeight, getSkullPoint, HEAD } from "./face";
import type { HairId } from "./look";
import { HAIR_REST_POSITIONS, type HairBoneName } from "./skeleton";
import type { SkinBuilder, Surface, WeightRule, Weights } from "./skin-builder";

const { degToRad, lerp, smoothstep } = MathUtils;

const HAIR_UV = swatchUv("hair");
const hair: Surface = () => HAIR_UV;
const onHead: WeightRule = () => [["head", 1]];
/** Điểm trên sọ theo góc tính bằng độ: 0 là bên trái, 90 là trán, 270 là gáy. */
const skull = (degrees: number, t: number, lift = 0) => getSkullPoint(degToRad(degrees), t, lift);

/** Chân tóc theo góc quanh đầu: cao ở trán, ngang tai ở hai bên, thấp ở gáy. */
type Hairline = { front: number; side: number; back: number };

const getHairline = ({ front, side, back }: Hairline, angle: number) => {
  const sin = Math.sin(angle);
  return sin > 0 ? lerp(side, front, smoothstep(sin, 0.25, 0.85)) : lerp(side, back, smoothstep(-sin, 0.1, 0.8));
};

/**
 * Bề dày lớp tóc nền theo chỗ trên sọ. Tay đập và tay phát bóng lướt sát hai
 * bên đỉnh đầu (cách trục đầu 12 tới 16 cm từ cao độ 1,93 m trở lên) và vòng
 * qua chéo sau đầu, nên ở hai chỗ đó tóc phải mỏng; khối tóc dồn lên đỉnh, ra
 * sau gáy và phồng ngang phía trên tai.
 */
const ARM_ROOM = { top: 0.012, from: 1.885, to: 1.928, inner: 0.062, outer: 0.1, flank: 0.034 };
type Volume = { body: number; crown: number; back?: number };

function getLift({ body, crown, back = body }: Volume, angle: number, t: number) {
  const { x, y } = getSkullPoint(angle, t);
  const [cos, sin] = [Math.abs(Math.cos(angle)), Math.sin(angle)];
  const full = lerp(lerp(body, back, smoothstep(-sin, 0.2, 0.9)), crown, smoothstep(t, 0.72, 1));
  const flank = smoothstep(cos, 0.5, 0.7) * smoothstep(-sin, 0.22, 0.42) * smoothstep(t, 0.2, 0.4);
  const top = smoothstep(Math.abs(x), ARM_ROOM.inner, ARM_ROOM.outer) * smoothstep(y, ARM_ROOM.from, ARM_ROOM.to);
  return lerp(lerp(full, Math.min(full, ARM_ROOM.flank), flank), Math.min(full, ARM_ROOM.top), top);
}

/**
 * Lớp tóc ôm sọ, nền cho các lọn. `drop` là cao độ mà từ đó tóc buông thẳng
 * xuống thay vì ôm theo hàm (tóc bob).
 */
function addCap(
  builder: SkinBuilder,
  quality: Quality,
  line: Hairline | ((angle: number) => number),
  volume: Volume,
  { weigh = onHead, drop = -1 }: { weigh?: WeightRule; drop?: number } = {},
) {
  const columns = quality.head;
  const steps = quality.isFine ? 7 : 4;
  // Bản xa ít hàng hơn sọ: nhô thêm một chút để mặt phẳng giữa hai hàng không cắt vào da đầu hay vành tai.
  const extra = quality.isFine ? 0 : 0.012;
  const hairline = typeof line === "function" ? line : (angle: number) => getHairline(line, angle);
  const at = (angle: number, t: number, grow: number) => {
    const out = Math.max(-0.006, getLift(volume, angle, t) * grow + (grow > 0 ? extra : 0));
    const snug = getSkullPoint(angle, t, grow < 0 ? -0.006 : out);
    if (t >= drop) return snug;
    const hang = getSkullPoint(angle, drop, out);
    const tuck = 1 - 0.36 * ((drop - t) / (drop + 1)) ** 2;
    return new Vector3(hang.x * tuck, getSkullHeight(t), hang.z * tuck);
  };
  const row = (progress: number, grow: number) =>
    Array.from({ length: columns }, (_, i) => {
      const angle = (i / columns) * Math.PI * 2;
      return at(angle, lerp(hairline(angle), 0.97, progress), grow);
    });
  // Hàng đầu chui vào trong da để mép tóc có bề dày.
  const rows = [row(0, -1), ...Array.from({ length: steps }, (_, i) => row((i / steps) ** 0.85, Math.min(1, 0.7 + i * 0.3)))];
  builder.grid(rows, hair, weigh, { end: getSkullPoint(0, 1, volume.crown + extra) });
}

type SpikeOptions = { width: number; thick?: number; weigh?: WeightRule; blunt?: boolean };

/**
 * Một lọn tóc dẹt uốn theo đường cong bậc hai qua ba điểm, hình lá: phình nhẹ gần
 * gốc, giữ bề ngang tới quá nửa rồi mới thuôn về ngọn (`blunt` thì giữ bề ngang tới
 * gần ngọn, cho tóc mái cắt bằng). Gốc lọn vùi trong lớp tóc nền nên không cần bịt.
 */
function addSpike(builder: SkinBuilder, quality: Quality, [root, bend, tip]: [Vector3, Vector3, Vector3], { width, thick = width * 0.4, weigh = onHead, blunt = false }: SpikeOptions) {
  const stops = quality.isFine ? [0, 0.24, 0.5, 0.74, 0.92] : [0, 0.45, 0.85];
  const rings = stops.map((s) => {
    const point = root.clone().multiplyScalar((1 - s) ** 2).addScaledVector(bend, 2 * (1 - s) * s).addScaledVector(tip, s * s);
    const tangent = bend.clone().sub(root).multiplyScalar(1 - s).addScaledVector(tip.clone().sub(bend), s).normalize();
    const out = point.clone().sub(HEAD.centre).normalize();
    const side = tangent.clone().cross(out);
    if (side.lengthSq() < 0.01) side.set(1, 0, 0).cross(tangent);
    side.normalize();
    const scale = Math.min(1, 0.8 + s) * (blunt ? (1 - s ** 4) ** 0.6 : 1 - s ** 2);
    return {
      center: point.toArray(),
      u: side.clone().multiplyScalar(width * scale).toArray(),
      v: side.clone().cross(tangent).multiplyScalar(thick * Math.max(scale, 0.25)).toArray(),
    };
  });
  builder.loft(rings, hair, weigh, quality.tuft, { end: tip.toArray() });
}

/** Chỏm tóc dựng trên đỉnh đầu: gốc bám trên sọ, ngọn cho bằng độ lệch (mét) so với đỉnh sọ. */
type Crest = [root: [number, number], tip: [number, number, number], width: number];

function addCrests(builder: SkinBuilder, quality: Quality, crests: Crest[]) {
  const top = getSkullPoint(0, 1);
  for (const [[angle, t], offset, width] of crests) {
    const root = skull(angle, t, 0.012);
    const tip = top.clone().add(new Vector3(...offset));
    // Uốn cong ra ngoài rồi mới chĩa về ngọn, cho chỏm tóc có dáng vuốt.
    const bend = root.clone().lerp(tip, 0.5).add(root.clone().sub(HEAD.centre).normalize().multiplyScalar(0.022));
    addSpike(builder, quality, [root, bend, tip], { width, thick: width * 0.5 });
  }
}

/** Lọn tóc bám trên sọ: gốc, điểm uốn và ngọn đều cho bằng (góc, cao độ, độ nhô). */
type Lock = [root: [number, number, number], bend: [number, number, number], tip: [number, number, number], width: number];

function addLocks(builder: SkinBuilder, quality: Quality, locks: Lock[], options: Omit<SpikeOptions, "width"> = {}) {
  for (const [root, bend, tip, width] of locks) addSpike(builder, quality, [skull(...root), skull(...bend), skull(...tip)], { ...options, width });
}

/** Lọn đối xứng qua mặt phẳng dọc giữa đầu. */
const mirror = ([root, bend, tip, width]: Lock): Lock => {
  const flip = ([angle, t, lift]: [number, number, number]): [number, number, number] => [180 - angle, t, lift];
  return [flip(root), flip(bend), flip(tip), width];
};
const both = (locks: Lock[]) => locks.flatMap((lock) => [lock, mirror(lock)]);

/** Phần ngọn đung đưa theo xương tóc, phần gốc dính chặt vào đầu. */
const sway = (bone: HairBoneName, amount: number): WeightRule => (_point, row) => {
  const share = Math.min(1, row / 4) * amount;
  return [["head", 1 - share], [bone, share]];
};

/**
 * Lọn tóc mai dài buông trước tai tới ngang cằm, đung đưa theo xương hai bên.
 * Nằm sát má và lệch về phía trước: bắp tay giơ sát đầu đi qua ngay ngoài vành tai.
 */
function addSideStrands(builder: SkinBuilder, quality: Quality, bottom: number, width: number) {
  for (const [sign, bone] of [[1, "hairLockLeft"], [-1, "hairLockRight"]] as const) {
    const angle = 90 - 52 * sign;
    addSpike(builder, quality, [skull(angle - 6 * sign, 0.5, 0.014), skull(angle - 3 * sign, 0, 0.026), skull(angle + 2 * sign, bottom, 0.012)], { width, thick: width * 0.42, weigh: sway(bone, 0.85) });
  }
}

/** Mái bằng phủ kín trán tới sát lông mày: các lọn bản rộng xếp chồng mép lên nhau, mép dưới chỉ khía vài nấc. */
function addBangs(builder: SkinBuilder, quality: Quality, count: number, spread: number, bottom: number, width: number) {
  for (let i = 0; i < count; i++) {
    const across = i / (count - 1) - 0.5;
    const angle = 90 + across * spread;
    const lean = across * spread * 0.06;
    const end = bottom + (i % 2) * 0.03 + Math.abs(across) ** 2 * 0.1;
    addSpike(builder, quality, [skull(angle - lean, 0.86, 0.014), skull(angle, 0.58, 0.05), skull(angle + lean, end, 0.016)], { width, thick: width * 0.42, weigh: sway("hairFringe", 0.5), blunt: true });
  }
}

/** Đuôi tóc dày đi qua chuỗi xương đuôi tóc, mỗi đoạn bám vào xương của nó, thuôn về một ngọn nhọn. */
function addTail(builder: SkinBuilder, quality: Quality) {
  const bones: HairBoneName[] = ["hairTail1", "hairTail2", "hairTail3"];
  const joints = [...bones.map((name) => HAIR_REST_POSITIONS[name].root), HAIR_REST_POSITIONS.hairTail3.tip];
  const perSpan = quality.isFine ? 4 : 2;
  const samples = Array.from({ length: (joints.length - 1) * perSpan }, (_, i) => i / perSpan);
  const rings = samples.map((s) => {
    const span = Math.floor(s);
    const [from, to] = [joints[span], joints[span + 1]];
    // Làm mượt góc gãy giữa hai đoạn xương.
    const before = joints[Math.max(0, span - 1)];
    const after = joints[Math.min(joints.length - 1, span + 2)];
    const t = s - span;
    const point = new Vector3()
      .addScaledVector(before, -0.5 * t + t * t - 0.5 * t ** 3)
      .addScaledVector(from, 1 - 2.5 * t * t + 1.5 * t ** 3)
      .addScaledVector(to, 0.5 * t + 2 * t * t - 1.5 * t ** 3)
      .addScaledVector(after, -0.5 * t * t + 0.5 * t ** 3);
    const tangent = to.clone().sub(from).lerp(after.clone().sub(to), t * 0.5).normalize();
    const side = new Vector3(1, 0, 0).addScaledVector(tangent, -tangent.x).normalize();
    const progress = s / (joints.length - 1);
    // Thắt lại ở nút buộc, phồng ra rồi thuôn dần.
    const scale = (0.6 + 0.4 * smoothstep(progress, 0, 0.22)) * (1 - progress ** 2.4) ** 0.7;
    return {
      center: point.toArray(),
      u: side.clone().multiplyScalar(0.09 * scale).toArray(),
      v: side.clone().cross(tangent).multiplyScalar(0.072 * scale).toArray(),
    };
  });
  const weigh: WeightRule = (_point, row): Weights => {
    const s = samples[Math.min(row, samples.length - 1)];
    const span = Math.min(bones.length - 1, Math.floor(s));
    const blend = smoothstep(s - span, 0.5, 1);
    return span + 1 < bones.length ? [[bones[span], 1 - blend], [bones[span + 1], blend]] : [[bones[span], 1]];
  };
  builder.loft(rings, hair, weigh, quality.isFine ? 10 : 5, { end: joints[joints.length - 1].toArray() });
  // Nút buộc che chỗ đuôi tóc mọc ra khỏi đầu.
  builder.ball(joints[0].toArray(), [0.058, 0.05, 0.058], hair, onHead, quality.isFine ? 8 : 5, quality.isFine ? 5 : 3);
}

/** Các lọn nhọn phủ gáy, chĩa xuống. */
const NAPE: Lock[] = [
  [[270, 0.3, 0.016], [270, -0.14, 0.05], [270, -0.56, 0.02], 0.058],
  ...both([
    [[300, 0.34, 0.016], [304, -0.1, 0.05], [308, -0.48, 0.02], 0.056],
    [[330, 0.4, 0.016], [334, 0.04, 0.046], [338, -0.3, 0.018], 0.052],
  ]),
];

/** Tóc mai buông trước tai tới ngang mắt và mảng tóc phồng phía trên tai của các kiểu tóc ngắn. */
const TEMPLES: Lock[] = both([
  [[36, 0.56, 0.02], [29, 0.2, 0.034], [27, -0.24, 0.01], 0.046],
  [[12, 0.58, 0.026], [4, 0.42, 0.05], [-5, 0.2, 0.044], 0.046],
]);

type HairStyle = {
  build(builder: SkinBuilder, quality: Quality): void;
  /** Xương tóc mà kiểu này dùng; lò xo chỉ chạy cho những xương đó. */
  moves: HairBoneName[];
};

/** Thêm kiểu tóc mới: viết một hàm `build` rồi khai báo ở đây và trong `HAIR_STYLES`. */
export const HAIR: Record<HairId, HairStyle> = {
  messy: {
    moves: ["hairFringe"],
    build(builder, quality) {
      addCap(builder, quality, { front: 0.5, side: 0.04, back: -0.5 }, { body: 0.04, crown: 0.05, back: 0.046 });
      // Mái rủ xuống trán tới sát lông mày: năm lọn hình lá rẽ ngôi lệch, lọn giữa to và dài nhất.
      addLocks(
        builder,
        quality,
        [
          [[84, 0.92, 0.03], [92, 0.56, 0.07], [101, 0.1, 0.022], 0.066],
          [[70, 0.9, 0.03], [66, 0.58, 0.068], [62, 0.2, 0.02], 0.06],
          [[108, 0.88, 0.03], [118, 0.56, 0.066], [127, 0.2, 0.02], 0.06],
          [[52, 0.84, 0.03], [45, 0.58, 0.054], [38, 0.26, 0.018], 0.052],
          [[130, 0.82, 0.03], [140, 0.56, 0.054], [150, 0.24, 0.018], 0.052],
        ],
        { weigh: sway("hairFringe", 0.35) },
      );
      addLocks(builder, quality, [
        ...TEMPLES,
        // Các chỏm nhọn xoè ngang như nan quạt ở hai bên và sau gáy; chỗ này tay không đi qua nên được nhô xa.
        ...both([
          [[38, 0.7, 0.03], [22, 0.62, 0.046], [0, 0.44, 0.056], 0.058],
          [[300, 0.86, 0.03], [296, 0.74, 0.078], [290, 0.5, 0.1], 0.066],
        ]),
        [[262, 0.9, 0.03], [268, 0.74, 0.08], [272, 0.46, 0.104], 0.07],
        ...NAPE,
      ]);
      // Chỏm dựng trên đỉnh, nằm gọn trong dải giữa đầu.
      addCrests(builder, quality, [
        [[104, 0.88], [-0.05, 0.084, 0.064], 0.056],
        [[68, 0.9], [0.05, 0.074, 0.04], 0.05],
        [[90, 0.98], [0.016, 0.1, -0.016], 0.052],
        [[250, 0.9], [-0.045, 0.07, -0.074], 0.052],
        [[290, 0.88], [0.04, 0.06, -0.1], 0.052],
      ]);
    },
  },
  swept: {
    moves: ["hairFringe"],
    build(builder, quality) {
      addCap(builder, quality, { front: 0.56, side: 0.04, back: -0.48 }, { body: 0.026, crown: 0.034, back: 0.032 });
      // Mái dài vuốt từ trái sang phải, phồng lên khỏi trán, các ngọn nhọn xoè về một phía.
      addLocks(
        builder,
        quality,
        [
          [[52, 0.92, 0.016], [82, 0.8, 0.078], [120, 0.5, 0.036], 0.06],
          [[42, 0.82, 0.016], [70, 0.68, 0.072], [104, 0.4, 0.032], 0.056],
          [[72, 0.98, 0.016], [106, 0.9, 0.074], [140, 0.6, 0.036], 0.056],
          [[34, 0.7, 0.016], [50, 0.54, 0.052], [72, 0.36, 0.024], 0.046],
        ],
        { weigh: sway("hairFringe", 0.3) },
      );
      addLocks(builder, quality, [
        ...TEMPLES,
        [[100, 0.99, 0.02], [270, 0.99, 0.066], [272, 0.82, 0.094], 0.058],
        [[262, 0.9, 0.014], [268, 0.76, 0.056], [276, 0.52, 0.08], 0.064],
        ...NAPE,
      ]);
    },
  },
  crew: {
    moves: [],
    build(builder, quality) {
      addCap(builder, quality, { front: 0.62, side: 0.12, back: -0.4 }, { body: 0.013, crown: 0.022 });
      // Vài chỏm ngắn dựng ở trán cho đỡ trơn.
      addLocks(
        builder,
        quality,
        [66, 90, 114].map((angle): Lock => [[angle, 0.8, 0.004], [angle, 0.72, 0.036], [angle, 0.6, 0.04], 0.044]),
      );
    },
  },
  ponytail: {
    moves: ["hairFringe", "hairLockLeft", "hairLockRight", "hairTail1", "hairTail2", "hairTail3"],
    build(builder, quality) {
      addCap(builder, quality, { front: 0.54, side: 0.02, back: -0.5 }, { body: 0.038, crown: 0.04, back: 0.038 });
      addBangs(builder, quality, 5, 96, 0.1, 0.066);
      addSideStrands(builder, quality, -0.8, 0.058);
      addTail(builder, quality);
    },
  },
  bob: {
    moves: ["hairFringe", "hairLockLeft", "hairLockRight"],
    build(builder, quality) {
      // Tóc vén sau tai rồi buông tới ngang cằm và uốn vào trong. Ngang tai không có tóc buông: bắp tay giơ sát đầu đi qua ngay đó.
      const hairline = (angle: number) => {
        const sin = Math.sin(angle);
        return sin > 0 ? lerp(0.02, 0.54, smoothstep(sin, 0.06, 0.4)) : lerp(0.02, -0.56, smoothstep(-sin, 0.14, 0.44));
      };
      const weigh: WeightRule = (point) => {
        const share = smoothstep(HEAD.centre.y - 0.02 - point.y, 0, 0.14) * 0.6;
        const left = smoothstep(point.x, -0.06, 0.06);
        return [["head", 1 - share], ["hairLockLeft", share * left], ["hairLockRight", share * (1 - left)]];
      };
      addCap(builder, quality, hairline, { body: 0.038, crown: 0.04, back: 0.038 }, { weigh, drop: -0.05 });
      addBangs(builder, quality, 5, 94, 0.1, 0.066);
      addSideStrands(builder, quality, -0.6, 0.044);
    },
  },
  bun: {
    moves: ["hairFringe", "hairLockLeft", "hairLockRight"],
    build(builder, quality) {
      addCap(builder, quality, { front: 0.54, side: 0.02, back: -0.46 }, { body: 0.036, crown: 0.036, back: 0.036 });
      addBangs(builder, quality, 5, 96, 0.12, 0.066);
      addSideStrands(builder, quality, -0.6, 0.042);
      const top = getSkullPoint(degToRad(270), 0.86, 0.056);
      builder.ball(top.toArray(), [0.08, 0.072, 0.078], hair, onHead, quality.isFine ? 10 : 6, quality.isFine ? 6 : 4);
    },
  },
};
