import type { Key, PoseInput, Vec3 } from "../pose";

type GaitOptions = {
  /** Thời gian một chu kỳ hai bước. */
  cycle: number;
  speed: number;
  /** Hướng đi so với hướng mặt. */
  direction: readonly [x: number, z: number];
  /** Phần chu kỳ mà một bàn chân chạm đất; dưới 0,5 là có pha bay (chạy). */
  duty: number;
  halfWidth: number;
  lift: number;
  strike: number;
  push: number;
  hipHeight: number;
  bounce: number;
  /** Hướng mũi chân và chậu khi chạy ngang, độ. */
  yaw?: number;
  pelvis: number;
  spine: number;
  /** Hai đầu nhịp vung tay. Bỏ `armBack` nếu tay giữ nguyên. */
  armFront: Vec3;
  armBack?: Vec3;
  sway?: number;
};

const FRAMES = 16;
const wrap = (value: number) => ((value % 1) + 1) % 1;
const ease = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Chu kỳ bước chân tại chỗ. Bàn chân chạm đất trôi ngược đúng bằng tốc độ di
 * chuyển, nên khi bộ điều khiển đẩy nhân vật đi thì chân không bị trượt.
 */
/** Độ võng (m) của cung vung tay ở giữa nhịp. */
const ARM_SAG = 0.035;

export function gait(options: GaitOptions): Key[] {
  const { cycle, speed, direction, duty, halfWidth, lift, strike, push, hipHeight, bounce, yaw = 0, sway = 6 } = options;
  const stride = speed * duty * cycle;
  const isRun = duty < 0.5;

  const foot = (phase: number) => {
    if (phase < duty) {
      const t = phase / duty;
      const heel = t < 0.18 ? mix(strike, 0, t / 0.18) : t > 0.55 ? push * ((t - 0.55) / 0.45) ** 1.5 : 0;
      return { along: stride * (0.5 - t), up: 0, heel };
    }
    const t = (phase - duty) / (1 - duty);
    const up = lift * Math.sin(Math.PI * t ** (isRun ? 0.75 : 0.85));
    return { along: stride * (ease(t) - 0.5), up, heel: mix(push, strike, ease(Math.min(1, t * 1.15))) + (isRun ? 28 * Math.sin(Math.PI * t) : 0) };
  };

  const pose = (phase: number): PoseInput => {
    const [left, right] = [foot(wrap(phase)), foot(wrap(phase + 0.5))];
    const swing = Math.cos(phase * Math.PI * 2);
    const place = ({ along, up }: ReturnType<typeof foot>, side: 1 | -1): Vec3 => [
      halfWidth * side + direction[0] * along, up, 0.1 + direction[1] * along,
    ];
    const { armFront, armBack = armFront } = options;
    // Tay vung ngược với chân cùng bên.
    // Bàn tay đi theo cung con lắc: thấp nhất khi ngang hông, không chạy thẳng giữa hai đầu nhịp.
    const arm = (t: number): Vec3 =>
      [0, 1, 2].map((i) => mix(armBack[i], armFront[i], (t + 1) / 2) - (i === 1 && options.armBack ? ARM_SAG * (1 - t * t) : 0)) as unknown as Vec3;
    const step = Math.cos((phase - duty / 2 + 0.03) * Math.PI * 4);
    return {
      hips: [0, hipHeight - bounce * step * (isRun ? 1 : -1), 0],
      pelvis: [options.pelvis, yaw - swing * sway * direction[1], 0],
      spine: [options.spine, -yaw * 0.75 + swing * sway * 1.8 * direction[1], 0],
      head: [2, 0, 0],
      footL: place(left, 1), heelL: left.heel, toeL: 4 + yaw,
      footR: place(right, -1), heelR: right.heel, toeR: 4 - yaw,
      knee: 4,
      armL: arm(-swing * Math.sign(direction[1] || 1)), armR: arm(swing * Math.sign(direction[1] || 1)),
      palm: [-1, 0, 0.2], flex: 0, curl: isRun ? 50 : 30,
    };
  };

  // Thêm vài khung ngoài hai đầu để đường cong khép kín khi lặp.
  return Array.from({ length: FRAMES + 5 }, (_, i): Key => [((i - 2) / FRAMES) * cycle, pose((i - 2) / FRAMES)]);
}
