import { getClip } from "@/features/player/clips";
import type { HitKind } from "@/features/vfx/events";
import type { Modifiers } from "./attributes";
import type { Button } from "./input/bindings";

export const SKILL_KEYS = ["Space", "Q", "E", "R", "T", "F", "G"] as const;
export type SkillKey = (typeof SKILL_KEYS)[number];
/**
 * Đang đứng trên sàn, đang hạ thấp người, đang nhảy, đang cầm bóng chuẩn bị phát, hay đã tự tung bóng lên
 * và đang chạy đà, nhảy để đập nó sang (`tossed`, tính cả lúc còn trên sàn lẫn lúc đã nhảy).
 */
export type Situation = "ground" | "low" | "air" | "holding" | "tossed";

type Range = readonly [weakest: number, strongest: number];
/** Chéo sân, thẳng trước mặt, hay dọc sát biên. */
export type Lane = "cross" | "straight" | "line";

export type Skill = {
  label: string;
  situation: Situation;
  /** null là chỉ bấm chuột, không kèm phím. */
  key: SkillKey | null;
  button: Button;
  kind: HitKind;
  /**
   * Clip đầu là động tác chuẩn dùng để chấm giờ. Các clip sau là phương án khi
   * bóng tới thấp hơn hoặc lệch hướng, máy chọn cái vừa tầm nhất.
   */
  clips: readonly [string, ...string[]];
  /** Đánh nhẹ tay thì dùng clip này: cùng chỗ chạm bóng nhưng vung nhẹ hơn. */
  softClip?: string;
  /** Động tác cần diễn trọn từ đầu (lao, trượt) nên phải thả chuột sớm hơn. */
  isFullBody?: boolean;
  /**
   * Chỉ tung bóng lên rồi để người chơi tự chạy đà, nhảy và đập: lực càng lớn thì bóng càng bổng (`apex`)
   * và rơi càng xa về phía đang ngắm (`distance`).
   */
  isToss?: boolean;
  /** Bóng được phép lệch khỏi tầm tay chuẩn bao nhiêu mét. */
  reach: number;
  /** Người được xoay về phía ngắm tối đa bao nhiêu độ so với hướng nhìn lưới. */
  turn: number;
  /** Quay lưng về hướng chuyền. */
  isBackward?: boolean;
  /** Đập theo một làn cố định, con trỏ chỉ còn chọn xa hay gần. */
  lane?: Lane;
  /**
   * Bóng đi được từ bao nhiêu tới bao nhiêu mét. Cú tấn công và cú phát nhảy mạnh rơi đúng chỗ
   * ngắm, lực chỉ làm bóng nhanh hơn; những cú còn lại thì lực quyết định bóng đi xa tới đâu.
   */
  distance: Range;
  speed?: Range;
  apex?: Range;
  topspin?: Range;
  float?: number;
};

type Traits = Omit<Skill, "situation" | "key" | "button" | "label" | "clips">;

const on = (situation: Situation, button: Button) =>
  (key: SkillKey | null, label: string, clips: Skill["clips"], traits: Traits): Skill => ({ situation, button, key, label, clips, ...traits });

const ground = on("ground", "primary");
const groundAlt = on("ground", "secondary");
const low = on("low", "primary");
const air = on("air", "primary");
const airAlt = on("air", "secondary");
const holding = on("holding", "primary");
const holdingAlt = on("holding", "secondary");
const tossed = on("tossed", "primary");

const PASS: Traits = { kind: "receive", reach: 0.8, turn: 40, distance: [1.5, 9], apex: [3.2, 6] };
const DIVE: Traits = { kind: "dive", isFullBody: true, reach: 1.1, turn: 0, distance: [1.5, 7], apex: [3, 4.6] };
const SET: Traits = { kind: "set", reach: 0.6, turn: 110, distance: [1, 8.5], apex: [3.2, 6.2] };
const SPIKE: Traits = { kind: "spike", reach: 0.8, turn: 25, distance: [3.6, 12], speed: [13, 29], topspin: [14, 46] };
/**
 * Bóng bật khỏi tay chắn theo lực của cú đập tới: đè được bóng thì nó cắm xuống gần lưới nhất và nhanh nhất,
 * bóng tới càng mạnh hoặc càng lệch tay thì nó bật ra xa hơn và chậm hơn, đội vừa đập còn kịp cứu.
 */
