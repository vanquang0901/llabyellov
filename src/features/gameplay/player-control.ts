import { MathUtils, Vector3 } from "three";
import { COURT } from "@/features/arena/dimensions";
import { FIXED_STEP } from "@/features/ball/ball-simulation";
import type { ClipDef, ContactBy, Shot } from "@/features/player/clip-types";
import { getClip } from "@/features/player/clips";
import { getContactPoint } from "@/features/player/solve-pose";
import type { Grade } from "@/features/vfx/events";
import { DIVE, getBlockReason, listSkills, pickByContext, RESCUES } from "./action-rules";
import { BOUNDS, getRecovery, glide, keepInsideBarrier, stepInBounds, type ActorMotion, type Gait } from "./actor-motion";
import { AVERAGE_ATTRIBUTES, getModifiers, type Attributes, type Modifiers } from "./attributes";
import { getRootMotion, getSolver, getTouchPoint } from "./clip-library";
import type { Court } from "./court";
import { isOutsideAntenna } from "./flight-path";
import type { Button } from "./input/bindings";
import type { Controllable, Stick } from "./input/controllable";
import { compose, FACING_NET, toCourt, type Placement } from "./placement";
import type { PlayState, TargetState } from "./play-state";
import { chargeUp, getPowerStage } from "./power";
import { findSkill, getSwing, tuneSkill, type Situation, type Skill, type SkillKey } from "./skills";
import { Stamina, STAMINA_CONFIG } from "./stamina";
import { getEase } from "./swing-ease";
import { aimShot, findStrike, getChasePoint, getFacing, getGrade, type MissReason, type Strike } from "./strike";
import { getChance, getLegalTarget, getNeededPower, getScatterRadius, isOutOfRange, scatterShot } from "./targeting";

const { clamp, damp, inverseLerp, lerp, smoothstep } = MathUtils;
const GRAVITY = 9.81;

/** Khuỵu gối trước khi rời đất, rồi người có sức bật trung bình bay đúng bằng cú nhảy đập mẫu (cao 0,75 m). */
export const CROUCH_SECONDS = 0.16;
export const AIR_SECONDS = 0.78;
export const MAX_JUMP_DRIFT = 2.6;
/** Sau khi chạm bóng hoặc tiếp đất bao lâu thì được đi lại hay ra đòn tiếp. */
const RECOVER_SECONDS = 0.28;
const MISS_DISTANCE = 0.4;
/** Vung tay khi bóng vừa chạm sàn vẫn được báo là muộn; để lâu hơn thì chỉ là tập không bóng. */
const JUST_LANDED_SECONDS = 0.6;
/** Bóng ngoài tầm với quá mức này thì người đang nhảy không vung tay nữa. */
const HOPELESS_REACH = 0.6;
/** Cứ ngần này bước lại xem đòn chính nên là gì. */
const CONTEXT_STEPS = 12;
/** Lao người bằng phím thì không có lúc giữ chuột lấy lực. */
const DIVE_POWER = 0.5;
/** Quay người theo bóng, nhưng không quay lưng hẳn về phía lưới. */
const MAX_TURN = MathUtils.degToRad(75);
/** Lùi về phía cuối sân nhanh hơn mức này thì quay hẳn người lại mà chạy, không đi giật lùi; m/s. */
const TURN_BACK_SPEED = 1.2;
/** Chỗ bóng rơi xuống tầm tay nằm sau lưng xa hơn mức này thì cú lao quay về phía bóng trước, rồi mới thử lao về phía lưới; mét. */
const CHASE_BEHIND = 0.3;
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Tay chắn cần khoảng này để vươn tới nơi. */
const BLOCK_RAISE_SECONDS = 0.08;
/** Bóng bay về phía mình chậm hơn mức này (m/s) thì không tính là cú tấn công để chắn. */
const MIN_BLOCK_SPEED = 2;
/** Tấm chắn: từ tâm bàn tay lên tới đầu ngón và xuống hết cẳng tay. */
const HAND_HEIGHT = 0.34;
const FOREARM_HEIGHT = 0.62;
/** Đang giơ tay chắn thì vẫn lái người sang ngang được một chút. */
const BLOCK_DRIFT = { speed: 1.7, response: 7 };
/** Có đồng đội chắn sát bên thì khe hở giữa hai người khép lại. */
const PARTNER_REACH = 0.12;
const BLOCK_CLIPS = ["B03", "B04", "B05"] as const;
/**
 * Tay chắn không phải một cú đánh mới: bóng bật lại tuỳ cú đập tới mạnh hay nhẹ. Bóng tới chậm hơn `soft` (m/s)
 * thì tay đè được hẳn, nhanh hơn `hard` thì chỉ còn giữ được `1 - give` phần. `scatter` là bán kính bóng
 * bật lệch khỏi hướng tay đẩy, mét: cú đập mạnh nhất lệch gấp rưỡi mức đó.
 */
const BLOCK_REBOUND = { soft: 10, hard: 26, give: 0.6, scatter: 0.5 };
/**
 * Trợ giúp cho người ngồi trước máy: bóng lệch khỏi tay xa hơn chừng này lần theo chiều ngang (`reach`)
 * và theo chiều cao (`height`) vẫn chạm được; thả chuột sớm hay muộn hơn chừng này lần (`timing`) tay vẫn
 * kịp gặp bóng, kể cả lần bấm thứ hai khi phát. `grade` nới mốc chấm nhịp: lệch nhịp nhiều hơn chừng này
 * lần vẫn được chấm hoàn hảo hoặc tốt, và bóng cũng lệch hướng ít đi tương ứng. Máy không được nới, nên
 * đồng đội và đối thủ vẫn phải đứng đúng chỗ và bấm đúng nhịp.
 */
export const HUMAN_ASSIST = { reach: 1.6, height: 1.5, timing: 1.75, grade: 1.6, runUp: 0.5 };
const NO_ASSIST: typeof HUMAN_ASSIST = { reach: 1, height: 1, timing: 1, grade: 1, runUp: 0 };
const BLOCK_LABELS = ["", " đôi", " ba"] as const;

/** Phát bóng: thả chuột để tung bóng, rồi bấm lần nữa đúng lúc bóng tới tay. */
const TOSS_LEAD_SECONDS = 0.3;
/**
 * Tay còn cầm bóng thì diễn đúng mẫu; bóng rời tay rồi dáng vung theo lực mới vào dần, hết chừng này
 * phần quãng từ lúc tung tới lúc chạm (nhưng không lâu quá `longest` giây) để tay tung không khựng lại.
 */
const TOSS_EASE = { share: 0.4, longest: 0.25 };
/** Lần bấm thứ hai khi phát được tính nếu sớm hoặc muộn hơn lúc tay chạm bóng không quá chừng này giây. */
const SERVE_WINDOW = { early: 0.32, late: 0.07 };
/** Phản xạ bấm luôn trễ hơn mắt một chút, nên bấm trước khi chạm chừng này là chuẩn. */
const SERVE_IDEAL_LEAD = 0.04;
/** Phát bóng nhảy phải giậm nhảy từ sau vạch cuối sân, chừa ra chừng này cho bàn chân. */
export const SERVE_TAKEOFF_X = COURT.length / 2 + 0.05;
/**
 * Tự tung bóng: tay đưa theo bóng thêm `follow` giây rồi người chơi mới chạy đà được. Con trỏ ở gần hơn tầm
 * của quả tung thì bóng rơi đúng chỗ con trỏ, nhưng không gần hơn `nearest` mét. Đứng nhảy tại chỗ thì cú đập
 * chỉ còn `standing` phần tốc độ và độ xoáy; chạy đà hết cỡ về phía lưới mới được trọn, và cú nhảy còn ở
 * trên không lâu hơn `lift` phần, tức là với được bóng ở chỗ cao hơn.
 */
const FREE_TOSS = { follow: 0.16, nearest: 0.3, standing: 0.82, lift: 0.12 };

type Charge = {
  button: Button;
  /** Phím kỹ năng gần nhất trong lúc giữ chuột. */
  key: SkillKey | null;
  power: number;
  /** Lăn chuột thêm xoáy lên (dương) hoặc xoáy xuống (âm), -1 đến 1. */
  spin: number;
  /** Đã thả chuột khi còn đang khuỵu gối hoặc nhặt bóng: đợi xong rồi mới ra đòn. */
  isReleased?: boolean;
};
type Jump = {
  takeoffAt: number;
  landAt: number;
  takeoffX: number;
  velocity: { x: number; z: number };
  /** Đà chạy về phía lưới lúc giậm nhảy, 0 là đứng tại chỗ, 1 là chạy hết đà. */
  momentum: number;
  /** Clip tiếp đất, đổi theo đòn vừa ra. */
  def: ClipDef;
  block: { skill: Skill; since: number; isDone?: boolean } | null;
};
type ActiveStrike = {
  skill: Skill;
  strike: Strike | null;
  def: ClipDef;
  base: Placement;
  /** Chỗ đứng lúc bắt đầu vung tay, để cú lao không trườn ra ngoài hàng rào. */
  home: { x: number; z: number };
  startedAt: number;
  contactAt: number;
  clipFrom: number;
  clipContact: number;
  progress: number;
  shot: Shot | null;
  power: number;
  isDone: boolean;
};
/** Đòn đang ngắm, chỗ ngắm hợp luật và đường bóng dự đoán. */
type Aimed = TargetState & { accuracy: PlayState["accuracy"]; needed: number | null; isOutOfRange: boolean };
type Serve = {
  skill: Skill;
  def: ClipDef;
  by: ContactBy;
  base: Placement;
  power: number;
  spin: number;
  startedAt: number;
  tossAt: number;
  contactAt: number;
  /** Phần quãng chạy đà được giữ lại, 0–1: đứng sát vạch cuối sân thì bước đà ngắn lại để không giậm nhảy trong sân. */
  runUp: number;
  pressedAt: number | null;
  isTossed: boolean;
  isDone: boolean;
};

