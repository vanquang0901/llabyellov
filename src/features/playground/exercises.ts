import type { ActionId, Button } from "@/features/gameplay/input/bindings";
import { SKILL_ACTIONS } from "@/features/gameplay/input/bindings";
import { SKILLS, type Skill } from "@/features/gameplay/skills";
import type { MissReason } from "@/features/gameplay/strike";
import type { Grade } from "@/features/vfx/events";
import type { FeedId } from "./feeds";

export const EXERCISE_GROUPS = {
  serve: "Phát bóng",
  receive: "Đỡ và cứu bóng",
  set: "Chuyền bóng",
  attack: "Tấn công",
  block: "Chắn bóng",
} as const;
export type ExerciseGroup = keyof typeof EXERCISE_GROUPS;
export const EXERCISE_GROUP_IDS = Object.keys(EXERCISE_GROUPS) as ExerciseGroup[];

/** Một bài tập: lặp đi lặp lại đúng một đòn trong bảng kỹ năng, bóng được giao tới vừa tầm tay của đòn đó. */
export type Exercise = {
  id: string;
  skill: Skill;
  group: ExerciseGroup;
  /** Cách đưa bóng vào cuộc cho đòn này. */
  feed: FeedId;
  /** `over`: bóng phải rơi trong sân đối phương. `keep`: chạm đúng đòn và bóng không ra ngoài sân (đỡ, chuyền, chắn giảm lực). */
  goal: "over" | "keep";
  /** Chỗ đứng lúc gọi bóng; biết đường bóng rồi thì người được đặt lại đúng tầm tay của đòn. */
  home: { x: number; z: number };
};

const BACK_COURT = { x: 6, z: 0 };
const MID_COURT = { x: 3.4, z: 0 };
/** Đứng lệch về +Z để đồng đội chuyền sang cánh đó. */
const AT_NET = { x: 3.2, z: 1.5 };
/** Sát lưới thì đối thủ mới đập dài, bóng qua lưới ngang tầm tay chắn. */
const BLOCKING = { x: 0.8, z: 0 };

function getSetUp({ kind, situation, isFullBody, speed }: Skill): Pick<Exercise, "group" | "feed" | "goal" | "home"> | null {
  if (kind === "serve") return { group: "serve", feed: "ball", goal: "over", home: BACK_COURT };
  // Chắn giảm lực không dội bóng về mà hất bóng bổng lên cho đội nhà đánh tiếp.
  if (kind === "block") return { group: "block", feed: "spike", goal: speed ? "over" : "keep", home: BLOCKING };
  if (kind === "spike" || kind === "tip") return { group: "attack", feed: "set", goal: "over", home: AT_NET };
  if (kind === "set") return situation === "air" ? { group: "set", feed: "set", goal: "keep", home: AT_NET } : { group: "set", feed: "free", goal: "keep", home: MID_COURT };
  if (kind !== "receive" && kind !== "dive") return null;
  // Lao, trượt phải diễn cả người nên cần quả bóng bổng, rơi chậm; đòn đứng thì đỡ cú phát.
  return { group: "receive", feed: kind === "dive" || isFullBody ? "free" : "serve", goal: "keep", home: BACK_COURT };
}

const getId = ({ situation, button, key }: Skill) => `${situation}-${button}-${key ?? "none"}`;

/** Mọi đòn có trong game, trừ quả tung bóng (là bước đầu của bài "Đập phát bóng") và động tác thả bóng. */
export const EXERCISES: readonly Exercise[] = SKILLS.flatMap((skill) => {
  const setUp = skill.isToss ? null : getSetUp(skill);
  return setUp ? [{ id: getId(skill), skill, ...setUp }] : [];
});

export const findExercise = (id: string) => EXERCISES.find((exercise) => exercise.id === id) ?? null;

/** Kết quả một lần tập. */
export type RepResult =
  | { verdict: "success"; grade: Grade }
  /** Chạm đúng đòn nhưng bóng ra ngoài (`out`) hoặc không sang được sân đối phương (`short`). */
  | { verdict: "fault"; grade: Grade; why: "out" | "short" }
  | { verdict: "wrong"; used: string }
  /** Không chạm được bóng; `why` là lý do của lần vung tay hụt, null là chưa vung tay. */
  | { verdict: "missed"; why: MissReason | null; note?: string };