const BLOCK: Traits = { kind: "block", reach: 0.55, turn: 12, distance: [2.2, 5.2], speed: [6.6, 9.5] };
const SERVE: Traits = { kind: "serve", reach: 0, turn: 20, distance: [9.5, 20.4] };
const JUMP_SERVE: Traits = { ...SERVE, distance: [8.6, 18] };
/** Phát mạnh thì bóng bay thẳng tới chỗ ngắm, nên tầm bóng phải phủ hết sân đối phương. */
const POWER_SERVE: Traits = { ...SERVE, distance: [8.6, 20.5] };

export const SITUATION_LABELS: Record<Situation, string> = { ground: "Trên sàn", low: "Hạ thấp", air: "Đang nhảy", holding: "Cầm bóng", tossed: "Bóng đã tung" };

/**
 * Bảng kỹ năng: giữ phím rồi bấm chuột. Tổ hợp không có trong bảng thì dùng
 * dòng `key: null` của cùng tình huống và cùng nút chuột.
 */
export const SKILLS: readonly Skill[] = [
  ground(null, "Đệm bóng", ["D02", "D03"], PASS),
  ground("Q", "Chuyền cao tay", ["S01", "S02"], SET),
  ground("E", "Chuyền nhanh", ["S06"], { ...SET, distance: [0.6, 4], apex: [2.6, 3.3] }),
  ground("R", "Chuyền ngược", ["S04"], { ...SET, isBackward: true, distance: [1, 7], apex: [3, 5.5] }),
  ground("T", "Cứu bóng một tay", ["D10"], { ...PASS, isFullBody: true, reach: 0.9, turn: 0, distance: [1.5, 7], apex: [3, 4.8] }),
  ground("F", "Lao cứu bóng", ["D07", "D05", "D06"], DIVE),
  ground("G", "Cứu sát sàn", ["D09"], { ...DIVE, distance: [0.8, 4], apex: [1.6, 2.6] }),

  groundAlt("Q", "Chuyền bóng cao", ["S07"], { ...SET, apex: [4.6, 7.4] }),
  groundAlt("E", "Chuyền cứu bóng", ["S09"], { ...SET, isFullBody: true, reach: 0.9, turn: 40, distance: [1, 7], apex: [3.4, 5] }),
  groundAlt("R", "Đỡ bóng cao", ["D04"], { ...PASS, reach: 0.6 }),
  groundAlt("T", "Đỡ khẩn cấp", ["D12"], { ...PASS, isFullBody: true, turn: 0, reach: 0.7 }),
  groundAlt("F", "Trượt cứu bóng", ["D08"], DIVE),
  groundAlt("G", "Đỡ tư thế quỳ", ["D11"], { ...PASS, isFullBody: true }),

  low(null, "Đỡ bóng thấp", ["D03"], { ...PASS, reach: 1, distance: [1.5, 8], apex: [3, 5.4] }),

  air(null, "Đập bóng", ["O07"], { ...SPIKE, softClip: "O10" }),
  air("Q", "Nhảy chuyền", ["S03"], { ...SET, turn: 60, distance: [1, 7], apex: [3.6, 5.8] }),
  air("E", "Bỏ nhỏ", ["O11"], { ...SPIKE, kind: "tip", distance: [1.6, 5], speed: undefined, apex: [3.3, 3.8], topspin: [2, 4] }),
  air("R", "Đánh xoáy qua tay chắn", ["O12"], { ...SPIKE, kind: "tip", distance: [4.5, 10], speed: undefined, apex: [3.8, 4.6], topspin: [18, 28] }),
  air("T", "Bỏ bóng qua lưới", ["S10"], { ...SPIKE, kind: "tip", distance: [2, 6], speed: undefined, apex: [3, 3.4], topspin: undefined }),
  air("F", "Đập nhẹ", ["O10"], { ...SPIKE, distance: [4.5, 10], speed: [9, 14], topspin: [10, 20] }),
  air("G", "Chuyền một tay", ["S08"], { ...SET, turn: 60, distance: [0.6, 3.5], apex: [3.3, 3.7] }),

  airAlt(null, "Nhảy chắn", ["B03"], BLOCK),
  airAlt("Q", "Đập chéo sân", ["O08"], { ...SPIKE, lane: "cross" }),
  airAlt("E", "Chắn giảm lực", ["B09"], { ...BLOCK, speed: undefined, distance: [3, 5], apex: [4.2, 5] }),
  airAlt("R", "Đập dọc biên", ["O09"], { ...SPIKE, lane: "line", speed: [14, 30] }),
  airAlt("F", "Đập thẳng", ["O09"], { ...SPIKE, lane: "straight" }),

  holding(null, "Phát bóng cao tay", ["SV04"], { ...SERVE, apex: [3.7, 4.1], topspin: [10, 18] }),
  holding("Space", "Phát bóng nhảy", ["SV06"], { ...POWER_SERVE, speed: [15, 23], topspin: [24, 40] }),
  holding("Q", "Phát bóng không xoáy", ["SV05"], { ...SERVE, apex: [3.25, 3.5], float: 1 }),
  holding("E", "Phát bóng thấp tay", ["SV03"], { ...SERVE, apex: [5, 6] }),
  holding("R", "Phát nhảy không xoáy", ["SV07"], { ...JUMP_SERVE, apex: [3.35, 3.6], float: 1 }),
  holding("T", "Phát nhảy uy lực", ["SV08"], { ...POWER_SERVE, speed: [19, 29], topspin: [36, 60] }),
  holding("F", "Tung bóng", ["SV02"], { ...SERVE, turn: 35, distance: [0.5, 2.8], apex: [3.4, 6.6], isToss: true }),

  holdingAlt("G", "Thả bóng", ["E14"], { kind: "catch", reach: 0, turn: 0, distance: [0, 0] }),

  // Tự tung, tự chạy đà và tự canh nhịp nên khó hơn mọi cú phát bấm hai lần; bù lại đây là cú phát nặng và xoáy nhất.
  tossed(null, "Đập phát bóng", ["O07"], { ...POWER_SERVE, reach: 0.7, turn: 25, speed: [18, 31], topspin: [34, 64] }),
];