/** Quả bóng tự tung để chạy đà nhảy phát. Còn giữ tới khi bóng được đập đi hoặc rơi xuống sàn. */
type Toss = {
  skill: Skill;
  def: ClipDef;
  base: Placement;
  power: number;
  /** Chỗ con trỏ lúc thả chuột: bóng được tung về phía đó. */
  aim: { x: number; z: number };
  startedAt: number;
  tossAt: number;
  /** Bóng đã rời tay. */
  isTossed: boolean;
  /** Tay đã đưa theo bóng xong, người chơi được chạy và nhảy. */
  isFree: boolean;
  /** Lúc bóng rơi tới sàn nếu không ai đập. */
  landsAt: number;
  /** Tung từ sau vạch cuối sân thì phải giậm nhảy từ sau vạch. */
  isBehindLine: boolean;
  /** Lúc chân rời sàn; mỗi quả tung chỉ được nhảy một lần. */
  takeoffAt: number | null;
};

/** Kết quả canh giờ gần nhất để báo lên màn hình. `note` là lý do khi đòn bị chặn. */
export type Timing = { id: number; label: string; result: Grade | "miss"; reason?: MissReason; error: number | null; note?: string };
/** Mọi người trên sân lấy số chung một chỗ, để đổi sang đồng đội thì kết quả của hai người không trùng số. */
let lastTimingId = 0;

/** Khoảnh khắc của người chơi mà bóng không cho biết, để phát âm thanh. */
export type ControlCue = "jump" | "land" | "dive" | "blocked" | "cancel" | "exhausted";

const getLandTime = (def: ClipDef) => def.jumps?.at(-1)?.land ?? 0;
/** Đà chạy về phía lưới lúc giậm nhảy, 0 là đứng tại chỗ hoặc chạy lùi, 1 là hết cỡ. */
const getMomentum = ({ x, z }: { x: number; z: number }) => (x < 0 ? clamp(Math.hypot(x, z) / MAX_JUMP_DRIFT, 0, 1) : 0);

/**
 * Một người trên sân nhận lệnh từ chuột và bàn phím, hoặc từ máy. Giữ chuột để lấy lực, thả ra
 * để vung tay: thả đúng nhịp bóng thì chạm chuẩn, lệch nhịp thì hỏng.
 */
export class PlayerControl implements Controllable {
  /** Điểm trên sàn mà con trỏ đang chỉ. */
  aim = { x: -6, z: 0 };
  /** Phím kỹ năng đang giữ. */
  key: SkillKey | null = null;
  charge: Charge | null = null;
  timing: Timing | null = null;
  /** Không giữ phím nào thì tự chọn đòn hợp với bóng. Máy tắt đi vì luôn chỉ rõ đòn cần dùng. */
  isContextual = false;
  readonly stamina = new Stamina();
  /** Nguồn ngẫu nhiên cho độ lệch của cú đánh; mặc định là không lệch. */
  random: () => number = () => 0;
  onCue: ((cue: ControlCue) => void) | null = null;

  private jump: Jump | null = null;
  private strike: ActiveStrike | null = null;
  private serve: Serve | null = null;
  private toss: Toss | null = null;
  private lockedUntil = 0;
  /** Lúc bắt đầu thu người sau cú vừa rồi. */
  private spentAt = 0;
  private stick: Stick = { x: 0, z: 0, isSprinting: false, isCrouching: false };
  /**
   * Máy đang chạy nước rút. Máy không giữ phím như người chơi mà gọi thẳng `motion.run`, nên báo ở đây để thể lực bị
   * trừ và người xoay theo hướng chạy đúng như khi người chơi giữ phím chạy nhanh.
   */
  isRushing = false;
  private modifiers: Modifiers = getModifiers(AVERAGE_ATTRIBUTES);
  private readonly tuned = new Map<Skill, Skill>();
  private isHandHeld = false;
  private suggestion: { skill: Skill | null; steps: number } = { skill: null, steps: 0 };
  private aimed: { at: number; view: Aimed } | null = null;

  constructor(private readonly world: Court, private readonly player: ActorMotion) {}

  setAttributes(attributes: Attributes) {
    this.modifiers = getModifiers(attributes);
    this.tuned.clear();
  }

  /** Người ngồi trước máy đang cầm người này: vùng chạm bóng rộng hơn theo `HUMAN_ASSIST`. */
  get isAssisted() {
    return this.isHandHeld;
  }

  set isAssisted(isAssisted: boolean) {
    if (isAssisted === this.isHandHeld) return;
    this.isHandHeld = isAssisted;
    this.tuned.clear();
  }

  /** Các hệ số trợ giúp đang áp dụng; máy thì tất cả bằng 1. */
  private get assist() {
    return this.isHandHeld ? HUMAN_ASSIST : NO_ASSIST;
  }

  /** Hệ số nới khoảng lệch nhịp còn được chấm hoàn hảo hoặc tốt: theo phản xạ, cộng phần nới cho người chơi. */
  private get gradeWindow() {
    return this.modifiers.timingWindow * this.reflexes * this.assist.grade;
  }

  /** Kỹ năng trong bảng, đã chỉnh theo chỉ số của người này. */
  tune(skill: Skill): Skill {
    let own = this.tuned.get(skill);
    if (!own) this.tuned.set(skill, (own = tuneSkill(skill, this.modifiers, this.assist.reach)));
    return own;
  }

  /** Đã vào động tác phát hoặc động tác tung bóng, chưa xong thì không ra lệnh khác được. */
  get isServing() {
    return (this.serve !== null && !this.serve.isDone) || this.toss?.isTossed === false;
  }

  /** Quả bóng tự tung đang ở trên không, chờ được đập đi. */
  get hasToss() {
    const { toss, world } = this;
    return toss !== null && toss.isTossed && !world.isBallDead && !world.isBallHeld && world.now <= toss.landsAt;
  }

  /** Đã tự tung bóng từ sau vạch cuối sân mà chân chưa rời sàn: luật chưa cho bước vào sân. */
  get isRunningUp() {
    const { toss } = this;
    return this.hasToss && toss !== null && toss.isBehindLine && (toss.takeoffAt === null || this.world.now < toss.takeoffAt);
  }

  /** Lúc nên bấm lần hai khi phát bóng; null khi bóng chưa được tung. */
  get serveHitAt() {
    return this.serve?.isTossed && !this.serve.isDone ? this.serve.contactAt - SERVE_IDEAL_LEAD : null;
  }

  /** Sớm nhất lúc nào thì ra được đòn mới. */
  get freeAt() {
    const { now } = this.world;
    if (!this.strike && !this.serve && !this.jump) return this.player.isBusy ? this.player.endsAt : now;
    if (!this.strike || !this.isFalling) return Math.max(now, this.lockedUntil, this.isJumping && this.jump ? this.jump.landAt + RECOVER_SECONDS : 0);
    const { def, contactAt, clipContact } = this.strike;
    return contactAt + def.duration - clipContact + getClip(def.ends === "seated" ? "A15S" : "A15").duration;
  }

  /** Đà nhảy đang mang người này trôi ngang dọc theo lưới, m/s; đứng dưới sàn thì bằng 0. */
  get driftZ() {
    return this.jump?.velocity.z ?? 0;
  }

  /** Bán kính vòng sai số của đòn này khi chạm đúng nhịp, theo chỉ số và độ mệt lúc này; mét. */
  getScatter(skill: Skill, power: number) {
    return getScatterRadius(skill, { power, grade: "perfect", modifiers: this.modifiers, fatigue: this.stamina.fatigue });
  }

  /** Nhảy lên thì ở trên không bao lâu, theo sức bật và độ mệt. */
  get airSeconds() {
    return AIR_SECONDS * Math.sqrt(this.modifiers.jumpHeight * (1 - this.stamina.fatigue * STAMINA_CONFIG.tired.jump));
  }

  /** Tốc độ chạy riêng của người này so với mức trung bình, giảm dần theo thể lực. */
  get agility() {
    return this.modifiers.runSpeed * (1 - this.stamina.fatigue * STAMINA_CONFIG.tired.speed);
  }

