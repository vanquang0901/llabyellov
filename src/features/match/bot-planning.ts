import { MathUtils, type Vector3 } from "three";
import { FIXED_STEP } from "@/features/ball/ball-simulation";
import { BOUNDS } from "@/features/gameplay/actor-motion";
import { FACING_NET } from "@/features/gameplay/placement";
import { CROUCH_SECONDS, MAX_JUMP_DRIFT } from "@/features/gameplay/player-control";
import { findSkill, getSwing, type Skill } from "@/features/gameplay/skills";
import { getFacing, getReachPoint } from "@/features/gameplay/strike";
import type { Spot } from "./formation";

const { clamp, inverseLerp, lerp } = MathUtils;
const GRAVITY = 9.81;

export const PASS = findSkill("ground", "primary", null)!;
export const SET = findSkill("ground", "primary", "Q")!;
export const HIGH_SET = findSkill("ground", "secondary", "Q")!;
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
const RUN_SPEEDS = { forward: 4.8, backward: 2.9, side: 3.9 };
/** Lùi xa chỗ chạm bóng chừng này để lấy đà, mét. */
const APPROACH = 3.5;

const getDistance = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

/** Giây để chạy từ `from` tới `to`, theo tốc độ riêng của từng hướng. */
export function getRunSeconds(from: Spot, to: Spot, pace: number, lean = LEAN) {
  const distance = getDistance(from, to);
  if (distance <= lean) return 0;
  const [dx, dz] = [(to.x - from.x) / distance, (to.z - from.z) / distance];
  const speed = Math.hypot(dx * (dx < 0 ? RUN_SPEEDS.forward : RUN_SPEEDS.backward), dz * RUN_SPEEDS.side);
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

/** Lực cần có để bóng đi được `distance` mét. */
const getPower = ({ distance: [min, max] }: Skill, distance: number) => clamp(inverseLerp(min, max, distance), 0, 1);

/**
 * Đường chuyền hai phải ngang tầm tay đập tại `hit`, nên đích trên sàn nằm xa hơn
 * điểm đó. Tính phần quãng đường bóng đã đi khi rơi xuống tới tầm đập.
 */
export function aimSet(skill: Skill, from: Vector3, hit: Spot, spikeHeight: number): { aim: Spot; power: number } {
  const wanted = getDistance(from, hit);
  let distance = wanted;
  for (let i = 0; i < 4; i++) {
    const [low, high] = skill.apex!;
    const apex = lerp(low, high, getPower(skill, distance));
    const rise = Math.sqrt((2 * Math.max(0, apex - from.y)) / GRAVITY);
    const toHit = rise + Math.sqrt((2 * Math.max(0, apex - spikeHeight)) / GRAVITY);
    distance = (wanted * (rise + Math.sqrt((2 * apex) / GRAVITY))) / toHit;
  }
  const ratio = distance / Math.max(wanted, 0.01);
  // Đích lọt sang bên kia lưới thì thành đưa bóng cho đối phương.
  const aim = { x: Math.max(0.55, from.x + (hit.x - from.x) * ratio), z: from.z + (hit.z - from.z) * ratio };
  return { aim, power: getPower(skill, getDistance(from, aim)) };
}

export type Approach = {
  contact: Contact;
  start: Spot;
  takeoff: Spot;
  runAt: number;
  jumpAt: number;
  /** Giây còn dư trước khi phải giậm nhảy. */
  slack: number;
};

/** Lịch chạy đà để tay gặp bóng ở đỉnh cú nhảy, null nếu đường chuyền không đập được hoặc không còn kịp. */
export function planApproach(path: Vector3[], now: number, freeAt: number, placement: Spot, pace: number, airSeconds: number): Approach | null {
  const contact = findDescent(path, getSpikeHeight(airSeconds), now);
  if (!contact) return null;
  const { point: { x, z } } = contact;
  if (x > 4.2 || Math.abs(z) > 5) return null;
  const target = { x: x - SPIKE_REACH.x, z: z - SPIKE_REACH.z };
  const toPeak = getPeakDelay(airSeconds);
  const jumpAt = contact.at - toPeak;

  // Đà nhảy mang theo hướng chạy, nên chỗ giậm nhảy phải nằm trên đường thẳng từ điểm xuất phát tới bóng.
  const from = (start: Spot): Omit<Approach, "slack"> => {
    const distance = Math.max(0.01, getDistance(start, target));
    const back = Math.min(1, (MAX_JUMP_DRIFT * toPeak) / distance);
    const takeoff = { x: target.x + (start.x - target.x) * back, z: target.z + (start.z - target.z) * back };
    return { contact, start, takeoff, jumpAt, runAt: jumpAt - getRunSeconds(start, takeoff, pace, 0) };
  };
  const full = from({ x: target.x + APPROACH, z: target.z + clamp(z * 0.35, -1.2, 1.2) });
  if (freeAt + getRunSeconds(placement, full.start, pace, 0.3) < full.runAt) return { ...full, slack: full.runAt - freeAt };
  // Không kịp lùi lấy đà thì chạy thẳng từ chỗ đang đứng.
  const direct = from({ x: placement.x, z: placement.z });
  return { ...direct, slack: direct.runAt - freeAt };
}
