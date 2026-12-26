import type { Vector3 } from "three";
import { FIXED_STEP } from "@/features/ball/ball-simulation";
import { DIVE } from "@/features/gameplay/action-rules";
import { SPEEDS } from "@/features/gameplay/actor-motion";
import { MAX_JUMP_DRIFT } from "@/features/gameplay/player-control";
import { POWER_CONFIG } from "@/features/gameplay/power";
import type { Skill } from "@/features/gameplay/skills";
import type { Athlete } from "./athlete";
import type { BotTraits } from "./bot-levels";
import { getPeakDelay } from "./bot-planning";
import type { Lane } from "./finishing";
import type { Spot } from "./formation";

/** Việc đang làm. `flight` là đường bóng mà việc này được tính cho; bóng đổi hướng thì việc hết hiệu lực. */
export type Job =
  | { kind: "go"; spot: Spot }
  | {
      kind: "play"; flight: number; skill: Skill; spot: Spot; aim: Spot; power: number; contactAt: number; releaseAt: number;
      /** Đỡ bằng phản xạ: đứng nguyên chỗ đưa tay ra, không ai được chen vào nhận bóng thay. */
      isReflex?: boolean;
    }
  | {
      kind: "spike"; flight: number; skill: Skill; contact: Vector3; aim: Spot; power: number;
      /** Chỗ thân người phải ở lúc tay chạm bóng, và chỗ lùi ra đứng chờ lấy đà. */
      target: Spot; start: Spot;
      jumpAt: number; releaseAt: number;
      /** Đã bắt đầu chạy đà: từ đây không đổi người đập nữa. */
      isRunning: boolean;
      /** Đã nhìn tay chắn và chốt hướng đập. */
      isAimed: boolean;
      /** Những hướng đập đã chạy thử để chọn; null khi người này không đọc đường bóng. */
      lanes: Lane[] | null;
      /**
       * Bài chuyền nhanh: chạy đà theo đường chuyền đã hẹn, khi chuyền hai còn chưa chạm bóng. `flight` lúc này là
       * đường bóng bước một; bóng rời tay chuyền hai thì đội đổi sang việc đập theo đường bóng thật.
       */
      isEarly: boolean;
    }
  | { kind: "block"; spot: Spot; aim: Spot; jumpAt: number }
  | { kind: "serve"; skill: Skill; aim: Spot; power: number; pressAt: number; error: number };

/** Còn cách chừng này thì chậm dần để dừng đúng chỗ. */
const BRAKE_DISTANCE = 0.55;
const ARRIVED = 0.1;
/** Tốc độ chạy trung bình khi ước lượng còn kịp tới bóng không, m/s. */
const RUN_SPEED = 4.2;
const DIVE_WINDOW = 0.45;
/** Còn xa hơn mức này, và chạy thường thì tới nơi không dư nổi chừng `SPRINT_SPARE` giây, thì chạy nước rút. */
const SPRINT_FROM = 1.2;
const SPRINT_SPARE = 0.35;
/** Thể lực còn dưới mức này thì thôi chạy nước rút. */
const SPRINT_RESERVE = 0.3;
/** Còn cách chỗ đứng đánh bóng dưới mức này thì coi như đã tới, bắt đầu lấy lực được. */
const ARRIVED_TO_CHARGE = 0.3;
/** Tốc độ đi lại trong lúc giữ chuột lấy lực, m/s: lấy mức của hướng chậm nhất (giật lùi) cho chắc. */
const CHARGING_SPEED = 1.65;
/** Còn chừng này giây là phải bấm, dù chưa tới nơi. */
const LAST_PRESS = 0.12;
/** Bắt đầu chạy đà sớm hơn mức vừa khít chừng này giây; tới sớm thì chạy chậm lại chứ không đứng chờ dưới bóng. */
const RUN_UP_MARGIN = 0.1;
/** Lùi ra chỗ lấy đà rồi quay lại mất thêm chừng này giây để hãm và đổi hướng. */
const BACK_OFF_MARGIN = 0.45;
/** Đi tìm chỗ đứng thì giữ khoảng cách với đồng đội, hơi lệch chỗ cũng không sao. */
const ELBOW_ROOM = 0.95;

/** Đôi tay của máy: nhận việc từ đội rồi bấm nút, giữ và thả chuột như một người chơi. */
export class BotAthlete {
  job: Job | null = null;
  /** Đường bóng mà người này đã vung tay rồi, trúng hay trượt cũng không thử lại. */
  triedFlight = -1;

  constructor(readonly athlete: Athlete, private readonly traits: BotTraits, private readonly team: readonly Athlete[]) {}

  get isHuman() {
    return this.athlete.isHuman;
  }