  /** Phản xạ còn lại so với lúc đầy thể lực, 1 là nguyên vẹn: người thì canh giờ khó hơn, máy thì nhận ra bóng chậm hơn. */
  get reflexes() {
    return 1 - this.stamina.fatigue * STAMINA_CONFIG.tired.reaction;
  }

  /** Đang trong cú nhảy, tính cả nhịp khuỵu gối. */
  get isJumping() {
    return this.jump !== null && this.world.now < this.jump.landAt;
  }

  get isHolding() {
    return this.world.isHeldBy(this.player) && !this.serve;
  }

  /** Phím của đòn đang nạp hoặc cú phát đang chạy, không thì là phím đang giữ. */
  get activeKey() {
    if (this.charge) return this.charge.key;
    return this.isServing && this.serve ? this.serve.skill.key : this.key;
  }

  /** Hệ số tốc độ chạy: đang lấy lực thì chậm lại. */
  get paceScale() {
    // Chạy đà theo quả bóng tự tung thì giữ chuột lấy lực cũng không được làm chậm chân.
    return this.charge && !this.hasToss ? 0.55 : 1;
  }

  get situation(): Situation {
    if (this.isHolding || this.isServing) return "holding";
    if (this.hasToss) return "tossed";
    if (this.isJumping) return "air";
    return this.stick.isCrouching ? "low" : "ground";
  }

  private get isSprinting() {
    const { x, z, isSprinting, isCrouching } = this.stick;
    const isWanted = (isSprinting && (x !== 0 || z !== 0) && !isCrouching) || (this.isRushing && this.player.wantsToMove);
    return isWanted && this.canSprint;
  }

  /** Lúc này chạy nước rút được không: tay không lấy lực, chưa kiệt sức, người không vướng động tác nào. */
  get canSprint() {
    return !this.charge && !this.stamina.isExhausted && !this.player.isBusy;
  }

  /** Kỹ năng sẽ ra nếu bấm nút này ngay bây giờ. */
  getSkill(button: Button, key = this.key): Skill | null {
    const { situation } = this;
    const isDefault = key === null || (key === "Space" && situation !== "holding");
    const suggested = isDefault && button === "primary" && this.isContextual ? this.suggestion.skill : null;
    const skill = suggested?.situation === situation ? suggested : findSkill(situation, button, isDefault ? null : key);
    if (skill?.kind === "catch" && !this.world.dropBall) return this.getSkill(button, null);
    return skill && this.tune(skill);
  }

  private getChargeSkill({ button, key, isReleased }: Charge) {
    return this.getSkill(button, isReleased ? key : (this.key ?? key));
  }

  /** Đòn do máy chọn hộ mà với không tới bóng thì đổi sang đòn cứu bóng nào còn kịp. */
  private rescue(skill: Skill, { button, key }: Charge) {
    const isChosen = !this.isContextual || button !== "primary" || (this.key ?? key) !== null;
    if (isChosen || skill.situation !== "ground") return skill;
    const canReach = (option: Skill) => {
      const found = this.probe(option);
      return found !== null && typeof found === "object";
    };
    return canReach(skill) ? skill : (RESCUES.map((option) => this.tune(option)).find(canReach) ?? skill);
  }

  private getBlockReason(skill: Skill) {
    return getBlockReason(skill, this.world.getDuty(this.player), this.jump?.takeoffX ?? this.player.placement.x);
  }

  /** Xem lại đòn chính theo bóng, thưa thôi vì phải dò cả đường bóng. */
  private updateSuggestion() {
    const { world, player, suggestion, situation } = this;
    if (!this.isContextual || (++suggestion.steps < CONTEXT_STEPS && suggestion.skill?.situation === situation)) return;
    const isLive = world.isBallInPlay && !world.isBallDead && !world.isBallHeld;
    const takeoffX = this.jump?.takeoffX ?? player.placement.x;
    this.suggestion = { steps: 0, skill: isLive ? pickByContext(situation, world.getDuty(player), world.ball.position, world.getPath(), player.placement, takeoffX, this.assist.reach) : null };
  }

  /** Bóng đã được thay bằng quả khác: vung nốt tay nhưng không chạm. */
  dropContact() {
    if (this.strike) this.strike.isDone = true;
  }

  private tryRaise(skill: Skill) {
    if (!this.jump || this.strike || this.jump.block) return;
    const reason = this.getBlockReason(skill);
    if (reason) return this.refuse(skill, reason);
    this.jump.block = { skill, since: Math.max(this.world.now, this.jump.takeoffAt) };
  }

  /** Đang giơ tay chắn trên không, để đồng đội bên cạnh biết mà khép khe hở. */
  get isBlocking() {
    return this.isJumping && (this.jump?.block ?? null) !== null;
  }

  /** Tay chắn đang giơ mà chưa chạm bóng. */
  private get raisedBlock() {
    const block = this.isJumping ? this.jump?.block : null;
    return block && !block.isDone ? block : null;
  }

  /** Thôi không lấy lực nữa, hạ tay xuống mà không vung. */
  dropCharge() {
    this.charge = null;
    this.player.overlay = null;
  }

  cancelCharge() {
    if (!this.charge) return;
    this.dropCharge();
    this.onCue?.("cancel");
  }

  /** Bóng không xoáy thì con lăn không có tác dụng, nên không ghi nhận để màn hình khỏi báo độ xoáy không có thật. */
  adjustSpin(step: number) {
    const { charge } = this;
    if (charge && !this.getChargeSkill(charge)?.float) charge.spin = clamp(charge.spin + step, -1, 1);
  }

  /** Hướng đi và tư thế người chơi đang giữ. Máy thì gọi thẳng `motion.run`. */
  move(stick: Stick) {
    this.stick = stick;
    const { x, z, isCrouching } = stick;
    this.player.run(x, z, isCrouching ? "crouch" : this.isSprinting ? "sprint" : this.gait, this.agility * this.paceScale);
  }

  /** Dáng chạy thường: rảnh tay thì lùi về là quay người lại chạy, đang lấy lực thì vẫn nhìn bóng mà đi giật lùi. */
  get gait(): Gait {
    return this.charge ? "guard" : "run";
  }

  /** Người chơi chuyển sang đồng đội khác: buông mọi nút, động tác đang dở thì diễn nốt. */
  leave() {
    this.dropCharge();
    this.key = null;
    this.isContextual = false;
    this.isAssisted = false;
    this.move({ x: 0, z: 0, isSprinting: false, isCrouching: false });
    this.player.rest = getClip("A02");
  }

  cancel() {
    this.charge = null;
    this.jump = null;
    this.strike = null;
    this.serve = null;
    this.toss = null;
    this.stick = { x: 0, z: 0, isSprinting: false, isCrouching: false };
    this.player.overlay = null;
    this.player.facing = FACING_NET;
  }

  press(button: Button) {
    if (this.isServing) {
      if (button === "primary") this.hitServe();
      return;
    }
    // Đang lấy lực mà bấm nút còn lại là đổi ý.
    if (this.charge && !this.charge.isReleased && this.charge.button !== button) return this.cancelCharge();
    // Nút không ứng với đòn nào là để xoay góc nhìn, không được ngắt động tác đang diễn.
    if (!this.getSkill(button)) return;
    this.world.takeControl();
    const skill = this.getSkill(button);
    // Cú phát còn đang chờ nhặt bóng xong thì lần bấm sau được thay lần bấm trước.
    if (this.charge?.isReleased && skill?.situation === "holding") this.charge = null;
    if (!skill || this.charge) return;
    if (skill.kind === "block") return this.tryRaise(skill);
    const reason = this.getBlockReason(skill);
    if (reason) return this.refuse(skill, reason);
    if (skill.kind === "catch") return this.world.dropBall?.();
    if (button === "primary" && !this.key && !this.isJumping && this.canAct() && this.world.pickUp()) return;
    this.charge = { button, power: 0, spin: 0, key: this.key };
  }

  release(button: Button) {
    const { charge, jump } = this;
    if (charge?.button !== button) return;
    if (jump && this.world.now < jump.takeoffAt) {
      charge.isReleased = true;
      return;
    }
    const skill = this.getChargeSkill(charge);
    if (skill?.situation === "holding" && this.player.isBusy) {
      charge.isReleased = true;
      return;
    }
    this.dropCharge();
    if (!skill || !this.canAct()) return;
    if (skill.kind === "block") return this.tryRaise(skill);
    const reason = this.getBlockReason(skill);
    if (reason) this.refuse(skill, reason);
    else if (skill.isToss) this.startToss(skill, charge);
    else if (skill.situation === "holding") this.startServe(skill, charge);
    else this.startStrike(this.rescue(skill, charge), { ...charge, power: this.getPower(charge, skill) });
  }

  /**
   * Lực của cú đánh nếu thả chuột lúc này. Người chơi chạy đà rồi nhảy đập thì đà chạy được cộng thẳng vào lực
   * (`HUMAN_ASSIST.runUp`): trên không không đủ thời gian để vừa canh bóng vừa giữ chuột cho đầy.
   */
  private getPower({ power }: Pick<Charge, "power">, skill: Skill | null) {
    const jump = this.isJumping ? this.jump : null;
    const isSwing = skill?.kind === "spike" || skill?.situation === "tossed";
    return jump && isSwing ? Math.min(1, power + this.assist.runUp * jump.momentum) : power;
  }

