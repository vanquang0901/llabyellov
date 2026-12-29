import { MathUtils, Vector3 } from "three";
import { COURT } from "@/features/arena/dimensions";
import { FIXED_STEP } from "@/features/ball/ball-simulation";
import type { Shot } from "@/features/player/clip-types";
import { getContactPoint } from "@/features/player/solve-pose";
import type { Grade } from "@/features/vfx/events";
import { BOUNDS, glide } from "./actor-motion";
import { getRootMotion, getSolver, getTouchPoint } from "./clip-library";
import { compose, FACING_NET, toCourt, type Placement } from "./placement";
import { MIN_CROSSING_DEPTH } from "./shot";
import { getSwing, landsOnTarget, type Skill, type Swing } from "./skills";

const { clamp, degToRad, inverseLerp, lerp } = MathUtils;

/** Vung nhanh nhất có thể khi bấm muộn, và chờ thêm tối đa khi bấm sớm. */
const MIN_SWING = 0.04;
const MAX_WAIT = 0.24;
/** Bóng cao hơn tầm tay thì khó với; thấp hơn thì khi đang nhảy còn hạ tay đánh vớt được. */
const HEIGHT_TOLERANCE = { above: 0.24, below: 0.24, belowInAir: 0.45 };
/** Bóng tấn công phải sang tới đây, nếu không cú đánh chéo nhẹ sẽ rơi lại sân mình. */
const MIN_ATTACK_DEPTH = 0.9;
/**
 * Bóng đã sang lưới thì phải sang hẳn. Đứng càng xa càng cần sâu hơn, nếu không
 * chỉ còn đường chui dưới lưới hoặc vọt lên tận trần. Mức ít nhất phải sâu hơn hẳn mốc mà
 * `planShot` coi là sang lưới, nếu không bóng "vừa đủ sang" lại không được nâng qua lưới.
 */
const MIN_CROSSING = { perMetre: 0.15, min: MIN_CROSSING_DEPTH + 0.1, max: 1.6 };
const PERFECT_SECONDS = 0.05;
const GOOD_SECONDS = 0.1;
/** Với tay quá 70% tầm thì không thể hoàn hảo dù đúng giờ. */
const PERFECT_REACH = 0.7;

export type Strike = {
  swing: Swing;
  /** Tâm bóng lúc chạm. */
  point: Vector3;
  /** Từ bây giờ tới lúc chạm bóng, luôn là bội số của bước vật lý. */
  delay: number;
  /** Thân người phải dời thêm bao nhiêu để tay gặp bóng. */
  shift: { x: number; z: number };
  /** Bóng cao hơn (dương) hoặc thấp hơn tầm tay. */
  rise: number;
  /** Giây lệch so với thời điểm lý tưởng: âm là sớm, dương là muộn. */
  error: number;
  grade: Grade;
  /** Hướng thân người lúc ra đòn mà phương án này được tính cho. */
  yaw: number;
};
/** `unhit`: đã tung bóng phát nhưng không bấm lần thứ hai. `blocked`: luật hoặc tình huống không cho ra đòn này. */
export type MissReason = "early" | "late" | "far" | "unhit" | "blocked";

type Stance = {
  placement: Placement;
  yaw: number;
  /** Vận tốc đang mang theo, khác 0 khi đang nhảy. */
  velocity: { x: number; z: number };
  /** Độ cao chân sau `seconds` nữa; null khi đứng trên sàn. */
  getLift: ((seconds: number) => number) | null;
  /** Phải chạm bóng trước lúc này, tức là trước khi tiếp đất. */
  maxDelay: number;
  /** Hệ số nới khoảng lệch nhịp được tính là hoàn hảo hoặc tốt, theo phản xạ. */
  window?: number;
  /** Hệ số nới khoảng bóng được cao hơn hoặc thấp hơn tầm tay; 1 là mức của máy. */
  slack?: number;
  /** Hệ số nới khoảng thả chuột sớm hoặc muộn mà tay vẫn kịp gặp bóng: chờ lâu hơn và vung gấp hơn; 1 là mức của máy. */
  patience?: number;
};

/** Tâm bóng so với chỗ đứng khi chạm. Đang nhảy thì vị trí do đà nhảy quyết định, không theo clip. */
export function getReachPoint({ def, contact }: Swing, yaw: number, isAirborne: boolean) {
  const point = isAirborne ? getContactPoint(getSolver(def).solve(contact.at), contact.by) : getTouchPoint(def, contact.by, contact.at);
  if (isAirborne) point.y -= getSolver(def).getLift(contact.at);
  return toCourt({ x: 0, z: 0, yaw }, point);
}

