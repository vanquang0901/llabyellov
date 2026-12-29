/**
 * Ngôn ngữ mô tả tư thế. Tác giả clip chỉ đặt chậu, thân, bàn tay và bàn chân;
 * góc khuỷu và gối do IK tính ra. Chân đã chạm đất thì đứng yên và tay chạm
 * bóng đúng chỗ, điều rất khó giữ nếu nhập tay từng góc khớp.
 *
 * Hệ trục của clip: +Z là hướng mặt lúc bắt đầu, +X là bên trái, đơn vị mét.
 * Tay dùng [ra ngoài, lên, tới trước] tính từ khớp vai, trục đứng luôn thẳng
 * đứng và chỉ xoay theo hướng ngực. Góc tính bằng độ: gập tới trước, quay sang
 * trái và nghiêng sang phải là số dương.
 */
export type Vec3 = readonly [number, number, number];

const SPLIT = {
  arm: ["armL", "armR"],
  hand: ["handL", "handR"],
  palm: ["palmL", "palmR"],
  elbow: ["elbowL", "elbowR"],
  flex: ["flexL", "flexR"],
  curl: ["curlL", "curlR"],
  heel: ["heelL", "heelR"],
  toe: ["toeL", "toeR"],
  knee: ["kneeL", "kneeR"],
} as const;

type VectorChannel =
  | "hips" | "pelvis" | "spine" | "head"
  | "armL" | "armR" | "handL" | "handR" | "palmL" | "palmR" | "elbowL" | "elbowR"
  | "footL" | "footR" | "plantL" | "plantR";
type NumberChannel =
  | "flexL" | "flexR" | "curlL" | "curlR" | "heelL" | "heelR" | "toeL" | "toeR" | "kneeL" | "kneeR";

/**
 * hips: vị trí chậu, y là độ cao khớp háng khi chưa cộng độ nhảy.
 * pelvis/spine/head: [gập, quay, nghiêng]; head tính theo hướng nhân vật.
 * arm: cổ tay so với vai. hand: cổ tay trong hệ trục clip, dùng khi tay chống đất.
 * palm: hướng lòng bàn tay. elbow: hướng khuỷu chĩa ra (bỏ trống thì tự chọn).
 * flex: gập cổ tay về phía lòng bàn tay. curl: co ngón.
 * foot: ức bàn chân [x, độ cao, z] so với nhân vật ngay tại khung đó. plant: như
 * foot nhưng trong hệ trục clip, dùng khi chân đứng yên còn người lướt qua.
 * heel: độ nhấc gót. toe: xoay mũi chân ra ngoài.
 * knee: mở gối ra ngoài.
 */
export type Pose = Partial<Record<VectorChannel, Vec3> & Record<NumberChannel, number>>;
export type PoseInput = Pose & {
  arm?: Vec3; hand?: Vec3; palm?: Vec3; elbow?: Vec3;
  flex?: number; curl?: number; heel?: number; toe?: number; knee?: number;
};

export type Key = readonly [time: number, pose: PoseInput];

/** Tách kênh dùng chung hai bên (`arm`) thành kênh từng bên (`armL`, `armR`). */
export function expand(input: PoseInput): Pose {
  const pose: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(input)) {
    const sides = SPLIT[name as keyof typeof SPLIT];
    if (sides) for (const side of sides) pose[side] ??= input[side as keyof PoseInput] ?? value;
    else pose[name] = value;
  }
  return pose as Pose;
}

const swapSide = (name: string) =>
  name.endsWith("L") ? `${name.slice(0, -1)}R` : name.endsWith("R") ? `${name.slice(0, -1)}L` : name;

/** Lật trái phải, nhờ vậy clip hai bên chỉ phải làm một lần. */
export function mirrorPose(pose: Pose): Pose {
  const mirrored: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(pose)) {
    let next: unknown = value;
    if (name === "hips" || /^(foot|plant|hand)/.test(name)) {
      const [x, y, z] = value as Vec3;
      next = [-x, y, z];
    } else if (name === "pelvis" || name === "spine" || name === "head") {
      const [pitch, yaw, roll] = value as Vec3;
      next = [pitch, -yaw, -roll];
    }
    mirrored[swapSide(name)] = next;
  }
  return mirrored as Pose;
}

type Track = { times: number[]; values: number[][] };

/**
 * Nội suy bậc ba đơn điệu (Fritsch-Carlson): mượt nhưng không vọt quá khung
 * chính, nên bàn chân không lún xuống sàn giữa hai khung.
 */
function buildTangents(times: number[], values: number[][]) {
  const count = times.length;
  const size = values[0].length;
  const tangents = values.map(() => new Array<number>(size).fill(0));
  for (let c = 0; c < size; c++) {
    const slope = (i: number) => (values[i + 1][c] - values[i][c]) / (times[i + 1] - times[i]);
    for (let i = 1; i < count - 1; i++) {
      const [before, after] = [slope(i - 1), slope(i)];
      if (before * after <= 0) continue;
      const [h0, h1] = [times[i] - times[i - 1], times[i + 1] - times[i]];
      const [w0, w1] = [2 * h1 + h0, h1 + 2 * h0];
      tangents[i][c] = (w0 + w1) / (w0 / before + w1 / after);
    }
  }
  return tangents;
}

export function createCurve(keys: { time: number; value: number[] }[]) {
  // Hai khung trùng thời điểm thì khung khai báo sau được giữ.
  const sorted = [...keys]
    .sort((a, b) => a.time - b.time)
    .filter(({ time }, i, all) => i === all.length - 1 || all[i + 1].time - time > 1e-4);
  const track: Track = { times: sorted.map(({ time }) => time), values: sorted.map(({ value }) => value) };
  const { times, values } = track;
  const tangents = buildTangents(times, values);
  return (time: number): number[] => {
    if (time <= times[0]) return values[0];
    const last = times.length - 1;
    if (time >= times[last]) return values[last];
    let i = 0;
    while (time > times[i + 1]) i++;
    const h = times[i + 1] - times[i];
    const t = (time - times[i]) / h;
    const [t2, t3] = [t * t, t * t * t];
    return values[i].map(
      (value, c) =>
        value * (2 * t3 - 3 * t2 + 1) +
        tangents[i][c] * h * (t3 - 2 * t2 + t) +
        values[i + 1][c] * (3 * t2 - 2 * t3) +
        tangents[i + 1][c] * h * (t3 - t2),
    );
  };
}