  /** Lao người theo hướng này; có bóng trong tầm thì đỡ luôn về phía đang ngắm. */
  dive({ x, z }: { x: number; z: number }) {
    if (this.isJumping || this.isHolding || this.isServing || this.hasToss || (x === 0 && z === 0)) return;
    this.world.takeControl();
    if (!this.canAct()) return;
    const id = Math.abs(z) >= Math.abs(x) ? (z > 0 ? "D05" : "D06") : x < 0 ? "D07" : "D12";
    const { power, spin } = this.charge ?? { power: DIVE_POWER, spin: 0 };
    const skill = this.tune(DIVE);
    const reason = this.getBlockReason(skill);
    if (reason) return this.refuse(skill, reason);
    this.dropCharge();
    this.startStrike({ ...skill, clips: [id] }, { power, spin });
  }

  startJump() {
    this.world.takeControl();
    if (this.isJumping || this.isHolding || !this.canAct()) return;
    const { player, world, airSeconds } = this;
    const toss = this.hasToss ? this.toss : null;
    // Quả bóng tự tung chỉ được nhảy đập một lần: nhảy hụt rồi thì không chạy vào sân nhảy lại được.
    if (toss && toss.takeoffAt !== null) return;
    const takeoffAt = world.now + CROUCH_SECONDS;
    if (toss) toss.takeoffAt = takeoffAt;
    const velocity = new Vector3().copy(player.velocity).clampLength(0, MAX_JUMP_DRIFT);
    const hang = airSeconds * (toss ? 1 + FREE_TOSS.lift * getMomentum(velocity) : 1);
    player.velocity.set(0, 0, 0);
    player.overlay = null;
    this.jump = {
      takeoffAt, landAt: takeoffAt + hang, takeoffX: player.placement.x + velocity.x * CROUCH_SECONDS, velocity: { x: velocity.x, z: velocity.z },
      momentum: getMomentum(velocity), def: getClip("O05"), block: null,
    };
    this.spend(STAMINA_CONFIG.jump);
    this.onCue?.("jump");
  }

  // ───── Ngắm ─────

  /**
   * Đường bóng nếu thả chuột ngay lúc này, tính bằng đúng phép tính của cú đánh thật khi chạm đúng
   * nhịp. Vòng tròn quanh điểm rơi là độ lệch của riêng trường hợp đó: chạm lệch nhịp thì bóng
   * thật còn lệch thêm cả hướng lẫn tầm, nên có thể rơi ngoài vòng.
   */
  private getAimed(): Aimed {
    const { world, charge, raisedBlock } = this;
    if (this.aimed?.at === world.now) return this.aimed.view;
    const serve = this.isServing ? this.serve : null;
    const chosen = serve?.skill ?? (charge ? this.getChargeSkill(charge) : this.getSkill("primary"));
    // Đường bóng xem trước của cú đập quả bóng tự tung cũng phải tính cả đà chạy, như cú đánh thật.
    const skill = chosen?.situation === "tossed" && this.isJumping && this.jump ? this.withRunUp(chosen, this.jump) : chosen;
    const view: Aimed = { target: this.aim, isClamped: false, preview: null, accuracy: null, needed: null, isOutOfRange: false };
    if (raisedBlock && this.jump) {
      // Bóng bật ra thế nào còn tuỳ trúng chỗ nào trên tay, nên cú chắn không có vòng sai số.
      const from = this.findBlockPoint(this.jump, raisedBlock);
      Object.assign(view, getLegalTarget(raisedBlock.skill, from?.point ?? this.player.placement, this.aim));
      if (from) {
        const { shot, power } = this.planBlock(raisedBlock.skill, from.point, 0, from.speed);
        view.preview = this.simulate(from.point, shot, 0, power).preview;
      }
    } else if (skill?.isToss) {
      // Đang chọn quả tung: chỗ ngắm là chỗ bóng sẽ rơi xuống, để biết phải chạy đà tới đâu.
      if (charge) {
        const { def, base } = this.getTossStance(skill, this.aim);
        const hold = def.ball?.hold;
        const from = toCourt(base, getContactPoint(getSolver(def).solve(hold?.release ?? 0), hold?.by ?? "leftPalm"));
        const { preview } = this.simulate(from, this.planToss(skill, charge.power, this.aim), 0, charge.power);
        view.target = preview.landing;
        view.preview = { ...preview, inBounds: true };
      }
    } else if (skill) {
      const from = this.getContactSpot(skill);
      Object.assign(view, getLegalTarget(skill, from, this.aim, this.mustCross));
      const swing = serve ?? charge;
      // Chưa giữ chuột thì vẫn thấy quả bóng mình tung còn bay tới đâu.
      const tossed = this.hasToss && !swing ? world.getPath() : [];
      const drop = tossed.at(-1);
      if (drop) view.preview = { path: tossed, landing: { x: drop.x, z: drop.z }, inBounds: true, radius: 0, power: 0 };
      if (swing) {
        const { spin } = swing;
        const power = serve ? serve.power : this.getPower(swing, skill);
        const radius = this.getScatter(skill, power);
        const { preview, isWide } = this.simulate(from, aimShot(skill, from, view.target, power, 0, spin, radius), radius, power);
        view.preview = preview;
        view.accuracy = { radius, chance: isWide ? 0 : getChance(preview.landing, radius, view.target.x < 0) };
        view.needed = getNeededPower(skill, from, view.target);
        view.isOutOfRange = isOutOfRange(skill, from, view.target);
      }
    }
    this.aimed = { at: world.now, view };
    return view;
  }

  /** Chạy thử cú đánh `shot` từ `from`. Bóng qua lưới ở ngoài cọc giới hạn thì rơi trong sân vẫn là hỏng. */
  private simulate(from: Vector3, shot: Shot, radius: number, power: number) {
    const { path, landing } = this.world.preview(from, shot);
    const point = landing?.point ?? path.at(-1) ?? from;
    const crossing = from.x > 0 ? path.find(({ x }) => x <= 0) : undefined;
    const isWide = crossing !== undefined && isOutsideAntenna(crossing.z);
    const preview: NonNullable<TargetState["preview"]> = { path, landing: { x: point.x, z: point.z }, inBounds: (landing?.inBounds ?? false) && !isWide, radius, power };
    return { preview, isWide };
  }

  /** Đội đã chạm hai lần thì lần này bắt buộc phải đưa bóng sang. */
  private get mustCross() {
    return this.world.getDuty(this.player).touches === 2;
  }

  getTarget(): TargetState {
    return this.getAimed();
  }

  getState(): PlayState {
    const { charge, stamina, situation } = this;
    const { accuracy, needed, isOutOfRange } = this.getAimed();
    const skill = charge && this.getChargeSkill(charge);
    return {
      situation, accuracy, isCrouching: this.stick.isCrouching, heldKey: this.activeKey,
      options: listSkills(situation).filter(({ skill }) => skill.kind !== "catch" || this.world.dropBall).map(({ button, key }) => {
        const option = this.getSkill(button, key)!;
        return { button, key, label: option.label, blockedBy: this.getBlockReason(option) ?? this.getReachReason(option) };
      }),
      charge: charge && skill && { label: skill.label, power: this.getPower(charge, skill), needed, isOutOfRange },
      // Bóng không xoáy thì con lăn không có tác dụng, nên không báo độ xoáy nào.
      spin: skill?.float ? 0 : (charge?.spin ?? (this.isServing && this.serve ? this.serve.spin : 0)),
      isServing: this.isServing && this.serve !== null, timing: this.timing,
      stamina: stamina.value, isExhausted: stamina.isExhausted, isSprinting: this.isSprinting,
      recovery: this.recovery,
    };
  }

  /** Phần thời gian thu người còn lại, 1 giảm về 0. Máy đang diễn mẫu thì bấm là cầm lại nhân vật ngay, không phải chờ. */
  private get recovery() {
    const { now, isDrill } = this.world;
    const isRecovering = !isDrill && this.player.isBusy && !this.isJumping && !this.isServing && (this.strike?.isDone ?? true);
    return isRecovering && this.freeAt > now ? clamp((this.freeAt - now) / Math.max(FIXED_STEP, this.freeAt - this.spentAt), 0, 1) : null;
  }

  /** Đang nhảy mà bóng không bay qua gần tay thì đừng mời gọi đánh. */
  private getReachReason({ situation, kind, reach, clips, isFullBody }: Skill) {
    const { world, player: { placement } } = this;
    const jump = this.isJumping ? this.jump : null;
    if (situation === "tossed" && !jump) return "Nhảy lên rồi mới đập";
    if ((situation !== "air" && situation !== "tossed") || kind === "block" || !jump || !this.isBallLive) return null;
    const hands = getContactPoint(getSolver(getClip(clips[0])).solve(getSwing({ isFullBody }, clips[0]).contact.at), "rightPalm");
    const steps = Math.floor((jump.landAt - world.now) / FIXED_STEP);
    const isNear = world.getPath().slice(0, Math.max(0, steps)).some(({ x, y, z }, i) => {
      const seconds = (i + 1) * FIXED_STEP;
      const at = toCourt({ ...placement, ...glide(placement, jump.velocity, seconds) }, hands);
      return Math.hypot(x - at.x, z - at.z) < reach + HOPELESS_REACH && Math.abs(y - at.y) < 1;
    });
    return isNear ? null : "Bóng còn xa";
  }

