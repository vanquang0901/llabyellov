import { Vector3 } from "three";
import { swatchUv, type SwatchName } from "./athlete-atlas";
import { chain, level, rigid, type BodyShape, type Quality } from "./body-shape";
import type { SkinBuilder, Surface } from "./skin-builder";

/**
 * Đầu hoạt hình: to, tròn, hàm đầy. Khớp cổ và khớp đầu giữ nguyên chỗ. Nửa trên
 * của sọ không được to thêm: tay đập và tay phát bóng lướt qua cách trục đầu chỉ
 * 12 tới 16 cm ở cao độ 1,94 m trở lên (O08, O10 tới O12, SV05, SV07), nên phần
 * "đầu to" còn lại đến từ tóc dựng trên đỉnh và phía sau, nơi không có tay đi qua.
 * `height` là nửa trên (tâm tới đỉnh), `chin` là nửa dưới (tâm tới cằm), ngắn hơn để lộ cổ.
 */
export const HEAD = { centre: new Vector3(0, 1.766, -0.02), height: 0.206, chin: 0.188, width: 0.174, front: 0.142, back: 0.166 };

const flat = (name: SwatchName): Surface => {
  const uv = swatchUv(name);
  return () => uv;
};

/** Cao độ của sọ tại `t`, chạy từ -1 (cằm) tới 1 (đỉnh đầu). */
export const getSkullHeight = (t: number) => HEAD.centre.y + t * (t < 0 ? HEAD.chin : HEAD.height);
const getSkullLevel = (y: number) => (y - HEAD.centre.y) / (y < HEAD.centre.y ? HEAD.chin : HEAD.height);

/** Biên dạng theo chiều cao: má và hàm đầy, cằm tròn, sọ tròn. */
function getProfile(t: number) {
  const bulge = (power: number) => Math.max(0, 1 - Math.abs(t) ** power) ** (1 / power);
  const side = t < 0 ? bulge(2.4) : bulge(2.15);
  return { width: HEAD.width * side, front: HEAD.front * (t < 0 ? bulge(1.6) : bulge(2.1)), back: HEAD.back * (t < 0 ? bulge(2.1) : bulge(2.2)) };
}

/**
 * Điểm trên hộp sọ ở góc `angle` quanh trục đứng (0 là bên trái, 90° là chính
 * diện) và cao độ `t`, đẩy ra ngoài `lift` mét. Tóc và nét mặt đều bám theo hàm này.
 */
export function getSkullPoint(angle: number, t: number, lift = 0) {
  const at = (a: number, s: number) => {
    const level = Math.max(-1, Math.min(1, s));
    const { width, front, back } = getProfile(level);
    const sin = Math.sin(a);
    return new Vector3(Math.cos(a) * width, getSkullHeight(s) - HEAD.centre.y, sin * (sin >= 0 ? front : back)).add(HEAD.centre);
  };
  const point = at(angle, t);
  if (lift === 0) return point;
  const step = 0.02;
  const around = at(angle + step, t).sub(at(angle - step, t));
  const up = at(angle, t + step).sub(at(angle, t - step));
  const normal = up.cross(around);
  // Sát hai cực đạo hàm theo góc triệt tiêu, khi đó pháp tuyến là hướng từ tâm ra.
  if (normal.lengthSq() < 1e-12) normal.copy(point).sub(HEAD.centre);
  return point.addScaledVector(normal.normalize(), lift);
}

/** Điểm trên mặt trước ứng với toạ độ (`x`, `y`) nhìn chính diện. */
function getFacePoint(x: number, y: number, lift: number) {
  const t = getSkullLevel(y);
  const { width } = getProfile(t);
  return getSkullPoint(Math.acos(Math.max(-1, Math.min(1, x / width))), t, lift);
}

/** Mắt to, tròn và đặt thấp: nửa dưới khuôn mặt là mắt và miệng, nửa trên là trán và tóc mái. */
const EYE = { x: 0.078, y: 1.706, width: 0.0325, height: 0.038 };
const EAR = { y: 1.708, radius: [0.034, 0.046, 0.026] as [number, number, number] };
/** Miệng cười nhỏ, nét mảnh: bề ngang chừng 22% bề ngang mặt. */
const MOUTH = { y: 1.634, half: 0.039, dip: 0.019, thick: 0.0105 };
const INSIDE = HEAD.centre;

