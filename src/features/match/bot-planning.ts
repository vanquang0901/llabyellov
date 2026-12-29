import { MathUtils, type Vector3 } from "three";
import { FIXED_STEP } from "@/features/ball/ball-simulation";
import { BOUNDS } from "@/features/gameplay/actor-motion";
import { FACING_NET } from "@/features/gameplay/placement";
import { CROUCH_SECONDS, MAX_JUMP_DRIFT } from "@/features/gameplay/player-control";
import { findSkill, getSwing, type Skill } from "@/features/gameplay/skills";
import { findStrike, getFacing, getReachPoint } from "@/features/gameplay/strike";
import type { Spot } from "./formation";

const { clamp, inverseLerp, lerp } = MathUtils;
/** Hàng sau đập bóng thì chân phải rời sàn từ sau vạch tấn công (3 m), chừa thêm một chút cho chắc. */
const BACK_ROW_TAKEOFF = 3.25;
const GRAVITY = 9.81;

export const PASS = findSkill("ground", "primary", null)!;
export const HIGH_DIG = findSkill("ground", "secondary", "R")!;
export const SET = findSkill("ground", "primary", "Q")!;
export const HIGH_SET = findSkill("ground", "secondary", "Q")!;
export const QUICK_SET = findSkill("ground", "primary", "E")!;
export const SPIKE = findSkill("air", "primary", null)!;
export const TIP = findSkill("air", "primary", "E")!;
export const ROLL_SHOT = findSkill("air", "primary", "R")!;

const SPIKE_REACH = getReachPoint(getSwing(SPIKE, SPIKE.clips[0]), FACING_NET, true);
/** Bóng ngang tầm tay đập ở đỉnh cú nhảy, thấp hơn một chút để còn dư thời gian. */
export const getSpikeHeight = (airSeconds: number) => SPIKE_REACH.y + (GRAVITY / 8) * airSeconds ** 2 - 0.04;
/** Từ lúc bấm nhảy tới lúc ở đỉnh. */
export const getPeakDelay = (airSeconds: number) => CROUCH_SECONDS + airSeconds / 2;
/** Còn cách bóng chừng này thì vươn tay vẫn tới. */
const LEAN = 0.4;
const START_SECONDS = 0.12;
/**
 * Tốc độ chạy dùng để ước lượng, m/s, thấp hơn tốc độ thật trong `actor-motion` một chút cho chắc. Rảnh tay mà lùi
 * về cuối sân thì quay hẳn người lại chạy, nên lùi cũng nhanh gần bằng lên lưới.
 */
const RUN_SPEEDS = { forward: 4.8, backward: 4.6, side: 3.9 };
/** Chạy nước rút thì quay người theo hướng chạy nên hướng nào cũng nhanh như nhau, nhưng không vừa chạy vừa lấy lực được. */
const SPRINT_SPEED = 6.1;
/** Lùi xa chỗ chạm bóng chừng này để lấy đà, mét. */
const APPROACH = 3.5;
/** Chạy đà chậm hơn kế hoạch tối đa chừng này giây thì cú nhảy vẫn còn với tới bóng. */
const LATE_APPROACH = 0.12;

const getDistance = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

/** Giây để chạy từ `from` tới `to`, theo tốc độ riêng của từng hướng; `isSprinting` là chạy nước rút. */
export function getRunSeconds(from: Spot, to: Spot, pace: number, lean = LEAN, isSprinting = false) {
  const distance = getDistance(from, to);
  if (distance <= lean) return 0;
  const [dx, dz] = [(to.x - from.x) / distance, (to.z - from.z) / distance];
  const speed = isSprinting ? SPRINT_SPEED : Math.hypot(dx * (dx < 0 ? RUN_SPEEDS.forward : RUN_SPEEDS.backward), dz * RUN_SPEEDS.side);
  return START_SECONDS + (distance - lean) / (speed * pace);
}