/** Hạ thấp người vẫn dùng được mọi đòn trên sàn, chỉ khác đòn mặc định. */
export function findSkill(situation: Situation, button: Button, key: SkillKey | null): Skill | null {
  const options = SKILLS.filter((skill) => skill.situation === situation && skill.button === button);
  if (situation === "low" && !options.some((skill) => skill.key === key)) return findSkill("ground", button, key);
  return options.find((skill) => skill.key === key) ?? options.find((skill) => skill.key === null) ?? null;
}

/** Bóng bay thẳng tới chỗ ngắm, lực chỉ quyết định nhanh hay chậm. */
export const landsOnTarget = ({ kind, speed }: Skill) => kind === "spike" || kind === "tip" || (kind === "serve" && speed !== undefined);

const stretch = (range: Range | undefined, factor: number): Range | undefined => range && [range[0], range[1] * factor];

/**
 * Kỹ năng của riêng một người: chỉ số nới rộng tầm bóng, tốc độ, độ xoáy và tầm với.
 * `assist` nhân thêm vào tầm với của mọi đòn, dành cho người ngồi trước máy; 1 là không nới.
 */
export function tuneSkill(skill: Skill, { hitDistance, hitSpeed, spin, reach }: Modifiers, assist = 1): Skill {
  const { kind, distance, speed, topspin } = skill;
  const isDefence = kind === "receive" || kind === "dive" || kind === "block";
  return {
    ...skill,
    reach: skill.reach * (isDefence ? reach : 1) * assist,
    distance: kind === "serve" && !speed && !skill.isToss ? [distance[0], distance[1] * hitDistance] : distance,
    speed: stretch(speed, hitSpeed),
    topspin: stretch(topspin, spin),
  };
}

/** Từ lúc vung tay tới lúc chạm bóng, bằng nhau ở mọi động tác có lấy đà để dễ quen tay. */
const SWING_SECONDS = 0.1;
/** Tư thế giương sẵn là đoạn clip trước lúc chạm chừng này. */
const WIND_UP = 0.17;
/** Lao, trượt phải diễn cả clip; diễn nhanh hơn mẫu để còn kịp cứu cú đập. */
const FULL_BODY_PACE = 0.6;

/** Các mốc trong clip: tư thế giương sẵn, lúc chạm bóng và khoảng giữa hai mốc. */
export function getSwing({ isFullBody }: Pick<Skill, "isFullBody">, clipId: string) {
  const def = getClip(clipId);
  const contact = def.ball?.contact ?? { at: WIND_UP, by: "palms" as const };
  const seconds = isFullBody ? contact.at * FULL_BODY_PACE : SWING_SECONDS;
  return { def, contact, seconds, from: isFullBody ? 0 : contact.at - WIND_UP };
}
export type Swing = ReturnType<typeof getSwing>;