  /** Chỗ tay sẽ gặp bóng: cú phát nhảy và cú lao còn đưa người đi thêm vài mét rồi mới chạm. */
  private getContactSpot(skill: Skill): Vector3 {
    const { serve, jump, world, player: { placement } } = this;
    if (serve) return this.getServeContact(serve);
    const { def, contact, seconds } = getSwing(skill, skill.clips[0]);
    if (skill.situation === "holding") {
      // Cú phát chưa bắt đầu cũng phải tính từ đúng chỗ sẽ chạm bóng, kể cả khi quãng đà bị rút ngắn.
      const base = { ...placement, yaw: getFacing(skill, placement, this.aim) };
      const spot = this.getServeSpot({ def, base, runUp: this.getRunUp(def, base) }, contact.at);
      return toCourt(spot, getContactPoint(getSolver(def).solve(contact.at), contact.by));
    }
    const isAirborne = (skill.situation === "air" || skill.situation === "tossed") && jump !== null;
    const hands = isAirborne
      ? toCourt({ ...placement, ...glide(placement, jump.velocity, seconds) }, getContactPoint(getSolver(def).solve(contact.at), contact.by))
      : toCourt({ ...placement, yaw: this.getStrikeFacings(skill)[0] }, getTouchPoint(def, contact.by, contact.at));
    if (!this.isBallLive) return hands;
    // Đang nhảy mà bóng đã trong tầm: tính từ đúng điểm tay sẽ chạm nếu thả chuột lúc này. Cú đập mạnh sượt mép lưới
    // nên điểm chạm cao thấp vài phân là chỗ rơi đã khác cả mét.
    const found = isAirborne ? this.probe(skill) : null;
    if (found !== null && typeof found === "object") return found.point;
    // Bóng sắp tới tầm tay thì tính từ đúng chỗ sẽ chạm, không phải từ tư thế mẫu.
    const path = world.getPath();
    const crossing = path.find(({ x, y, z }, i) => i > 0 && y <= hands.y && path[i - 1].y > hands.y && Math.hypot(x - hands.x, z - hands.z) < skill.reach);
    return crossing ?? hands;
  }

  /** Chạy trước `player.update` trong mỗi bước vật lý. */
  tick(time: number) {
    const { charge, toss } = this;
    // Quả bóng tự tung đã rơi xuống sàn hoặc đã bị nhặt lại: hết lượt, tay chân lại cản được bóng.
    if (toss?.isTossed && !this.hasToss) {
      this.toss = null;
      this.world.forgetTouch();
    }
    if (charge && !charge.isReleased) charge.key = this.key ?? charge.key;
    if (charge?.isReleased) this.release(charge.button);
    else if (charge) charge.power = chargeUp(charge.power, FIXED_STEP, this.isJumping);
    this.updateSuggestion();
    this.updateStamina();
    this.noticeFootwork(time);
    if (this.strike) this.updateStrike(this.strike, time);
    else if (this.serve) this.updateServe(this.serve, time);
    else if (this.toss && !this.toss.isFree) this.updateToss(this.toss, time);
    else if (this.jump) this.updateJump(this.jump, time);
    else this.updateStance();
  }

  /**
   * Báo đúng bước vật lý chân chạm sàn, cả sau cú nhảy lẫn cú phát bóng nhảy. Cú phát nhảy bật lên
   * giữa động tác chứ không qua `startJump`, nên lúc chân rời sàn cũng báo ở đây.
   */
  private noticeFootwork(time: number) {
    const { jump, serve } = this;
    // Lấy bước gần mốc nhất: so `time >= at` thì sai số dấu phẩy động có lúc cho hai bước liền nhau cùng đúng.
    const isNow = (at: number | undefined) => at !== undefined && time - at >= -FIXED_STEP / 2 && time - at < FIXED_STEP / 2;
    const hop = serve?.def.jumps?.[0];
    if (serve && isNow(hop && serve.startedAt + hop.takeoff)) this.onCue?.("jump");
    if (isNow(serve && hop ? serve.startedAt + getLandTime(serve.def) : jump?.landAt)) this.onCue?.("land");
  }

  private updateStamina() {
    const { stamina, player, modifiers, world } = this;
    const isMoving = player.velocity.lengthSq() > 0.05;
    // Giữ phím chạy mà bị lưới chặn đứng thì không tốn sức.
    if (this.isSprinting && isMoving) return this.spend(STAMINA_CONFIG.sprintPerSecond * FIXED_STEP);
    // Bóng đang trong cuộc thì thể lực chỉ có vơi dần, hết pha bóng mới được nghỉ lấy lại sức.
    if (!world.isBallInPlay || world.isBallDead) return stamina.recover(FIXED_STEP, isMoving, modifiers.staminaRecovery);
    if (isMoving) this.spend(STAMINA_CONFIG.runPerSecond * FIXED_STEP);
  }

  private spend(amount: number) {
    const wasExhausted = this.stamina.isExhausted;
    this.stamina.spend(amount, this.modifiers.staminaDrain);
    if (this.stamina.isExhausted && !wasExhausted) this.onCue?.("exhausted");
  }

  /** Có được ra đòn mới không. Đang ở đoạn thu người thì cắt luôn đoạn đó. */
  private canAct() {
    if (this.isServing) return false;
    if (this.isJumping) return this.strike === null && this.jump?.block === null;
    if (this.strike || this.serve || this.jump) {
      // Vừa chạm đất thì đoạn thu người chưa kịp được ghi lại, phải tính luôn ở đây kẻo bật nhảy tiếp được ngay.
      const lockedUntil = Math.max(this.lockedUntil, this.jump ? this.jump.landAt + RECOVER_SECONDS : 0);
      if (this.isFalling || this.world.now < lockedUntil) return false;
      this.finish();
      return true;
    }
    return !this.player.isBusy;
  }

  /** Động tác kết thúc trong tư thế nằm hoặc ngồi, phải diễn hết rồi đứng dậy. */
  private get isFalling() {
    const ends = this.strike?.def.ends;
    return ends === "prone" || ends === "seated";
  }

  /** Cắt đoạn thu người khi người chơi muốn chạy hoặc ra đòn tiếp. */
  private finishWhenWanted() {
    if (this.player.wantsToMove || this.charge) this.canAct();
  }

  private finish() {
    this.strike = null;
    this.serve = null;
    this.jump = null;
    this.player.release(this.world.now, 0.2);
  }

  // ───── Đứng trên sàn ─────

  private updateStance() {
    const { player, charge } = this;
    const skill = charge && this.getChargeSkill(charge);
    if (this.isContextual) player.rest = getClip(this.stick.isCrouching ? "D01" : "A02");
    if (!skill || player.isBusy) {
      player.overlay = null;
      player.facing = this.getIdleFacing();
      return;
    }
    [player.facing] = this.getStrikeFacings(skill);
    // Cầm bóng thì chưa giương tay; chạy đà theo quả bóng tự tung cũng vậy, nhảy lên rồi mới giương.
    if (skill.situation === "holding" || skill.situation === "tossed") return;
    const swing = getSwing(skill, skill.clips[0]);
    // Động tác lao, trượt không có tư thế giương sẵn nên chỉ hạ thấp người.
    player.overlay = skill.isFullBody
      ? { def: getClip("D01"), time: 0 }
      : { def: swing.def, time: swing.from, ease: getEase(charge?.power ?? 1, swing.from, swing.contact.at) };
  }

  /** Chạy nước rút, hoặc lùi về phía cuối sân, thì quay theo hướng chạy; còn lại thì nhìn theo bóng. */
  private getIdleFacing() {
    const { world, player: { placement, velocity } } = this;
    if (this.isSprinting && velocity.lengthSq() > 1) return Math.atan2(velocity.x, velocity.z);
    // Cúi người là thế thủ: mặt vẫn nhìn bóng, lùi từng bước.
    if (velocity.x > TURN_BACK_SPEED && !this.stick.isCrouching) return Math.atan2(velocity.x, velocity.z);
    if (!world.isBallInPlay || world.isBallDead) return FACING_NET;
    const { x, z } = world.ball.position;
    return FACING_NET + clamp(wrap(Math.atan2(x - placement.x, z - placement.z) - FACING_NET), -MAX_TURN, MAX_TURN);
  }

  // ───── Vung tay ─────

  /** Thả chuột ngay lúc này thì có chạm được bóng không; null khi không có bóng để đánh. */
  probe(skill: Skill): Strike | MissReason | null {
    const { world, player } = this;
    if (!this.isBallLive) return null;
    const jump = this.isJumping ? this.jump : null;
    const path = world.getPath();
    const facings = jump ? [player.placement.yaw] : this.getStrikeFacings(skill, path);
    let first: Strike | MissReason | null = null;
    for (const yaw of facings) {
      const found = this.probeFacing(skill, path, jump, yaw);
      if (typeof found === "object") return found;
      first ??= found;
    }
    return first;
  }