const GRADE_LABELS: Record<Grade, string> = { perfect: "hoàn hảo", good: "tốt", early: "hơi sớm", late: "hơi muộn" };
const MISS_LABELS: Record<MissReason, string> = {
  early: "vung tay sớm quá",
  late: "vung tay muộn quá",
  far: "đứng xa bóng quá",
  unhit: "tung bóng rồi mà chưa bấm lần hai",
  blocked: "đòn này chưa dùng được",
};

export function describeResult(result: RepResult, { goal }: Pick<Exercise, "goal">): string {
  if (result.verdict === "success") return `Đạt, nhịp ${GRADE_LABELS[result.grade]}`;
  if (result.verdict === "wrong") return `Sai đòn: bạn vừa dùng ${result.used}`;
  if (result.verdict === "fault") {
    if (result.why === "out") return "Chạm được bóng nhưng bóng ra ngoài sân";
    return goal === "over" ? "Chạm được bóng nhưng bóng không sang được sân đối phương" : "Chạm được bóng nhưng bóng hỏng";
  }
  if (result.why === "blocked" && result.note) return `Chưa được: ${result.note}`;
  return result.why ? `Hụt: ${MISS_LABELS[result.why]}` : "Chưa chạm được bóng";
}

/** Tên phím và nút chuột mà người chơi đang gán, để lời hướng dẫn ghi đúng thứ họ phải bấm. */
export type KeyLabels = { getKey: (action: ActionId) => string; getMouse: (button: Button) => string };

const TOSS = SKILLS.find(({ isToss }) => isToss)!;

/** Tổ hợp phím chọn ra đòn này (kể cả phím nhảy hay hạ thấp người phải bấm trước), cách làm từng bước và điều kiện được tính là đạt. */
export function describeExercise({ skill, goal }: Exercise, { getKey, getMouse }: KeyLabels) {
  const { situation, kind, isFullBody } = skill;
  const mouse = getMouse(skill.button);
  const getCombo = ({ key, button }: Skill) => (key ? [getKey(SKILL_ACTIONS[key]), getMouse(button)] : [getMouse(button)]);
  const combo = getCombo(skill);
  const hold = combo.join(" + ");
  const jump = getKey("jump");

  let steps: string[];
  if (situation === "tossed") {
    steps = [
      `Giữ ${getCombo(TOSS).join(" + ")} để lấy lực rồi thả: bóng được tung lên trước mặt, lực càng lớn càng bổng và xa.`,
      `Chạy đà theo bóng rồi bấm ${jump} để nhảy.`,
      `Đang ở trên không, giữ ${mouse} rồi thả khi bóng tới tay.`,
    ];
  } else if (situation === "holding") {
    steps = [`Giữ ${hold} để lấy lực, thả ra để tung bóng.`, `Bấm ${mouse} lần nữa khi bóng rơi tới tay.`];
  } else if (kind === "block") {
    steps = [`Bấm ${jump} để nhảy ngay khi đối thủ vung tay đập.`, `Đang ở trên không, bấm ${hold} để giơ tay chắn.`];
  } else if (situation === "air") {
    steps = [`Bấm ${jump} để nhảy khi bóng bắt đầu rơi xuống.`, `Đang ở trên không, giữ ${hold} để lấy lực, thả khi bóng tới tay.`];
  } else if (situation === "low") {
    steps = [`Giữ ${getKey("crouch")} để hạ thấp người.`, `Giữ ${hold} để lấy lực, thả khi bóng vừa tới tay.`];
  } else if (isFullBody) {
    steps = [`Giữ ${hold} để lấy lực.`, "Thả sớm hơn các đòn đứng: cả người phải lao tới kịp lúc bóng rơi."];
  } else {
    steps = [`Giữ ${hold} để lấy lực.`, "Thả khi bóng vừa tới tay."];
  }
  return {
    // Bài tự tung bóng mở đầu bằng tổ hợp của quả tung; phần chạy đà, nhảy và đập nằm trong các bước.
    combo: situation === "tossed" ? getCombo(TOSS) : situation === "air" ? [jump, ...combo] : situation === "low" ? [getKey("crouch"), ...combo] : combo,
    steps,
    goal: goal === "over" ? "Đạt khi bóng rơi trong sân đối phương." : "Đạt khi chạm bóng bằng đúng đòn này và bóng không bay ra ngoài sân.",
  };
}