/** Từ chỗ đứng tới chỗ chạm bóng khi phát. Phát nhảy còn chạy đà vài mét rồi mới đánh. */
export const getServeReach = (skill: Skill) => getReachPoint(getSwing(skill, skill.clips[0]), FACING_NET, false);

export type Contact = { point: Vector3; at: number };

/** Lúc bóng rơi xuống ngang độ cao `height` ở phần sân nhà (`side` 1) hoặc sân bên kia (-1). */
export function findDescent(path: Vector3[], height: number, now: number, side: 1 | -1 = 1): Contact | null {
  for (let i = 1; i < path.length; i++) {
    if (path[i].y <= height && path[i - 1].y > height && path[i].x * side > 0.2) return { point: path[i], at: now + (i + 1) * FIXED_STEP };
  }
  return null;
}

export type Stand = Contact & { skill: Skill; spot: Spot };

/** Đứng đâu thì tay gặp bóng khi dùng kỹ năng này, null nếu bóng không đi qua tầm tay. */
export function findStand(skill: Skill, path: Vector3[], now: number, aim: Spot): Stand | null {
  // Clip đầu là tầm chuẩn, các clip sau cho bóng thấp hơn.
  for (const id of skill.clips) {
    const swing = getSwing(skill, id);
    const contact = findDescent(path, getReachPoint(swing, FACING_NET, false).y, now);
    if (!contact) continue;
    const reach = getReachPoint(swing, getFacing(skill, contact.point, aim), false);
    const [x, z] = [contact.point.x - reach.x, contact.point.z - reach.z];
    const spot = { x: clamp(x, BOUNDS.minX, BOUNDS.maxX), z: clamp(z, -BOUNDS.maxZ, BOUNDS.maxZ) };
    if (getDistance(spot, { x, z }) < skill.reach) return { ...contact, skill, spot };
  }
  return null;
}

export type Reflex = { skill: Skill; contactAt: number; releaseAt: number; stretch: number };

/**
 * Đứng nguyên tại `spot` mà vung tay đúng nhịp thì đòn này có chạm được bóng không, tính đúng theo luật chạm bóng của
 * người chơi. Trả về lúc nên thả chuột và tay phải với xa bao nhiêu mét (`stretch`); null khi bóng không đi qua tầm tay.
 */
export function findReflex(skill: Skill, path: Vector3[], now: number, spot: Spot, aim: Spot): Reflex | null {
  const swing = getSwing(skill, skill.clips[0]);
  const cross = findDescent(path, getReachPoint(swing, FACING_NET, false).y, now);
  if (!cross) return null;
  const releaseAt = Math.max(now, cross.at - swing.seconds);
  const yaw = getFacing(skill, spot, aim);
  const rest = path.slice(Math.round((releaseAt - now) / FIXED_STEP));
  const strike = findStrike(skill, rest, { placement: { x: spot.x, z: spot.z, yaw }, yaw, velocity: { x: 0, z: 0 }, getLift: null, maxDelay: Infinity });
  if (typeof strike !== "object") return null;
  return { skill, contactAt: releaseAt + strike.delay, releaseAt, stretch: Math.hypot(strike.shift.x, strike.shift.z) };
}

/** Lực cần có để bóng đi được `distance` mét. */
const getPower = ({ distance: [min, max] }: Skill, distance: number) => clamp(inverseLerp(min, max, distance), 0, 1);

/** Đích của đường chuyền hai không được sát lưới hơn mức này, kẻo bóng lọt sang sân bên kia. */
const SET_NET_GAP = 0.55;

/**
 * Đường chuyền hai phải ngang tầm tay đập tại `hit`, nên đích trên sàn nằm xa hơn
 * điểm đó. Tính phần quãng đường bóng đã đi khi rơi xuống tới tầm đập. `netGap`: đích được sát lưới tới đâu.
 */