  /**
   * Các hướng quay người để ra đòn này, hướng nên thử trước đứng trước. Đòn nào cũng quay theo hướng ngắm trong giới
   * hạn của đòn; riêng cú lao còn quay được thẳng về phía bóng, nên bóng rơi sau lưng (đồng đội chuyền hỏng, bóng bật
   * ra sau) vẫn lao theo cứu được. Bóng ở sau lưng thì thử hướng đó trước.
   */
  private getStrikeFacings(skill: Skill, path?: Vector3[]) {
    const { placement } = this.player;
    const facing = getFacing(skill, placement, this.aim);
    const ball = skill.kind === "dive" && this.isBallLive ? getChasePoint(skill, path ?? this.world.getPath()) : null;
    if (!ball || Math.hypot(ball.x - placement.x, ball.z - placement.z) < 0.05) return [facing];
    const chase = Math.atan2(ball.x - placement.x, ball.z - placement.z);
    return ball.x > placement.x + CHASE_BEHIND ? [chase, facing] : [facing, chase];
  }

  private probeFacing(skill: Skill, path: Vector3[], jump: Jump | null, yaw: number) {
    const { world: { now }, player } = this;
    return findStrike(skill, path, {
      placement: player.placement,
      yaw,
      velocity: jump?.velocity ?? { x: 0, z: 0 },
      getLift: jump ? (seconds) => this.getLift(jump, now + seconds) : null,
      maxDelay: jump ? jump.landAt - now - FIXED_STEP : Infinity,
      window: this.gradeWindow,
      slack: this.assist.height,
      patience: this.assist.timing,
    });
  }

  private startStrike(skill: Skill, { power, spin }: Pick<Charge, "power" | "spin">) {
    const { world, player } = this;
    const { now } = world;
    const jump = this.isJumping ? this.jump : null;
    if (skill.situation === "tossed") {
      // Quả bóng tự tung chỉ đập được khi đã nhảy lên; đứng dưới sàn vung tay thì bỏ qua, còn kịp thì nhảy rồi bấm lại.
      if (!jump) return this.refuse(skill, "Nhảy lên rồi mới đập");
      skill = this.withRunUp(skill, jump);
    }
    const found = this.probe(skill);
    const strike = found && typeof found === "object" ? found : null;
    const yaw = jump ? player.placement.yaw : (strike?.yaw ?? this.getStrikeFacings(skill)[0]);
    const reason = !strike && this.getReachReason(skill);
    if (reason) return this.refuse(skill, reason);
    const isSoft = getPowerStage(power).id === "low" && skill.softClip !== undefined;
    const swing = isSoft ? getSwing(skill, skill.softClip!) : (strike?.swing ?? getSwing(skill, skill.clips[0]));
    const contactAt = now + (strike?.delay ?? swing.seconds);

    if (strike) world.expectTouch();
    // Người giao bóng còn chưa đánh sang thì lỗi luôn là vội, chưa thể gọi là đứng xa.
    else if (world.isAwaitingHit && skill.situation !== "tossed") this.report(skill, "miss", null, "early");
    else if (typeof found === "string") this.report(skill, "miss", null, found);
    else if (now - world.landedAt < JUST_LANDED_SECONDS) this.report(skill, "miss", null, "late");
    if (skill.kind === "dive") this.onCue?.("dive");
    player.velocity.set(0, 0, 0);
    this.strike = {
      skill, strike, def: swing.def, power,
      base: { ...player.placement, yaw }, home: { x: player.placement.x, z: player.placement.z }, startedAt: now, contactAt, clipFrom: swing.from, clipContact: swing.contact.at,
      progress: 0, isDone: false, shot: strike && this.planShot(skill, strike.point, { power, spin, error: strike.error, grade: strike.grade }),
    };
    // Trừ sức sau khi đã tính cú đánh: độ lệch của bóng thật dùng đúng mức mệt của vòng sai số vừa vẽ.
    this.spend(STAMINA_CONFIG.hit[skill.kind] * (0.4 + 0.6 * power));
    this.spentAt = contactAt;
    if (jump) jump.def = swing.def;
    this.lockedUntil = Math.max(contactAt, jump?.landAt ?? 0) + RECOVER_SECONDS;
  }

  /** Đích và lực của cú đánh, đã tính độ lệch theo nhịp, chỉ số, độ mệt và mức quá tay. */
  private planShot(skill: Skill, from: Vector3, { power, spin, error, grade }: { power: number; spin: number; error: number; grade: Grade }): Shot {
    const { target } = getLegalTarget(skill, from, this.aim, this.mustCross);
    const radius = getScatterRadius(skill, { power, grade, modifiers: this.modifiers, fatigue: this.stamina.fatigue });
    // Lệch nhịp làm bóng đi dài, ngắn và lệch hướng; người chơi được nới thì phần lệch đó cũng nhẹ đi tương ứng.
    return scatterShot(aimShot(skill, from, target, power, error / this.assist.grade, spin, radius), radius, this.random);
  }

  private updateStrike(active: ActiveStrike, time: number) {
    const { player, jump } = this;
    const { def, base, home, strike, startedAt, contactAt, clipFrom, clipContact } = active;
    const progress = smoothstep(time, startedAt, contactAt);
    const step = progress - active.progress;
    active.progress = progress;
    if (strike) {
      base.x += strike.shift.x * step;
      base.z += strike.shift.z * step;
    }

    let clipTime = time < contactAt
      ? lerp(clipFrom, clipContact, (time - startedAt) / (contactAt - startedAt))
      : clipContact + time - contactAt;
    if (jump) {
      this.drift(jump, base, time);
      const land = getLandTime(def);
      if (time >= jump.landAt) clipTime = land + time - jump.landAt;
      else if (time > contactAt) clipTime = lerp(clipContact, land, (time - contactAt) / Math.max(FIXED_STEP, jump.landAt - contactAt));
      const settle = time < contactAt ? progress : 1 - smoothstep(time, contactAt, jump.landAt);
      player.airLift = time < jump.landAt ? this.getLift(jump, time) + (strike?.rise ?? 0) * settle : null;
      Object.assign(player.placement, base);
    } else {
      player.placement.yaw = damp(player.placement.yaw, base.yaw, 30, FIXED_STEP);
      const { yaw } = player.placement;
      const spot = compose(base, getRootMotion(def, Math.min(clipTime, def.duration)));
      spot.x = Math.max(spot.x, Math.min(base.x, BOUNDS.minX));
      keepInsideBarrier(spot, home);
      Object.assign(player.placement, spot, { yaw });
    }
    const shown = Math.min(clipTime, def.duration);
    player.pose(def, shown, time, Math.min(0.1, (contactAt - startedAt) * 0.8), getEase(active.power, shown, clipContact));

    if (!active.isDone && time >= contactAt - FIXED_STEP / 2) {
      active.isDone = true;
      if (strike) this.touch(active, strike);
    }
    if (clipTime >= def.duration) this.finishStrike(active, time);
    else this.finishWhenWanted();
  }

  private touch({ skill, power, shot }: ActiveStrike, { swing, point, error, grade }: Strike) {
    const { world, player } = this;
    // Bóng có thể đã đổi hướng vì chạm lưới hoặc chạm người khác.
    if (world.ball.position.distanceTo(point) > MISS_DISTANCE) {
      world.forgetTouch();
      return this.report(skill, "miss", null, "far");
    }
    if (!shot) return;
    this.report(skill, grade, error);
    if (skill.situation === "tossed") this.toss = null;
    world.hitBall({ actor: player, by: swing.contact.by, kind: skill.kind, shot, power, grade });
  }

  private finishStrike({ def, base, home }: ActiveStrike, time: number) {
    const recovery = getRecovery(def, base, time - def.duration);
    for (const segment of recovery) {
      segment.from.x = Math.max(segment.from.x, BOUNDS.minX);
      keepInsideBarrier(segment.from, home);
      if (segment.kind === "clip") segment.home = home;
    }
    this.finish();
    if (recovery.length > 0) this.player.play(recovery);
  }

  // ───── Nhảy và chắn ─────

  private getLift({ takeoffAt, landAt }: Jump, time: number) {
    return time > takeoffAt && time < landAt ? (GRAVITY / 2) * (time - takeoffAt) * (landAt - time) : 0;
  }

  private drift({ velocity, landAt }: Jump, base: { x: number; z: number }, time: number) {
    if (time >= landAt) return;
    const [x, z] = [base.x + velocity.x * FIXED_STEP, base.z + velocity.z * FIXED_STEP];
    stepInBounds(base, velocity.x * FIXED_STEP, velocity.z * FIXED_STEP);
    // Bay tới giới hạn sân thì hết đà theo hướng đó, để tầm với không tính từ chỗ bên kia lưới.
    if (base.x !== x) velocity.x = 0;
    if (base.z !== z) velocity.z = 0;
  }