function addEye(builder: SkinBuilder, sign: number, shape: BodyShape, quality: Quality) {
  const head = rigid("head");
  const oval = (cx: number, cy: number, rx: number, ry: number, lift: number, name: SwatchName, count: number) => {
    const rim = Array.from({ length: count }, (_, i) => {
      const angle = (i / count) * Math.PI * 2;
      return getFacePoint(cx + Math.cos(angle) * rx, cy + Math.sin(angle) * ry, lift);
    });
    builder.grid([rim], flat(name), head, { start: getFacePoint(cx, cy, lift + 0.0015), inside: INSIDE });
  };
  const x = EYE.x * sign;
  // Mắt là ba lớp chồng lên nhau: viền sẫm, vành mống mắt nâu rồi con ngươi sẫm.
  oval(x, EYE.y, EYE.width, EYE.height, 0.003, "eye", quality.isFine ? 16 : 8);
  oval(x, EYE.y - 0.002, EYE.width * 0.8, EYE.height * 0.8, 0.0042, "iris", quality.isFine ? 14 : 7);
  oval(x, EYE.y - 0.002, EYE.width * 0.56, EYE.height * 0.58, 0.0054, "eye", quality.isFine ? 12 : 6);
  // Đốm sáng nằm cùng một phía ở cả hai mắt, như được chiếu từ một ngọn đèn.
  oval(x - 0.009, EYE.y + 0.0135, 0.0105, 0.0115, 0.0066, "shine", quality.isFine ? 10 : 5);

  /** Dải mảnh chạy theo đường `at(s)`, `s` từ 0 tới 1, dày `width(s)`. */
  const stroke = (at: (s: number) => [number, number], width: (s: number) => number, name: SwatchName, steps: number, lift = 0.0035) => {
    const edges = [1, -1].map((edge) =>
      Array.from({ length: steps + 1 }, (_, i) => {
        const [px, py] = at(i / steps);
        return getFacePoint(px, py + (edge * width(i / steps)) / 2, lift);
      }),
    );
    builder.grid(edges, flat(name), head, { closed: false, inside: INSIDE });
  };
  // Lông mày: một nét ngắn và đậm, đầu trong (`s` = 0) thấp hơn đầu ngoài; nhìn xa vẫn thấy nên bản xa cũng có.
  const { length, thick, slant, arch } = shape.brow;
  stroke(
    (s) => [x + (s - 0.5) * length * sign, EYE.y + 0.066 + Math.sin(s * Math.PI) * arch + (s - 0.5) * slant],
    (s) => thick * (0.62 + 0.38 * Math.sin(Math.PI * (0.12 + 0.76 * s))),
    "brow",
    quality.isFine ? 6 : 2,
  );
  if (!quality.isFine) return;
  oval(x + 0.01, EYE.y - 0.017, 0.0048, 0.0054, 0.0066, "shine", 6);
  if (!shape.hasLashes) return;
  // Mi trên đậm chạy quá đuôi mắt, có ba sợi mi hất ra ngoài.
  const lid = (s: number): [number, number] => {
    const angle = Math.PI * (0.1 + 0.95 * s);
    return [x - Math.cos(angle) * (EYE.width + 0.0015) * sign, EYE.y + Math.sin(angle) * (EYE.height + 0.0015)];
  };
  stroke(lid, (s) => 0.004 + 0.006 * s, "eye", 8, 0.0042);
  for (const [s, length] of [[0.97, 0.019], [0.84, 0.017], [0.7, 0.013]] as const) {
    const [rx, ry] = lid(s);
    const [nx, ny] = lid(s - 0.1);
    const out = [0.82 * sign, 0.58];
    builder.grid([[getFacePoint(rx, ry, 0.0042), getFacePoint(nx, ny, 0.0042)]], flat("eye"), head, {
      closed: false,
      start: getFacePoint((rx + nx) / 2 + out[0] * length, (ry + ny) / 2 + out[1] * length, 0.0042),
      inside: INSIDE,
    });
  }
}

/** Đầu, tai, cổ và nét mặt. Không có mũi: nét hoạt hình chỉ cần mắt to và miệng cười. */
export function addHead(builder: SkinBuilder, shape: BodyShape, quality: Quality) {
  const skin = flat("skin");
  const head = rigid("head");
  const { centre } = HEAD;

  const stacks = quality.isFine ? 14 : 8;
  const rings = Array.from({ length: stacks - 1 }, (_, i) => {
    const t = -Math.cos(((i + 1) / stacks) * Math.PI);
    const { width, front, back } = getProfile(t);
    return level(getSkullHeight(t), width, front, 0, centre.z, back);
  });
  builder.loft(rings, skin, head, quality.head, { start: [0, getSkullHeight(-1), centre.z], end: [0, getSkullHeight(1), centre.z] });

  for (const sign of [1, -1]) {
    // Vành tai to, dẹt, vểnh ra hai bên ngang tầm mắt; to hay thấp hơn nữa thì bắp tay giơ sát đầu quệt vào.
    const { width } = getProfile(getSkullLevel(EAR.y));
    builder.ball([(width - 0.002) * sign, EAR.y, centre.z - 0.006], EAR.radius, skin, head, quality.isFine ? 8 : 5, quality.isFine ? 6 : 4);
    addEye(builder, sign, shape, quality);
  }

  // Miệng cười: một nét cong mảnh, hai khoé nhếch lên.
  const steps = quality.isFine ? 10 : 4;
  const edges = [1, -1].map((edge) =>
    Array.from({ length: steps + 1 }, (_, i) => {
      const s = (i / steps) * 2 - 1;
      const taper = 0.6 + 0.4 * Math.sqrt(1 - s * s * 0.9);
      return getFacePoint(s * MOUTH.half, MOUTH.y - MOUTH.dip * (1 - s * s) + (edge * MOUTH.thick * taper) / 2, 0.0035);
    }),
  );
  builder.grid(edges, flat("mouth"), head, { closed: false, inside: INSIDE });

  // Cổ ngắn và thon, lộ ra giữa cằm và cổ áo; phần trên chui vào trong đầu.
  builder.loft(
    [level(1.49, 0.056, 0.052, 0, -0.014), level(1.54, 0.05, 0.047, 0, -0.014), level(1.59, 0.047, 0.045, 0, -0.012), level(1.64, 0.045, 0.044, 0, -0.01)],
    skin,
    chain((p) => p.y, ["chest", "neck"], [[1.56, 0.022]]),
    quality.limb,
  );
}