/** Bao lâu nữa bóng rơi ngang tầm tay chuẩn. Âm nghĩa là đã rơi qua mất rồi. */
function getCrossing(path: Vector3[], height: number, getLift: Stance["getLift"]) {
  const rise = (i: number) => path[i].y - height - (getLift?.((i + 1) * FIXED_STEP) ?? 0);
  if (path.length < 2) return null;
  if (rise(0) < 0) {
    const falling = (rise(0) - rise(1)) / FIXED_STEP;
    if (falling > 0) return rise(0) / falling;
  }
  let closest = 0;
  for (let i = 0; i < path.length; i++) {
    if (i > 0 && rise(i) <= 0 && rise(i - 1) > 0) return (i + 1) * FIXED_STEP;
    if (Math.abs(rise(i)) < Math.abs(rise(closest))) closest = i;
  }
  return (closest + 1) * FIXED_STEP;
}

export function getGrade(error: number, stretch: number, window = 1): Grade {
  const late = Math.abs(error) / window;
  if (late <= PERFECT_SECONDS && stretch <= PERFECT_REACH) return "perfect";
  if (late <= GOOD_SECONDS) return "good";
  return error < 0 ? "early" : "late";
}

/**
 * Người chơi vừa thả chuột: tay có gặp được bóng không, lúc nào và tốt đến đâu.
 * `path` là đường bóng trước khi chạm sàn nên không bao giờ đánh bóng đã nảy.
 */
export function findStrike(skill: Skill, path: Vector3[], stance: Stance): Strike | MissReason {
  const { placement, yaw, velocity, getLift, maxDelay, window, slack = 1, patience = 1 } = stance;
  const [above, below] = [HEIGHT_TOLERANCE.above * slack, (getLift ? HEIGHT_TOLERANCE.belowInAir : HEIGHT_TOLERANCE.below) * slack];
  const [standard] = skill.clips;
  const main = getSwing(skill, standard);
  const crossing = getCrossing(path, getReachPoint(main, yaw, getLift !== null).y, getLift);
  if (crossing === null) return "late";
  const error = main.seconds - crossing;

  let best: (Strike & { cost: number }) | null = null;
  let isInTime = false;
  for (const id of skill.clips) {
    const swing = getSwing(skill, id);
    const reach = getReachPoint(swing, yaw, getLift !== null);
    // Lao và trượt phải diễn cả người nên không vung gấp hơn được, chỉ chờ được lâu hơn.
    const first = Math.ceil(Math.max(MIN_SWING, swing.seconds * 0.4) / (skill.isFullBody ? 1 : patience) / FIXED_STEP);
    const last = Math.min(path.length, Math.floor(Math.min(swing.seconds + MAX_WAIT * patience, maxDelay) / FIXED_STEP));
    const travel = getLift ? 0 : compose({ x: 0, z: 0, yaw }, getRootMotion(swing.def, swing.contact.at)).x;
    for (let steps = first; steps <= last; steps++) {
      const delay = steps * FIXED_STEP;
      const ball = path[steps - 1];
      const rise = ball.y - reach.y - (getLift?.(delay) ?? 0);
      if (rise > above || rise < -below) continue;
      isInTime = true;
      // Đà nhảy dừng ở giới hạn sân, nên thân người lúc chạm không thể ở bên kia lưới.
      const body = getLift ? glide(placement, velocity, delay) : placement;
      const shift = { x: ball.x - reach.x - body.x, z: ball.z - reach.z - body.z };
      const distance = Math.hypot(shift.x, shift.z);
      const isOverNet = body.x + shift.x + travel < BOUNDS.minX - 0.1;
      if (distance > skill.reach || isOverNet) continue;
      const cost = Math.abs(rise) * 4 + distance * 0.4 + Math.abs(delay - swing.seconds);
      if (best && best.cost <= cost) continue;
      best = { swing, point: ball, delay, shift, rise, error, grade: getGrade(error, distance / skill.reach, window), cost, yaw };
    }
  }
  if (best) return best;
  // Tay đã vung quá muộn thì dù có phương án khác vừa tầm cao, lỗi vẫn là ở nhịp.
  if (error > GOOD_SECONDS) return "late";
  if (isInTime) return "far";
  return error < 0 ? "early" : "late";
}

/** Chỗ quả bóng rơi xuống tới tầm tay của đòn này khi đứng dưới sàn, để người lao biết quay về hướng nào; null khi chưa có đường bóng. */
export function getChasePoint(skill: Skill, path: Vector3[]) {
  const seconds = getCrossing(path, getReachPoint(getSwing(skill, skill.clips[0]), FACING_NET, false).y, null);
  if (seconds === null) return null;
  return path[clamp(Math.round(seconds / FIXED_STEP), 1, path.length) - 1];
}

const FORWARD = Math.PI;
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Góc bay trên mặt sàn. Đập, phát và chắn chỉ đi về phía lưới. */
function getHeading({ kind }: Skill, from: { x: number; z: number }, aim: { x: number; z: number }) {
  const [dx, dz] = [aim.x - from.x, aim.z - from.z];
  const heading = Math.hypot(dx, dz) < 0.05 ? FORWARD : Math.atan2(dz, dx);
  if (kind === "set" || kind === "receive" || kind === "dive") return heading;
  const limit = degToRad(kind === "serve" ? 35 : 68);
  return FORWARD + clamp(wrap(heading - FORWARD), -limit, limit);
}