  private updateJump(jump: Jump, time: number) {
    const { player, charge } = this;
    const { placement } = player;
    const skill = charge && this.getChargeSkill(charge);
    // Nút giữ từ trước mà rời đất thành chắn thì giơ tay luôn, không đợi thả chuột.
    if (skill?.kind === "block" && !charge?.isReleased) {
      this.charge = null;
      this.tryRaise(skill);
    }
    placement.yaw = damp(placement.yaw, skill ? getFacing(skill, placement, this.aim) : FACING_NET, 12, FIXED_STEP);
    if (jump.block) jump.velocity.z = damp(jump.velocity.z, this.stick.z * BLOCK_DRIFT.speed, this.stick.z === 0 ? 0 : BLOCK_DRIFT.response, FIXED_STEP);
    this.drift(jump, placement, time);
    player.airLift = time < jump.landAt ? this.getLift(jump, time) : null;

    if (time >= jump.landAt) {
      const clipTime = getLandTime(jump.def) + time - jump.landAt;
      player.pose(jump.def, Math.min(clipTime, jump.def.duration), time, 0.1);
      this.lockedUntil = jump.landAt + RECOVER_SECONDS;
      this.spentAt = jump.landAt;
      if (clipTime >= jump.def.duration) this.finish();
      else this.finishWhenWanted();
      return;
    }

    if (jump.block && time >= jump.block.since) {
      const { def, contact } = this.getBlockSwing(jump.block.skill);
      jump.def = def;
      // Tay giơ xong đúng lúc sớm nhất có thể chạm bóng, để tư thế lúc chắn luôn là của chính clip.
      player.pose(def, contact.at, time, BLOCK_RAISE_SECONDS);
      if (time >= jump.block.since + BLOCK_RAISE_SECONDS) this.tryBlock(jump, jump.block.skill, time);
      return;
    }
    if (skill && time >= jump.takeoffAt) {
      const { def, from, contact } = getSwing(skill, skill.clips[0]);
      jump.def = def;
      return player.pose(def, from, time, 0.1, getEase(charge?.power ?? 1, from, contact.at));
    }
    // Vừa bỏ đòn đang giương tay thì trở lại cú nhảy thường, không vung nốt tay đánh gió.
    jump.def = getClip("O05");
    const takeoff = jump.def.jumps?.[0].takeoff ?? 0;
    player.pose(jump.def, clamp(takeoff + time - jump.takeoffAt, 0, getLandTime(jump.def)), time, 0.08);
  }

  /** Có đồng đội giơ tay sát bên thì thành chắn đôi, chắn ba. */
  private getBlockSwing(skill: Skill) {
    const partners = Math.min(this.world.getDuty(this.player).blockPartners, 2);
    return { ...getSwing(skill, skill.clips[0] === BLOCK_CLIPS[0] ? BLOCK_CLIPS[partners] : skill.clips[0]), partners };
  }

  /** Tâm tấm chắn lúc `time` khi người ở `at`, và tầm che sang hai bên. */
  private getBlockHands(jump: Jump, skill: Skill, time: number, at: Placement = this.player.placement) {
    const { def, contact, partners } = this.getBlockSwing(skill);
    const hands = toCourt(at, getTouchPoint(def, contact.by, contact.at));
    hands.y += this.getLift(jump, time) - getSolver(def).getLift(contact.at);
    return { hands, by: contact.by, partners, reach: skill.reach + partners * PARTNER_REACH };
  }

  /** Bóng trúng lệch tâm tấm chắn bao nhiêu phần, 1 là mép; null là trượt hẳn. */
  private getBlockSpread(hands: Vector3, reach: number, ball: Vector3) {
    const [aside, above] = [Math.abs(ball.z - hands.z), ball.y - hands.y];
    const [top, bottom] = [HAND_HEIGHT * this.assist.height, FOREARM_HEIGHT * this.assist.height];
    // Phía dưới bàn tay còn cẳng tay, nên bóng thấp vẫn trúng nhưng bật hỏng.
    if (aside > reach || above > top || above < -bottom) return null;
    return Math.max(aside / reach, above > 0 ? above / top : -above / bottom);
  }

  /**
   * Cú bật ra khi bóng trúng tấm chắn ở chỗ này, lệch tâm `spread`, lúc đang bay tới với tốc độ `incoming` (m/s).
   * Ai thắng ở mép lưới là do hai thứ đó quyết định: bóng tới nhẹ mà trúng giữa tay thì bị đè cắm xuống sát lưới;
   * cú đập càng mạnh hoặc trúng càng lệch thì bóng chỉ bật ra xa và chậm hơn, đội vừa đập còn cứu được.
   */
  private planBlock(skill: Skill, { x, z }: { x: number; z: number }, spread: number, incoming: number) {
    const grade: Grade = spread < 0.55 ? "perfect" : spread < 0.85 ? "good" : "late";
    const power = clamp(1.2 - spread, 0.2, 1);
    const hardness = clamp(inverseLerp(BLOCK_REBOUND.soft, BLOCK_REBOUND.hard, incoming), 0, 1);
    // Phần tay còn đè được bóng: 1 là cắm thẳng xuống, 0 là bóng chỉ sượt qua mà bật ra.
    const hold = (1 - spread) * (1 - BLOCK_REBOUND.give * hardness);
    let shot: Shot;
    // Bóng sượt tay: văng ngược về sân mình, lệch ra biên; cú đập càng mạnh thì văng càng sâu.
    if (grade === "late") shot = { to: [lerp(3.6, 7, hardness), clamp(z * 1.6, -5.5, 5.5)], apex: lerp(4, 5, hardness) };
    else if (skill.apex) shot = { to: [x + lerp(...skill.distance, power), z], apex: lerp(...skill.apex, power) };
    else {
      const [reach, speed] = [lerp(skill.distance[1], skill.distance[0], hold), skill.speed && lerp(...skill.speed, hold)];
      shot = aimShot({ ...skill, distance: [reach, reach], speed: speed === undefined ? undefined : [speed, speed] }, { x, z }, getLegalTarget(skill, { x, z }, this.aim).target, 0);
    }
    return { shot, power, grade, scatter: BLOCK_REBOUND.scatter * (0.5 + hardness) };
  }

  /** Chỗ bóng sẽ gặp tấm chắn đang giơ và tốc độ nó tới; null khi bóng không tới, tới lúc tay chưa kịp giơ hoặc đi trượt tay. */
  private findBlockPoint(jump: Jump, { skill, since }: NonNullable<Jump["block"]>): { point: Vector3; speed: number } | null {
    const { world, player: { placement } } = this;
    if (!world.isBallInPlay || world.isBallDead || world.isBallHeld) return null;
    const path = world.getPath();
    const { x } = this.getBlockHands(jump, skill, world.now).hands;
    // Cú chắn xảy ra ở bước ngay trước khi bóng xuyên qua mặt tay, như `tryBlock`.
    const before = (i: number) => (i === 0 ? world.ball.position : path[i - 1]);
    const index = path.findIndex((point, i) => point.x >= x && before(i).x < x);
    if (index < 0) return null;
    const [ball, seconds] = [before(index), index * FIXED_STEP];
    const time = world.now + seconds;
    if ((path[index].x - ball.x) / FIXED_STEP < MIN_BLOCK_SPEED || time < since + BLOCK_RAISE_SECONDS || time >= jump.landAt) return null;
    const { hands, reach } = this.getBlockHands(jump, skill, time, { ...placement, ...glide(placement, jump.velocity, seconds) });
    return this.getBlockSpread(hands, reach, ball) === null ? null : { point: ball, speed: path[index].distanceTo(ball) / FIXED_STEP };
  }

  /** Hai bàn tay là một tấm chắn dọc theo lưới; bóng đi xuyên qua mặt đó thì bị chặn lại. */
  private tryBlock(jump: Jump, skill: Skill, time: number) {
    const { world, player } = this;
    const { ball } = world;
    if (jump.block?.isDone || world.isBallDead || world.isBallHeld || ball.velocity.x < MIN_BLOCK_SPEED) return;
    const { hands, by, partners, reach } = this.getBlockHands(jump, skill, time);
    const arrival = (hands.x - ball.position.x) / ball.velocity.x;
    if (arrival < 0 || arrival > FIXED_STEP) return;
    const spread = this.getBlockSpread(hands, reach, ball.position);
    if (spread === null) return;
    const { shot, power, grade, scatter } = this.planBlock(skill, ball.position, spread, ball.velocity.length());
    if (jump.block) jump.block.isDone = true;
    this.spend(STAMINA_CONFIG.hit.block);
    this.report({ label: partners > 0 ? `Chắn${BLOCK_LABELS[partners]}` : skill.label }, grade, null);
    // Bóng bật khỏi tay không bao giờ đi đúng một đường: lệch quanh hướng tay đẩy, cú đập càng mạnh càng lệch.
    world.hitBall({ actor: player, by, kind: "block", shot: scatterShot(shot, scatter, this.random), power, grade });
  }

  // ───── Tự tung bóng rồi nhảy đập ─────

