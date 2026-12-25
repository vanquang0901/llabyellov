import { MathUtils } from "three";
import { COURT } from "@/features/arena/dimensions";
import { isInBounds } from "@/features/ball/ball-simulation";
import type { Shot } from "@/features/player/clip-types";
import type { Grade, HitKind } from "@/features/vfx/events";
import type { Modifiers } from "./attributes";
import { getOverpower } from "./power";
import { landsOnTarget, type Skill } from "./skills";
import { STAMINA_CONFIG } from "./stamina";

const { clamp, inverseLerp } = MathUtils;
export type Point = { x: number; z: number };

/** Ngắm sát vạch vẫn được, nhưng tâm bóng phải còn trong sân. */
const EDGE = 0.3;
const DEEP = COURT.length / 2 - EDGE;
const WIDE = COURT.width / 2 - EDGE;
/** Vùng cấm hai bên lưới: gần quá thì bóng không có đường nào vòng qua lưới cho hợp lý, nhất là cú đập. */
const NET_GAP = { theirs: 1, spike: 2.5, ours: 0.55 };
/** Đập thẳng vẫn cho xê dịch chừng này sang hai bên. */
const STRAIGHT_PLAY = 0.5;
const CROSS_MIN = 1.5;

/**
 * Bán kính lệch khi chạm đúng nhịp, lực vừa phải, chỉ số trung bình; mét. Không cú nào chính xác tuyệt đối:
 * chuyền, đỡ, phát hay đập chuẩn đến mấy thì bóng vẫn rơi lệch chỗ ngắm tới nửa mét. Cú chắn có độ lệch
 * riêng, tính theo lực của cú đập tới (xem `BLOCK_REBOUND`).
 */
const SCATTER: Record<HitKind, number> = { serve: 0.5, spike: 0.5, tip: 0.4, set: 0.5, receive: 0.5, dive: 0.7, block: 0, catch: 0 };
const GRADE_SCATTER: Record<Grade, number> = { perfect: 1, good: 1.5, early: 2.2, late: 2.2 };
const LANE_SCATTER = { cross: 1, straight: 0.85, line: 1.25 };

const isAttack = ({ kind }: Skill) => kind === "serve" || kind === "spike" || kind === "tip" || kind === "block";

function getLaneZ({ lane }: Skill, from: Point, z: number) {
  switch (lane) {
    case "straight": return clamp(z, from.z - STRAIGHT_PLAY, from.z + STRAIGHT_PLAY);
    case "line": return (from.z < 0 ? -1 : 1) * (WIDE - 0.1);
    case "cross": {
      // Đứng giữa lưới thì chéo bên nào cũng được, nên theo con trỏ.
      const side = Math.abs(from.z) < 0.5 ? Math.sign(z) || 1 : -Math.sign(from.z);
      return side * clamp(z * side, CROSS_MIN, WIDE);
    }
    default: return z;
  }
}

/**
 * Đưa con trỏ về vùng được phép: phát, đập, chắn chỉ đi sang sân đối phương; đỡ và chuyền
 * được chọn cả hai bên lưới, trừ lần chạm thứ ba thì bắt buộc phải sang.
 */
export function getLegalTarget(skill: Skill, from: Point, aim: Point, mustCross = false): { target: Point; isClamped: boolean } {
  const isTheirs = isAttack(skill) || mustCross || aim.x < (NET_GAP.ours - NET_GAP.theirs) / 2;
  const x = isTheirs ? clamp(aim.x, -DEEP, -(skill.kind === "spike" ? NET_GAP.spike : NET_GAP.theirs)) : clamp(aim.x, NET_GAP.ours, DEEP);
  const z = clamp(aim.z, -WIDE, WIDE);
  const isClamped = Math.hypot(aim.x - x, aim.z - z) > EDGE;
  return { target: { x, z: clamp(getLaneZ(skill, from, z), -WIDE, WIDE) }, isClamped };
}

/** Lực vừa đủ để bóng tới `target`; null khi lực không quyết định tầm bóng. */
export function getNeededPower(skill: Skill, from: Point, target: Point): number | null {
  if (landsOnTarget(skill) || skill.kind === "block") return null;
  return clamp(inverseLerp(...skill.distance, Math.hypot(target.x - from.x, target.z - from.z)), 0, 1);
}

/** Thiếu tầm ít hơn mức này thì coi như dồn hết lực vẫn tới nơi. */
const RANGE_SLACK = 0.25;

/** Chỗ ngắm xa quá tầm của đòn: dồn hết lực thì bóng vẫn rơi trước khi tới `target`. */
export function isOutOfRange(skill: Skill, from: Point, target: Point) {
  return getNeededPower(skill, from, target) !== null && Math.hypot(target.x - from.x, target.z - from.z) > skill.distance[1] + RANGE_SLACK;
}

type Conditions = { power: number; grade: Grade; modifiers: Modifiers; fatigue: number };

/** Phần lệch ngẫu nhiên của cú đánh: bóng được rải trong bán kính này quanh chỗ tính ra. Lệch nhịp còn làm chỗ tính ra dời đi (`aimShot`). */
export function getScatterRadius({ kind, lane }: Skill, { power, grade, modifiers, fatigue }: Conditions) {
  return SCATTER[kind] * (lane ? LANE_SCATTER[lane] : 1) * GRADE_SCATTER[grade] * modifiers.scatter
    * (1 + getOverpower(power) * modifiers.overpower) * (1 + fatigue * STAMINA_CONFIG.tired.scatter);
}

/** Rải đều trong hình tròn. Bóng đã sang lưới thì dù lệch cũng không lùi về sát chân lưới. */
export function scatterShot(shot: Shot, radius: number, random: () => number): Shot {
  const [angle, distance] = [random() * 2 * Math.PI, radius * Math.sqrt(random())];
  const x = shot.to[0] + Math.cos(angle) * distance;
  const to: Shot["to"] = [shot.to[0] < -NET_GAP.theirs ? Math.min(x, -NET_GAP.theirs) : x, shot.to[1] + Math.sin(angle) * distance];
  // Chỗ rơi sâu nhất của cú đập mạnh lệch theo đúng chừng đó, để hướng bóng không đổi.
  const deepTo: Shot["deepTo"] = shot.deepTo && [shot.deepTo[0] + to[0] - shot.to[0], shot.deepTo[1] + to[1] - shot.to[1]];
  return { ...shot, to, deepTo };
}

const SAMPLES = Array.from({ length: 40 }, (_, i) => {
  // Xoắn ốc góc vàng: các điểm phủ đều hình tròn mà không cần số ngẫu nhiên.
  const [angle, distance] = [i * Math.PI * (3 - Math.sqrt(5)), Math.sqrt((i + 0.5) / 40)];
  return { x: Math.cos(angle) * distance, z: Math.sin(angle) * distance };
});

/** Phần của vòng lệch nằm trong sân, ở đúng nửa sân cần tới. */
export function getChance(landing: Point, radius: number, isTheirs: boolean) {
  const isGood = ({ x, z }: Point) => isInBounds({ x, z }) && (!isTheirs || x < 0);
  return SAMPLES.filter(({ x, z }) => isGood({ x: landing.x + x * radius, z: landing.z + z * radius })).length / SAMPLES.length;
}