  /** Tốc độ chạy so với mức trung bình, theo trình độ, chỉ số và độ mệt. */
  get pace() {
    return this.traits.pace * this.athlete.control.agility;
  }

  /** Còn đủ sức để chạy nước rút: máy giữ lại một phần thể lực cho những pha sau chứ không chạy tới kiệt sức. */
  get canRush() {
    const { stamina } = this.athlete.control;
    return !stamina.isExhausted && stamina.value > SPRINT_RESERVE;
  }

  assign(job: Job) {
    if (this.job && this.job.kind !== "go" && this.job !== job) this.dropCharge();
    this.job = job;
  }

  stop() {
    this.dropCharge();
    this.job = null;
    this.athlete.motion.run(0, 0);
  }

  private dropCharge() {
    const { control } = this.athlete;
    if (control.charge && !control.isServing) control.dropCharge();
    control.key = null;
  }

  update(now: number, flight: number) {
    const { job } = this;
    this.athlete.control.isRushing = false;
    if (!job) return;
    if ("flight" in job && job.flight !== flight) return this.stop();
    switch (job.kind) {
      case "go": return this.moveTo(job.spot, this.getElbowRoom());
      case "play": return this.play(job, now);
      case "spike": return this.spike(job, now);
      case "block": return this.block(job, now);
      case "serve": return this.serve(job, now);
    }
  }

  /** Hướng và lực né đồng đội đang đứng quá gần. */
  private getElbowRoom(): Spot {
    const { order, motion: { placement } } = this.athlete;
    const push = { x: 0, z: 0 };
    for (const mate of this.team) {
      if (mate === this.athlete) continue;
      const [dx, dz] = [placement.x - mate.motion.placement.x, placement.z - mate.motion.placement.z];
      const distance = Math.hypot(dx, dz);
      if (distance >= ELBOW_ROOM) continue;
      const force = 1.6 * (1 - distance / ELBOW_ROOM);
      // Đứng trùng khít thì không có hướng nào để tránh, nên tách theo số thứ tự.
      const [awayX, awayZ] = distance > 0.01 ? [dx / distance, dz / distance] : [0, Math.sign(order - mate.order)];
      push.x += awayX * force;
      push.z += awayZ * force;
    }
    return push;
  }

  /** `isUrgent`: chạy nước rút nếu còn sức, như người chơi giữ phím chạy nhanh. */
  moveTo({ x, z }: Spot, push?: Spot, isUrgent = false) {
    const { motion, control } = this.athlete;
    const [dx, dz] = [x - motion.placement.x, z - motion.placement.z];
    const distance = Math.hypot(dx, dz);
    const urge = distance < ARRIVED ? 0 : Math.min(1, distance / BRAKE_DISTANCE) / distance;
    const [vx, vz] = [dx * urge + (push?.x ?? 0), dz * urge + (push?.z ?? 0)];
    if (Math.hypot(vx, vz) < 0.05) return motion.run(0, 0);
    control.isRushing = isUrgent && this.canRush && control.canSprint;
    motion.run(vx, vz, control.isRushing ? "sprint" : control.gait, this.pace * control.paceScale);
  }

  private finishTry(flight: number) {
    this.triedFlight = flight;
    this.job = null;
    this.athlete.control.key = null;
    this.athlete.motion.run(0, 0);
  }

  private play(job: Extract<Job, { kind: "play" }>, now: number) {
    const { control, motion: { placement } } = this.athlete;
    // Chạy thường mà không kịp tới thì chạy nước rút.
    const gap = Math.hypot(job.spot.x - placement.x, job.spot.z - placement.z);
    this.moveTo(job.spot, undefined, gap > SPRINT_FROM && gap / (RUN_SPEED * this.pace) > job.releaseAt - now - SPRINT_SPARE);
    control.aim = job.aim;
    if (this.dive(job, now)) return this.finishTry(job.flight);
    control.key = job.skill.key;
    if (!control.charge) {
      // Lấy lực thì chân chậm hẳn. Quãng còn lại mà đi chậm vẫn kịp thì mới bấm; chưa kịp thì chạy tiếp, bóng đi ngắn
      // hơn một chút còn hơn không tới. Sát giờ thì đằng nào cũng phải bấm mới vung tay được.
      const left = job.releaseAt - now;
      const canWalkIt = Math.hypot(job.spot.x - placement.x, job.spot.z - placement.z) <= ARRIVED_TO_CHARGE + CHARGING_SPEED * this.pace * left;
      if (left <= job.power * POWER_CONFIG.chargeSeconds.ground && (canWalkIt || left <= LAST_PRESS)) control.press(job.skill.button);
    }
    if (now < job.releaseAt) return;
    control.release(job.skill.button);
    this.finishTry(job.flight);
  }