  /** Bóng trong cuộc, hoặc quả bóng mình vừa tự tung đang chờ được đập: tay với tới là đánh được. */
  private get isBallLive() {
    const { world } = this;
    return !world.isBallDead && (world.isBallInPlay || this.hasToss);
  }

  private getTossStance(skill: Skill, aim: { x: number; z: number }) {
    const { placement } = this.player;
    return { def: getClip(skill.clips[0]), base: { ...placement, yaw: getFacing(skill, placement, aim) } };
  }

  /**
   * Quả tung với lực này: bay về phía `aim`, lực càng lớn càng bổng và rơi càng xa chỗ đứng. Con trỏ ở gần
   * hơn tầm đó thì bóng rơi đúng chỗ con trỏ, nên muốn tung cao mà gần thì cứ chỉ sát chân.
   */
  private planToss(skill: Skill, power: number, aim: { x: number; z: number }): Shot {
    const { x, z } = this.player.placement;
    const [dx, dz] = [aim.x - x, aim.z - z];
    const gap = Math.hypot(dx, dz);
    const reach = Math.min(lerp(...skill.distance, power), Math.max(gap, FREE_TOSS.nearest));
    // Con trỏ nằm ngay dưới chân thì tung thẳng về phía lưới.
    const [ux, uz] = gap > 0.05 ? [dx / gap, dz / gap] : [-1, 0];
    return { to: [x + ux * reach, z + uz * reach], apex: skill.apex && lerp(...skill.apex, power) };
  }

  private startToss(skill: Skill, { power }: Pick<Charge, "power">) {
    const { world, player } = this;
    const aim = { ...this.aim };
    const { def, base } = this.getTossStance(skill, aim);
    const release = def.ball?.hold?.release ?? 0;
    const startedAt = world.now - Math.max(0, release - TOSS_LEAD_SECONDS);
    player.velocity.set(0, 0, 0);
    this.toss = {
      skill, def, base, power, aim, startedAt, tossAt: startedAt + release,
      isTossed: false, isFree: false, landsAt: Infinity, isBehindLine: base.x >= COURT.length / 2, takeoffAt: null,
    };
  }

  private updateToss(toss: Toss, time: number) {
    const { player, world } = this;
    const { def, base, startedAt } = toss;
    Object.assign(player.placement, base, { yaw: damp(player.placement.yaw, base.yaw, 12, FIXED_STEP) });
    player.pose(def, Math.min(time - startedAt, def.duration), time, 0.12);
    if (!toss.isTossed && time >= toss.tossAt) {
      toss.isTossed = true;
      // Tung đúng theo đường đã vẽ lúc ngắm: lấy điểm cuối của đường đó làm đích.
      const { path } = world.preview(world.ball.position.clone(), this.planToss(toss.skill, toss.power, toss.aim));
      const drop = path.at(-1);
      if (drop) {
        toss.landsAt = time + path.length * FIXED_STEP;
        world.tossBall(drop, path.length * FIXED_STEP);
      }
    }
    if (time < toss.tossAt + FREE_TOSS.follow) return;
    toss.isFree = true;
    player.release(time, 0.2);
  }

  /** Chạy đà càng nhanh về phía lưới thì cú đập quả bóng tự tung càng nặng và càng xoáy. */
  private withRunUp(skill: Skill, { velocity }: Jump): Skill {
    const scale = lerp(FREE_TOSS.standing, 1, getMomentum(velocity));
    const stretch = (range: Skill["speed"]): Skill["speed"] => range && [range[0] * scale, range[1] * scale];
    return { ...skill, speed: stretch(skill.speed), topspin: stretch(skill.topspin) };
  }

  // ───── Phát bóng ─────

  private startServe(skill: Skill, { power, spin }: Pick<Charge, "power" | "spin">) {
    const { world, player } = this;
    const { def, contact } = getSwing(skill, skill.clips[0]);
    const release = def.ball?.hold?.release ?? 0;
    const startedAt = world.now - Math.max(0, release - TOSS_LEAD_SECONDS);
    const base = { ...player.placement, yaw: getFacing(skill, player.placement, this.aim) };
    player.velocity.set(0, 0, 0);
    this.serve = {
      skill, def, power, startedAt, by: contact.by, base, runUp: this.getRunUp(def, base),
      // Bóng không xoáy thì độ xoáy đã lăn cho đòn khác không được mang theo.
      spin: skill.float ? 0 : spin,
      tossAt: startedAt + release, contactAt: startedAt + contact.at,
      pressedAt: null, isTossed: false, isDone: false,
    };
    this.lockedUntil = startedAt + Math.max(contact.at, getLandTime(def)) + RECOVER_SECONDS;
  }

  private hitServe() {
    const { serve, world } = this;
    if (!serve || serve.isDone || !serve.isTossed || serve.pressedAt !== null) return;
    // Bấm quá sớm thì bỏ qua thay vì phạt, vì bóng còn chưa lên tới đỉnh.
    if (world.now >= serve.contactAt - SERVE_WINDOW.early * this.assist.timing) serve.pressedAt = world.now;
  }

  /**
   * Đứng sau vạch cuối sân mà chạy đà trọn thì giậm nhảy trong sân là phạm luật: chỉ giữ lại phần
   * quãng đà còn vừa. Đứng sẵn trong sân (chỉ có ở sân thử) thì cứ chạy đà như mẫu.
   */
  private getRunUp(def: ClipDef, base: Placement) {
    const takeoff = def.jumps?.[0].takeoff;
    if (takeoff === undefined || base.x < COURT.length / 2) return 1;
    const travel = base.x - compose(base, getRootMotion(def, takeoff)).x;
    return travel > 0 ? clamp((base.x - SERVE_TAKEOFF_X) / travel, 0, 1) : 1;
  }

  /** Chạy đà tới sát lưới thì dừng lại, bóng vẫn được tung đúng tay. */
  private getServeSpot({ def, base, runUp }: Pick<Serve, "def" | "base" | "runUp">, clipTime: number): Placement {
    const root = getRootMotion(def, clipTime);
    if (runUp < 1) {
      // Bước đà ngắn lại theo tỉ lệ, còn quãng bay sau khi giậm nhảy thì giữ nguyên như mẫu.
      const cut = getRootMotion(def, Math.min(clipTime, def.jumps?.[0].takeoff ?? 0));
      root.x -= cut.x * (1 - runUp);
      root.z -= cut.z * (1 - runUp);
    }
    const spot = compose(base, root);
    spot.x = Math.max(spot.x, Math.min(base.x, 1));
    return spot;
  }

  private getServeContact(serve: Serve) {
    const at = serve.contactAt - serve.startedAt;
    return toCourt(this.getServeSpot(serve, at), getContactPoint(getSolver(serve.def).solve(at), serve.by));
  }

  private updateServe(serve: Serve, time: number) {
    const { player, world } = this;
    const { def, base, startedAt } = serve;
    const clipTime = Math.min(time - startedAt, def.duration);
    const yaw = damp(player.placement.yaw, base.yaw, 12, FIXED_STEP);
    Object.assign(player.placement, this.getServeSpot(serve, clipTime), { yaw });
    const ease = getEase(serve.power, clipTime, getSwing(serve.skill, def.id).contact.at);
    ease.weight *= smoothstep(time, serve.tossAt, serve.tossAt + Math.min(TOSS_EASE.longest, (serve.contactAt - serve.tossAt) * TOSS_EASE.share));
    player.pose(def, clipTime, time, 0.12, ease);

    if (!serve.isTossed && time >= serve.tossAt) {
      serve.isTossed = true;
      world.tossBall(this.getServeContact(serve), serve.contactAt - time);
    }
    if (!serve.isDone && time >= serve.contactAt - FIXED_STEP / 2) {
      const error = serve.pressedAt === null ? null : serve.pressedAt - (serve.contactAt - SERVE_IDEAL_LEAD);
      if (error !== null) this.finishServe(serve, error);
      else if (time > serve.contactAt + SERVE_WINDOW.late * this.assist.timing) {
        serve.isDone = true;
        world.forgetTouch();
        this.report(serve.skill, "miss", null, "unhit");
      }
    }
    if (clipTime >= def.duration) this.finish();
    else this.finishWhenWanted();
  }

  private finishServe(serve: Serve, error: number) {
    serve.isDone = true;
    const grade = getGrade(error, 0, this.gradeWindow);
    const shot = this.planShot(serve.skill, this.world.ball.position, { ...serve, error, grade });
    this.spend(STAMINA_CONFIG.hit.serve * (0.4 + 0.6 * serve.power));
    this.report(serve.skill, grade, error);
    this.world.hitBall({ actor: this.player, by: serve.by, kind: "serve", shot, power: serve.power, grade });
  }

  private report({ label }: Pick<Skill, "label">, result: Timing["result"], error: number | null, reason?: MissReason, note?: string) {
    this.timing = { id: ++lastTimingId, label, result, error, reason, note };
  }

  /** Luật hoặc tình huống không cho: báo lý do mà không vung tay. */
  private refuse(skill: Skill, note: string) {
    this.report(skill, "miss", null, "blocked", note);
    this.onCue?.("blocked");
  }
}
