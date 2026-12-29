import type { ClipDef } from "../clip-types";
import type { Key, PoseInput } from "../pose";

/** Tư thế nền. Clip bắt đầu và kết thúc ở đây nên nối với nhau không bị giật. */
export const STAND: PoseInput = {
  hips: [0, 0.992, 0], pelvis: [0, 0, 0], spine: [3, 0, 0], head: [0, 0, 0],
  arm: [0.07, -0.57, 0.08], palm: [-1, 0, 0.1], flex: 5, curl: 25,
  footL: [0.12, 0, 0.13], footR: [-0.12, 0, 0.11], heel: 0, toe: 8, knee: 8,
};

export const READY: PoseInput = {
  hips: [0, 0.8, -0.12], pelvis: [24, 0, 0], spine: [18, 0, 0], head: [2, 0, 0],
  arm: [-0.01, -0.3, 0.38], palm: [-0.6, 0.6, 0.4], flex: 0, curl: 20,
  footL: [0.27, 0, 0.17], footR: [-0.27, 0, 0.05], heel: 12, toe: 12, knee: 14,
};

export const BLOCK_READY: PoseInput = {
  hips: [0, 0.88, -0.06], pelvis: [12, 0, 0], spine: [6, 0, 0], head: [-6, 0, 0],
  arm: [0.0, 0.1, 0.3], palm: [0, 0.1, 1], flex: -10, curl: 8,
  footL: [0.2, 0, 0.12], footR: [-0.2, 0, 0.12], heel: 4, toe: 6, knee: 8,
};

/** Cuối đà: hai chân đã cắm, hai tay vung hết ra sau. */
export const PLANT: PoseInput = {
  hips: [0, 0.7, -0.04], pelvis: [32, -22, 0], spine: [14, -8, 0], head: [-4, 0, 0],
  arm: [0.16, -0.28, -0.46], palm: [-0.4, 0, -0.9], flex: 0, curl: 25,
  footL: [0.17, 0, 0.2], footR: [-0.17, 0, -0.06], heelL: 0, heelR: 6, toeL: -28, toeR: 34, knee: 6,
};

/** Nằm sấp sau khi lao người, hai tay chống cạnh ngực. */
export const PRONE: PoseInput = {
  hips: [0, 0.14, 0], pelvis: [86, 0, 0], spine: [-14, 0, 0], head: [6, 0, 0],
  arm: [0.2, -0.13, 0.14], palm: [0, -1, 0], elbow: [1, 0.1, -0.7], flex: -25, curl: 5,
  footL: [0.12, 0.06, -1.04], footR: [-0.12, 0.06, -1.04], heel: 165, toe: 0, knee: 4,
};

/**
 * Ngồi bệt sau khi ngã ngửa, hai tay chống phía sau. Lòng bàn tay quay vào trong: cẳng tay ở thế này gần
 * như dựng đứng, đặt lòng bàn tay úp thẳng xuống thì nó song song cẳng tay và bàn tay lật trong một khung hình.
 */
export const SEATED: PoseInput = {
  hips: [0, 0.17, -0.45], pelvis: [-18, 0, 0], spine: [30, 0, 0], head: [4, 0, 0],
  arm: [0.14, -0.42, -0.3], palm: [-1, -0.3, 0], flex: -60, curl: 5,
  footL: [0.2, 0, 0.22], footR: [-0.2, 0, 0.16], heel: 0, toe: 10, knee: 10,
};

/** Hai cẳng tay khép phẳng để đệm bóng. */
export const PLATFORM: PoseInput = {
  arm: [-0.165, -0.3, 0.48], palm: [-0.55, 0.8, 0], elbow: [0.2, -1, 0], flex: 0, curl: 65,
};

/** Tư thế sẵn sàng nhưng giữ nguyên chỗ hai bàn chân đang đứng. */
export function settle(feet: Pick<PoseInput, "footL" | "footR" | "plantL" | "plantR">, base = READY): PoseInput {
  const { footL, footR, ...body } = base;
  void footL;
  void footR;
  return { ...body, ...feet };
}

type Step = { land: number; lift: number; at: readonly [x: number, z: number]; toe?: number };

/** Chuỗi bước chân: mỗi bước đứng yên từ lúc đặt gót tới lúc nhấc mũi. */
export function footsteps(side: "L" | "R", steps: Step[], { height = 0.1, strike = -10, push = 38 } = {}): Key[] {
  const keys: Key[] = [];
  steps.forEach(({ land, lift, at: [x, z], toe = 6 }, i) => {
    const pose = (up: number, heel: number): PoseInput => ({ [`plant${side}`]: [x, up, z], [`heel${side}`]: heel, [`toe${side}`]: toe });
    keys.push([land, pose(0, i === 0 ? 0 : strike)]);
    if (i > 0 && land + 0.05 < lift) keys.push([land + 0.05, pose(0, 0)]);
    const next = steps[i + 1];
    if (!next) return;
    if (lift - 0.1 > land + 0.06) keys.push([lift - 0.1, pose(0, 4)]);
    keys.push([lift, pose(0, push)]);
    const [nextX, nextZ] = next.at;
    keys.push([
      lift + (next.land - lift) * 0.45,
      { [`plant${side}`]: [(x + nextX) / 2, height, z + (nextZ - z) * 0.5], [`heel${side}`]: push * 0.8 },
    ]);
  });
  return keys;
}

type ClipInput = Omit<ClipDef, "duration"> & { duration?: number };

/** Thời lượng mặc định là khung chính cuối cùng. */
export function clip(def: ClipInput): ClipDef {
  return { ...def, duration: def.duration ?? Math.max(...def.keys.map(([time]) => time)) };
}
