import type { Vector3 } from "three";
import { FIXED_STEP } from "@/features/ball/ball-simulation";
import { DIVE } from "@/features/gameplay/action-rules";
import { POWER_CONFIG } from "@/features/gameplay/power";
import type { Skill } from "@/features/gameplay/skills";
import type { Athlete } from "./athlete";
import type { BotTraits } from "./bot-levels";
import type { Spot } from "./formation";

/** Việc đang làm. `flight` là đường bóng mà việc này được tính cho; bóng đổi hướng thì việc hết hiệu lực. */
export type Job =
  | { kind: "go"; spot: Spot }
  | { kind: "play"; flight: number; skill: Skill; spot: Spot; aim: Spot; power: number; contactAt: number; releaseAt: number }
  | {
      kind: "spike"; flight: number; skill: Skill; start: Spot; takeoff: Spot; contact: Vector3; aim: Spot; power: number;
      runAt: number; jumpAt: number; releaseAt: number;
      /** Đã nhìn tay chắn và chốt hướng đập. */
      isAimed: boolean;
    }
  | { kind: "block"; spot: Spot; aim: Spot; jumpAt: number }
  | { kind: "serve"; skill: Skill; aim: Spot; power: number; pressAt: number; error: number };

/** Còn cách chừng này thì chậm dần để dừng đúng chỗ. */
const BRAKE_DISTANCE = 0.55;
const ARRIVED = 0.1;
/** Tốc độ chạy trung bình khi ước lượng còn kịp tới bóng không, m/s. */
const RUN_SPEED = 4.2;
const DIVE_WINDOW = 0.45;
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

  moveTo({ x, z }: Spot, push?: Spot) {
    const { motion, control } = this.athlete;
    const [dx, dz] = [x - motion.placement.x, z - motion.placement.z];
    const distance = Math.hypot(dx, dz);
    const urge = distance < ARRIVED ? 0 : Math.min(1, distance / BRAKE_DISTANCE) / distance;
    const [vx, vz] = [dx * urge + (push?.x ?? 0), dz * urge + (push?.z ?? 0)];
    if (Math.hypot(vx, vz) < 0.05) return motion.run(0, 0);
    motion.run(vx, vz, control.gait, this.pace * control.paceScale);
  }

  private finishTry(flight: number) {
    this.triedFlight = flight;
    this.job = null;
    this.athlete.control.key = null;
    this.athlete.motion.run(0, 0);
  }

  private play(job: Extract<Job, { kind: "play" }>, now: number) {
    const { control } = this.athlete;
    this.moveTo(job.spot);
    control.aim = job.aim;
    if (this.dive(job, now)) return this.finishTry(job.flight);
    control.key = job.skill.key;
    if (!control.charge) {
      if (now >= job.releaseAt - job.power * POWER_CONFIG.chargeSeconds.ground) control.press(job.skill.button);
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

  private spike(job: Extract<Job, { kind: "spike" }>, now: number) {
    const { control, motion } = this.athlete;
    control.aim = job.aim;
    if (!control.isJumping) {
      if (now >= job.jumpAt) {
        control.startJump();
        if (!control.isJumping) this.finishTry(job.flight);
        return;
      }
      if (now < job.runAt) return this.moveTo(job.start);
      // Lấy đà hết tốc lực, không phanh lại ở chỗ giậm nhảy.
      const [dx, dz] = [job.takeoff.x - motion.placement.x, job.takeoff.z - motion.placement.z];
      const distance = Math.max(0.3, Math.hypot(dx, dz));
      return motion.run(dx / distance, dz / distance, "run", this.pace);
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