/** Người quay mặt về hướng ngắm trong giới hạn của kỹ năng. */
export function getFacing(skill: Skill, from: { x: number; z: number }, aim: { x: number; z: number }) {
  const heading = getHeading(skill, from, aim) + (skill.isBackward ? Math.PI : 0);
  const limit = degToRad(skill.turn);
  return FACING_NET + clamp(wrap(FORWARD - heading), -limit, limit);
}

/** Lăn chuột thêm hoặc bớt xoáy: phần trăm của độ xoáy sẵn có, còn cú chuyền vốn không xoáy thì cộng thẳng. */
const SPIN_CONTROL = { share: 0.5, plain: 14 };

function getTopspin({ topspin, float, kind }: Skill, power: number, spin: number) {
  if (float) return undefined;
  if (topspin) return lerp(topspin[0], topspin[1], power) * (1 + spin * SPIN_CONTROL.share);
  return kind === "block" || spin === 0 ? undefined : spin * SPIN_CONTROL.plain;
}

/**
 * Cú đập mạnh phải ra bóng mạnh. Lực từ `from` trở xuống thì bóng rơi đúng chỗ ngắm, không qua được lưới ở tốc độ
 * đó thì đi chậm và bổng hơn. Lực càng quá mức đó thì bóng càng được rơi sâu hơn chỗ ngắm để giữ tốc độ; từ `full`
 * trở lên thì được rơi sâu tới cách vạch `margin` mét (hoặc bằng bán kính lệch, nếu lớn hơn).
 */
const DRIVE = { from: 0.3, full: 0.6, margin: 0.5 };

/** Quãng xa nhất dọc hướng bay mà chỗ rơi còn cách các vạch sân đối phương `margin` mét. */
function getDeepest(from: { x: number; z: number }, heading: number, margin: number) {
  const [toNet, aside] = [-Math.cos(heading), Math.sin(heading)];
  const deep = (from.x + COURT.length / 2 - margin) / toNet;
  const wide = Math.abs(aside) < 1e-6 ? Infinity : (COURT.width / 2 - margin - Math.sign(aside) * from.z) / Math.abs(aside);
  return Math.min(deep, wide);
}

/**
 * Cú tấn công rơi đúng chỗ ngắm, lực chỉ làm bóng nhanh hơn; riêng cú đập đủ mạnh thì giữ tốc độ và rơi sâu hơn
 * khi cần (`DRIVE`). Những cú còn lại thì con trỏ chọn hướng, lực chọn quãng đường, nên bóng chỉ rơi đúng con
 * trỏ khi lực vừa đủ. Bấm sớm thì bóng đi dài và lệch trái, bấm muộn thì ngắn và lệch phải. `spin` từ -1 đến 1,
 * `scatter` là bán kính lệch của cú này.
 */
export function aimShot(skill: Skill, from: { x: number; z: number }, aim: { x: number; z: number }, power: number, error = 0, spin = 0, scatter = 0): Shot {
  const slip = Math.sign(error) * clamp((Math.abs(error) - PERFECT_SECONDS) / 0.12, 0, 1);
  const isOnTarget = landsOnTarget(skill);
  const reach = isOnTarget ? clamp(Math.hypot(aim.x - from.x, aim.z - from.z), ...skill.distance) : lerp(...skill.distance, power);
  const pick = (range: readonly [number, number] | undefined, at = power) => range && lerp(range[0], range[1], at);
  const heading = getHeading(skill, from, aim) + degToRad(9) * slip;
  const isAttack = skill.kind === "spike" || skill.kind === "tip" || skill.kind === "block";
  const minDistance = isAttack ? (from.x + MIN_ATTACK_DEPTH) / -Math.cos(heading) : 0;
  let distance = Math.max(minDistance, reach * (1 - 0.16 * slip));
  const toNet = -Math.cos(heading);
  const depth = distance * toNet - from.x;
  const minDepth = clamp(from.x * MIN_CROSSING.perMetre, MIN_CROSSING.min, MIN_CROSSING.max);
  if (depth > 0 && depth < minDepth) distance = (from.x + minDepth) / toNet;
  const speed = pick(skill.speed);
  const at = (reach: number): Shot["to"] => [from.x + Math.cos(heading) * reach, from.z + Math.sin(heading) * reach];
  const drive = skill.kind === "spike" && speed ? clamp(inverseLerp(DRIVE.from, DRIVE.full, power), 0, 1) : 0;
  const deepest = drive > 0 ? lerp(distance, getDeepest(from, heading, Math.max(DRIVE.margin, scatter)), drive) : 0;
  return {
    to: at(distance),
    deepTo: deepest > distance ? at(deepest) : undefined,
    speed: speed && speed * (1 - 0.15 * Math.abs(slip)),
    // Đã ngắm trúng chỗ rồi thì đánh mạnh hơn là bóng đi thấp và nhanh hơn.
    apex: pick(skill.apex, isOnTarget ? 1 - power : power),
    topspin: getTopspin(skill, power, spin),
    float: skill.float,
  };
}