  /** Chạy không kịp tới chỗ đứng đỡ thì lao người, thả chuột đúng lúc cú lao với tới bóng. */
  private dive({ spot, contactAt, skill }: Extract<Job, { kind: "play" }>, now: number) {
    const remaining = contactAt - now;
    if (skill.kind === "set" || remaining > DIVE_WINDOW) return false;
    const { control, motion: { placement } } = this.athlete;
    const gap = Math.hypot(spot.x - placement.x, spot.z - placement.z) - Math.max(0, remaining) * RUN_SPEED * this.pace;
    if (gap < skill.reach * 0.9) return false;
    control.key = DIVE.key;
    const found = control.probe(control.tune(DIVE));
    if (!found || typeof found === "string" || found.error < -0.04) return false;
    if (!control.charge) control.press(DIVE.button);
    control.charge!.key = DIVE.key;
    control.release(DIVE.button);
    return true;
  }

  /**
   * Chạy đà rồi nhảy sao cho ở đỉnh cú nhảy thân người tới đúng `target`. Đà nhảy mang người đi tiếp theo vận tốc lúc
   * giậm nhảy, nên mỗi nhịp tính lại tốc độ cần chạy từ chỗ đang đứng: tới sớm thì chậm lại, trễ thì chạy hết sức.
   */
  private spike(job: Extract<Job, { kind: "spike" }>, now: number) {
    const { control, motion } = this.athlete;
    control.aim = job.aim;
    if (!control.isJumping) {
      if (now >= job.jumpAt) {
        control.startJump();
        if (!control.isJumping) this.finishTry(job.flight);
        return;
      }
      const [dx, dz] = [job.target.x - motion.placement.x, job.target.z - motion.placement.z];
      const distance = Math.hypot(dx, dz);
      const [remaining, peak] = [job.jumpAt - now, getPeakDelay(control.airSeconds)];
      const { forward, backward, side } = SPEEDS.run;
      const top = distance < 0.01 ? forward : Math.hypot((dx / distance) * (dx < 0 ? forward : backward), (dz / distance) * side) * this.pace;
      const carry = MAX_JUMP_DRIFT * peak;
      if (!job.isRunning) {
        const need = Math.max(0, distance - carry) / top;
        // Còn đủ giờ lùi ra tận chỗ lấy đà rồi chạy vào thì lùi; không thì đứng yên chờ, tới giờ là chạy thẳng vào.
        const { start } = job;
        const there = Math.hypot(start.x - motion.placement.x, start.z - motion.placement.z);
        const back = Math.max(0, Math.hypot(start.x - job.target.x, start.z - job.target.z) - carry);
        if (there < 0.3 ? remaining > need + RUN_UP_MARGIN : remaining > (there + back) / top + BACK_OFF_MARGIN) return this.moveTo(start);
        if (remaining > need + RUN_UP_MARGIN) return motion.run(0, 0);
        job.isRunning = true;
      }
      // Tốc độ để tới chỗ giậm nhảy đúng lúc; chậm hơn đà nhảy tối đa thì cú nhảy cũng mang người đi ngắn lại.
      let speed = (distance - carry) / Math.max(remaining, FIXED_STEP);
      if (speed < MAX_JUMP_DRIFT) speed = distance / (remaining + peak);
      if (distance < 0.01 || speed <= 0.05) return motion.run(0, 0);
      const share = Math.min(1, speed / top);
      return motion.run((dx / distance) * share, (dz / distance) * share, "run", this.pace);
    }
    control.key = job.skill.key;
    if (!control.charge && now >= job.releaseAt - job.power * POWER_CONFIG.chargeSeconds.air) control.press(job.skill.button);
    if (now < job.releaseAt) return;
    control.release(job.skill.button);
    this.finishTry(job.flight);
  }

  private block(job: Extract<Job, { kind: "block" }>, now: number) {
    const { control } = this.athlete;
    if (now < job.jumpAt) return this.moveTo(job.spot);
    control.aim = job.aim;
    control.key = null;
    if (!control.isJumping) control.startJump();
    if (control.isJumping) control.press("secondary");
    this.job = null;
  }

  private serve(job: Extract<Job, { kind: "serve" }>, now: number) {
    const { control } = this.athlete;
    control.aim = job.aim;
    if (control.isServing) {
      control.key = null;
      if (control.serveHitAt === null || now < control.serveHitAt + job.error - FIXED_STEP) return;
      control.press("primary");
      this.job = null;
      return;
    }
    if (now < job.pressAt || !this.athlete.isHeldBy()) return;
    control.key = job.skill.key;
    if (!control.charge) control.press("primary");
    else if (control.charge.power >= job.power) control.release("primary");
  }
}