export function aimSet(
  skill: Skill, from: Vector3, hit: Spot, spikeHeight: number, netGap = SET_NET_GAP,
): { aim: Spot; power: number; seconds: number; apex: number } {
  const wanted = getDistance(from, hit);
  let [distance, seconds, apex] = [wanted, 0, 0];
  for (let i = 0; i < 4; i++) {
    const [low, high] = skill.apex!;
    apex = lerp(low, high, getPower(skill, distance));
    const rise = Math.sqrt((2 * Math.max(0, apex - from.y)) / GRAVITY);
    seconds = rise + Math.sqrt((2 * Math.max(0, apex - spikeHeight)) / GRAVITY);
    distance = (wanted * (rise + Math.sqrt((2 * apex) / GRAVITY))) / seconds;
  }
  const ratio = distance / Math.max(wanted, 0.01);
  // Đích lọt sang bên kia lưới thì thành đưa bóng cho đối phương.
  const aim = { x: Math.max(netGap, from.x + (hit.x - from.x) * ratio), z: from.z + (hit.z - from.z) * ratio };
  return { aim, power: getPower(skill, getDistance(from, aim)), seconds, apex };
}

export type Approach = {
  contact: Contact;
  /** Chỗ thân người phải ở lúc tay chạm bóng. */
  target: Spot;
  /** Chỗ lùi ra đứng chờ để có đà dài. */
  start: Spot;
  jumpAt: number;
  /** Giây còn dư trước khi phải bắt đầu chạy. */
  slack: number;
};

/** Thân người đứng đâu thì tay đập gặp bóng ở `point`. */
export const getSpikeSpot = ({ x, z }: Spot): Spot => ({ x: Math.max(BOUNDS.minX, x - SPIKE_REACH.x), z: z - SPIKE_REACH.z });

/** Chỗ lùi ra lấy đà cho cú đập ở `target`: thẳng phía sau, hơi lệch ra biên để chạy chéo vào. */
export function getApproachStart(target: Spot): Spot {
  return { x: Math.min(BOUNDS.maxX, target.x + APPROACH), z: clamp(target.z + clamp(target.z * 0.35, -1.2, 1.2), -BOUNDS.maxZ, BOUNDS.maxZ) };
}

/** Quãng đà nhảy mang người đi được từ lúc bấm nhảy tới lúc ở đỉnh, mét. */
export const getCarry = (airSeconds: number) => MAX_JUMP_DRIFT * getPeakDelay(airSeconds);

/** Từ `from`, ít nhất bao lâu nữa thì tay ở đỉnh cú nhảy tại chỗ đập `target`: chạy tới chỗ giậm nhảy rồi bật lên. */
export function getAttackSeconds(from: Spot, target: Spot, pace: number, airSeconds: number) {
  return getRunSeconds(from, target, pace, getCarry(airSeconds)) + getPeakDelay(airSeconds);
}

/**
 * Lịch nhảy đập để tay gặp bóng ở đỉnh cú nhảy, null nếu đường chuyền không đập được hoặc không còn kịp.
 * `isBackRow`: hàng sau phải giậm nhảy từ sau vạch 3 m, nên chỉ đập được bóng rơi đủ xa lưới. `isRolling`: người này
 * đang chạy đà sẵn rồi, không mất nhịp khởi động.
 */
export function planApproach(
  path: Vector3[], now: number, freeAt: number, placement: Spot, pace: number, airSeconds: number, isBackRow = false, isRolling = false,
): Approach | null {
  const contact = findDescent(path, getSpikeHeight(airSeconds), now);
  if (!contact) return null;
  const { point: { x, z } } = contact;
  if (x > 4.2 || Math.abs(z) > 5) return null;
  const target = getSpikeSpot(contact.point);
  if (isBackRow && target.x + getCarry(airSeconds) < BACK_ROW_TAKEOFF) return null;
  const jumpAt = contact.at - getPeakDelay(airSeconds);
  const slack = jumpAt - freeAt - getRunSeconds(placement, target, pace, getCarry(airSeconds));
  return slack < -LATE_APPROACH - (isRolling ? START_SECONDS : 0) ? null : { contact, target, start: getApproachStart(target), jumpAt, slack };
}
