import type { Vector3 } from "three";
import { FIXED_STEP } from "@/features/ball/ball-simulation";
import type { Duty } from "./court";
import type { Button } from "./input/bindings";
import { FACING_NET } from "./placement";
import { findSkill, getSwing, SKILL_KEYS, type Situation, type Skill, type SkillKey } from "./skills";
import { getReachPoint } from "./strike";

type Spot = { x: number; z: number };

/** Vạch tấn công cách lưới 3 m: hàng sau giậm nhảy trước vạch này thì không được đập. */
const ATTACK_LINE = 3;
/** Đứng xa lưới hơn mức này thì tay chắn không che được gì. */
const BLOCK_DEPTH = 2;
/** Ước lượng tốc độ chạy và thời gian bắt đầu chạy khi xét còn kịp tới bóng không. */
const RUN = { speed: 4.6, start: 0.1 };

/**
 * Vì sao người này không được dùng đòn đó lúc này, null là được. `netDistance` là khoảng cách
 * tới lưới, lúc đang nhảy thì tính từ chỗ giậm nhảy.
 */
export function getBlockReason({ kind, situation }: Skill, { role, isFrontRow, hasJustTouched, isReceivingServe }: Duty, netDistance: number): string | null {
  if (kind === "block") {
    if (role === "libero") return "Libero không được chắn";
    if (!isFrontRow) return "Hàng sau không được chắn";
    if (isReceivingServe) return "Không được chắn cú phát";
    return netDistance > BLOCK_DEPTH ? "Đứng quá xa lưới" : null;
  }
  if (situation === "air" && (kind === "spike" || kind === "tip")) {
    if (role === "libero") return "Libero không được đập";
    if (!isFrontRow && netDistance < ATTACK_LINE) return "Phải nhảy sau vạch 3 m";
  }
  return hasJustTouched && kind !== "serve" && kind !== "catch" ? "Nhường đồng đội chạm" : null;
}

const PASS = findSkill("ground", "primary", null)!;
const SET = findSkill("ground", "primary", "Q")!;
const HIGH_DIG = findSkill("ground", "secondary", "R")!;
const SPIKE = findSkill("air", "primary", null)!;
const JUMP_SET = findSkill("air", "primary", "Q")!;
const BLOCK = findSkill("air", "secondary", null)!;
export const DIVE = findSkill("ground", "primary", "F")!;
/** Đòn tự chọn mà với không tới bóng thì thử lần lượt những đòn này. */
export const RESCUES = [PASS, HIGH_DIG, DIVE] as const;

/** Còn kịp chạy tới chỗ đỡ bóng bằng đòn này không. `assist` nhân vào tầm với của đòn. */
function canArrive(skill: Skill, path: Vector3[], placement: Spot, assist: number) {
  return skill.clips.some((id) => {
    const reach = getReachPoint(getSwing(skill, id), FACING_NET, false);
    const index = path.findIndex(({ x, y }, i) => i > 0 && x > 0 && y <= reach.y && path[i - 1].y > reach.y);
    if (index < 0) return false;
    const ahead = Math.hypot(path[index].x - reach.x - placement.x, path[index].z - reach.z - placement.z);
    // Cú lao quay được về phía bóng, nên bóng ở hướng nào cũng chỉ tính quãng còn thiếu để vừa tầm lao.
    const around = skill.kind === "dive" ? Math.abs(Math.hypot(path[index].x - placement.x, path[index].z - placement.z) - Math.hypot(reach.x, reach.z)) : Infinity;
    const gap = Math.min(ahead, around) - skill.reach * assist;
    return gap <= Math.max(0, (index + 1) * FIXED_STEP - RUN.start) * RUN.speed;
  });
}

/**
 * Đòn chính khi người chơi không giữ phím nào, chọn theo bóng: đang nhảy mà bóng còn bên kia
 * lưới thì chắn, bóng đồng đội đưa bổng thì chuyền, bóng rơi ở sân mình mà chỉ còn kịp lao thì
 * lao người. Luật không cho chắn hay đập (libero, hàng sau nhảy trước vạch 3 m) thì nhảy chuyền.
 * `takeoffX` là chỗ giậm nhảy, vì luật hàng sau tính từ đó chứ không phải chỗ đang bay tới.
 * `assist` là hệ số nới tầm với của người ngồi trước máy, để đòn được chọn khớp với tầm tay thật.
 */
export function pickByContext(situation: Situation, duty: Duty, ball: Spot, path: Vector3[], placement: Spot, takeoffX = placement.x, assist = 1): Skill | null {
  if (situation === "air") {
    const isAtNet = ball.x < 0 && placement.x < BLOCK_DEPTH && !duty.isReceivingServe;
    const options = isAtNet ? [BLOCK, SPIKE, JUMP_SET] : [SPIKE, JUMP_SET];
    return options.find((skill) => getBlockReason(skill, duty, takeoffX) === null) ?? options[0];
  }
  if (situation !== "ground") return null;
  const standing = duty.touches > 0 ? [SET, PASS] : [PASS, HIGH_DIG];
  // Bóng không rơi xuống sân mình, hoặc lao cũng không tới, thì giữ đòn đứng: lao hụt là nằm sàn hơn hai giây.
  return standing.find((skill) => canArrive(skill, path, placement, assist)) ?? (canArrive(DIVE, path, placement, assist) ? DIVE : standing[0]);
}

/** Mọi tổ hợp phím và nút chuột đang có đòn riêng trong tình huống này. */
export function listSkills(situation: Situation): { button: Button; key: SkillKey | null; skill: Skill }[] {
  const keys = [null, ...SKILL_KEYS.filter((key) => key !== "Space" || situation === "holding")];
  return (["primary", "secondary"] as const).flatMap((button) =>
    keys.flatMap((key) => {
      const skill = findSkill(situation, button, key);
      return skill?.key === key ? [{ button, key, skill }] : [];
    }));
}
