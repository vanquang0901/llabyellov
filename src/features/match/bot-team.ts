import type { Vector3 } from "three";
import { COURT } from "@/features/arena/dimensions";
import type { AttributeId } from "@/features/gameplay/attributes";
import { AIR_SECONDS } from "@/features/gameplay/player-control";
import { POWER_CONFIG } from "@/features/gameplay/power";
import { findSkill, type Skill } from "@/features/gameplay/skills";
import { getNeededPower } from "@/features/gameplay/targeting";
import type { Athlete } from "./athlete";
import { BotAthlete, type Job } from "./bot-athlete";
import {
  aimSet, findDescent, findStand, getPeakDelay, getRunSeconds, getServeReach, getSpikeHeight, HIGH_SET, PASS, planApproach, ROLL_SHOT, SET, SPIKE, TIP, type Stand,
} from "./bot-planning";
import { BOT_LEVELS, type BotLevel, type BotTraits } from "./bot-levels";
import { getAttackLane, getDefenceSpot, isFrontRow, SETTER_SPOT, type Spot } from "./formation";
import type { Flight, MatchWorld, Phase } from "./match-world";
import { getOpponent, type TeamId } from "./sides";

/** Cứ ngần này giây lại xem ai đang gần bóng nhất. */
const THINK_SECONDS = 0.1;
/** Đồng đội chuyền thì đoán trước được, nên phản xạ nhanh hơn hẳn so với bóng đối phương. */
const TEAM_REACTION = 0.4;
/** Hai người chắn đứng cạnh nhau, tay liền tay nhưng vai không chạm. */
const BLOCK_GAP = 0.8;
/** Đội sáu người có cả ba người hàng trước kịp tới thì lập chắn ba; ít người hơn thì phải chừa người đỡ. */
const MAX_BLOCKERS = { 2: 1, 3: 1, 4: 2, 6: 3 } as const;
/** Người đang nhận bóng được ưu tiên giữ việc, để hai người không nhường qua nhường lại. */
const KEEP = 0.2;
/** Bóng ở giữa người chơi và máy thì nhường người chơi. */
const HUMAN_COURTESY = 0.3;
const SETTER_BONUS = 0.7;
/** Trễ hơn mức này thì có lao người cũng không tới. */
const HOPELESS = -0.55;
/** Bóng đập từ xa lưới hơn mức này thì khỏi chắn. */
const BLOCK_DEPTH = 3.6;
const SPIKE_FLIGHT_SPEED = 20;
/** Bóng qua lưới cách tay chắn hơn mức này thì lọt. */
const BLOCK_WIDTH = 0.75;
/** Từ lúc bấm nhảy tới lúc nhìn thấy tay chắn, vẫn còn kịp đổi hướng vung. */
const LOOK_SECONDS = 0.3;

const SWING_SECONDS = 0.1;
/** Đồng hồ phát bóng còn ít hơn chừng này thì máy phát ngay và chỉ lấy ít lực, kẻo hết giờ khi còn cầm bóng. */
const SERVE_SPARE_SECONDS = 1.2;
const HURRIED_SERVE_POWER = 0.3;
/** Đang lấy lực thì mỗi giây chạy hụt mất ngần này giây. */
const CHARGE_SLOWDOWN = 0.45;
const FREE_BALL_DEPTHS = [6.6, 4.6, 2.8];

const TARGETS: readonly Spot[] = [
  { x: -8, z: 3.4 }, { x: -8, z: -3.4 }, { x: -8.2, z: 0 }, { x: -6.6, z: 2 }, { x: -6.6, z: -2 }, { x: -5.2, z: 3.8 }, { x: -5.2, z: -3.8 },
];

/** Chỉ số quyết định người này canh nhịp đều tay tới đâu ở từng việc. */
const STEADINESS = { receive: "defense", set: "technique", attack: "power", serve: "accuracy" } as const satisfies Record<string, AttributeId>;

/** `hitter` là người được chuyền cho, chỉ có khi đây là đường chuyền hai. */
type Play = { stand: Stand; aim: Spot; power: number; slip: "receive" | "set"; hitter?: BotAthlete };
type Option = { bot: BotAthlete; job: Job | null; slack: number; score: number; hitter?: BotAthlete };

/**
 * Bộ não của một đội: mỗi khi bóng đổi hướng thì phân công ai chạm bóng, ai yểm
 * trợ, ai chắn. Người chơi trong đội cũng được phân công như mọi người, chỉ khác
 * là máy không điều khiển họ mà nhường bóng và báo "Bóng của bạn".
 */
export class BotTeam {
  readonly bots: BotAthlete[];
  /** Người chơi đang được nhường bóng. */
  calledHuman: Athlete | null = null;
  /** Người chơi đã tự đi lại trong lúc về đội hình thì máy thôi dẫn đường. */
  isHumanGuided = true;

  private readonly traits: BotTraits;
  private phase: Phase | null = null;
  /** Lúc giai đoạn hiện tại bắt đầu, để nhận ra cả khi cùng một giai đoạn được bắt đầu lại. */
  private phaseAt = -1;
  private seenFlight = -1;
  private planAt = 0;
  private leaves = false;
  private blockFlight = -1;
  /** Người mà chuyền hai vừa chuyền cho. */
  private hitter: BotAthlete | null = null;

  constructor(
    private readonly world: MatchWorld,
    readonly team: TeamId,
    level: BotLevel,
    private readonly random: () => number,
  ) {
    this.traits = BOT_LEVELS[level];
    this.bots = world.teams[team].map((athlete) => new BotAthlete(athlete, this.traits, world.teams[team]));
  }

  /** Số ngẫu nhiên phân bố chuẩn, độ lệch chuẩn bằng 1. */
  private noise() {
    return Math.sqrt(-2 * Math.log(1 - this.random())) * Math.cos(2 * Math.PI * this.random());
  }

  private blur({ x, z }: Spot, scale = 1): Spot {
    return { x: x + this.noise() * this.traits.aim * scale, z: z + this.noise() * this.traits.aim * scale };
  }

  /** Người giỏi mặt nào thì canh giờ ở mặt đó đều tay hơn. */
  private slip({ athlete }: BotAthlete, task: keyof typeof STEADINESS) {
    return this.noise() * this.traits.timing * (1.4 - 0.7 * athlete.member.attributes[STEADINESS[task]]);
  }

  /** Người chơi rời `old` sang `next`: máy nhận lại người cũ ngay trong pha bóng. */
  swapHuman(old: Athlete, next: Athlete, now: number) {
    this.calledHuman = null;
    this.isHumanGuided = true;
    this.bots.find(({ athlete }) => athlete === next)?.stop();
    const left = this.bots.find(({ athlete }) => athlete === old);
    if (left) left.job = null;
    if (left && this.phase === "serving") {
      if (old === this.world.server) this.planServe(left, now);
      // Đang chờ quả phát thì không ai phân công lại cho tới lúc bóng bay, nên phải đưa người này về chỗ ngay.
      else left.assign({ kind: "go", spot: this.world.getSetupSpot(old) });
    }
    this.planAt = now;
  }

  think() {
    const { world } = this;
    const { now, phase, flight } = world;
    // Khớp lại tỉ số qua mạng có thể bắt đầu lại đúng giai đoạn đang chạy, với người phát khác và chỗ đứng khác.
    if (phase !== this.phase || world.phaseAt !== this.phaseAt) {
      this.phase = phase;
      this.phaseAt = world.phaseAt;
      this.startPhase(now);
    }
    if (phase === "setup") this.lineUp();
    if (phase === "rally" && flight) {
      if (flight.id !== this.seenFlight) this.notice(flight, now);
      else if (now >= this.planAt) this.plan(flight, now);
    }
    for (const bot of this.bots) {
      this.aimInAir(bot, now);
      if (!bot.isHuman || (phase === "setup" && this.isHumanGuided)) bot.update(now, flight?.id ?? -1);
    }
  }

  private startPhase(now: number) {
    const { world } = this;
    this.calledHuman = null;
    this.hitter = null;
    this.isHumanGuided = true;
    // Chỉ xoá việc máy giao, không đụng tới nút người chơi đang giữ.
    for (const bot of this.bots) if (bot.isHuman) bot.job = null;
    if (this.phase === "rally") return;
    for (const bot of this.bots) {
      if (!bot.isHuman) bot.stop();
      else if (this.phase === "serving") bot.athlete.motion.run(0, 0);
    }
    const server = this.bots.find(({ athlete }) => athlete === world.server);
    if (this.phase === "serving" && server && !server.isHuman) this.planServe(server, now);
  }

  private lineUp() {
    for (const bot of this.bots) {
      if (bot.job?.kind === "go" || (bot.isHuman && !this.isHumanGuided)) continue;
      if (bot.athlete.control.freeAt <= this.world.now) bot.assign({ kind: "go", spot: this.world.getSetupSpot(bot.athlete) });
    }
  }

  private planServe(bot: BotAthlete, now: number) {
    const { serves } = this.traits;
    const skill = findSkill("holding", "primary", serves[Math.floor(this.random() * serves.length)])!;
    const { x, z } = bot.athlete.motion.placement;
    const aim = this.blur({ x: -5.5 - this.random() * 2.2, z: (this.random() - 0.5) * 6 }, 0.8);
    // Cú phát nhảy còn chạy đà vài mét rồi mới chạm bóng.
    let power = this.getPower(bot, skill, { x: x + getServeReach(skill).x, z }, aim);
    let pressAt = now + 0.7 + this.random() * 0.8;
    // Nhận bóng từ tay người chơi khi đồng hồ sắp hết: không kịp chờ và lấy lực như thường lệ.
    const { serveRemaining } = this.world;
    if (serveRemaining !== null) {
      pressAt = Math.min(pressAt, now + Math.max(0, serveRemaining - SERVE_SPARE_SECONDS));
      if (serveRemaining < SERVE_SPARE_SECONDS) power = Math.min(power, HURRIED_SERVE_POWER);
    }
    bot.assign({ kind: "serve", skill, aim, power, pressAt, error: this.slip(bot, "serve") });
  }

  // ───── Bóng trong cuộc ─────

  private notice(flight: Flight, now: number) {
    const isOurs = flight.hitter?.team === this.team && flight.kind !== "rebound";
    this.seenFlight = flight.id;
    // Cả đội càng mệt thì càng chậm nhận ra đường bóng.
    const reflexes = this.bots.reduce((sum, { athlete }) => sum + athlete.control.reflexes, 0) / this.bots.length;
    this.planAt = now + (this.traits.reaction / reflexes) * (isOurs ? TEAM_REACTION : 0.85 + 0.3 * this.random());
    this.calledHuman = null;
    this.leaves = this.judgeOut(flight);
  }

  /** Bóng đối phương đánh ra ngoài thì để yên cho nó rơi. */
  private judgeOut({ landing }: Flight) {
    if (this.world.rally.team === this.team || !landing) return false;
    const { x, z } = landing.point;
    const outside = Math.max(Math.abs(x) - COURT.length / 2, Math.abs(z) - COURT.width / 2);
    return outside + this.noise() * this.traits.judgement > 0.12;
  }

  private plan(flight: Flight, now: number) {
    this.planAt = now + THINK_SECONDS;
    const { rally } = this.world;
    const isOurs = rally.team === this.team;
    const canPlay = !isOurs || rally.canPlayAgain;
    if (flight.owner === this.team && canPlay && !this.leaves) this.organise(flight, now, isOurs ? rally.touches + 1 : 1);
    else this.defend(flight, now);
  }

  private organise(flight: Flight, now: number, touch: number) {
    const path = this.world.getPath(this.team);
    const { rally } = this.world;
    const lastTouch = rally.team === this.team ? rally.athlete : null;
    // Người đập đã rời đất thì không ai được chen vào nữa.
    const flying = this.bots.find(({ job, athlete }) => job?.kind === "spike" && job.flight === flight.id && athlete.control.isJumping);
    let best: Option | null = flying ? { bot: flying, job: null, slack: 0, score: Infinity } : null;
    for (const bot of flying ? [] : this.bots) {
      if (bot.athlete.order === lastTouch || bot.triedFlight === flight.id) continue;
      const option = this.consider(bot, touch, path, flight, now);
      if (option && option.slack > HOPELESS && (!best || option.score > best.score)) best = option;
    }
    this.calledHuman = best?.bot.isHuman ? best.bot.athlete : null;
    if (best?.bot.isHuman && best.hitter) this.hitter = best.hitter;
    for (const bot of this.bots) {
      if (bot.isHuman) continue;
      if (bot === best?.bot) {
        // Giữ nguyên kế hoạch cũ, nếu không máy sẽ được gieo lại độ lệch sau mỗi lần nghĩ.
        if (!isBusyWith(bot.job, flight) && best.job) {
          bot.assign(best.job);
          if (best.hitter) this.hitter = best.hitter;
        }
      } else if (!bot.athlete.control.isJumping) bot.assign({ kind: "go", spot: this.getSupportSpot(bot, touch) });
    }
  }

  /** Người này chạm bóng thì kịp hay không, và làm gì với quả bóng đó. */
  private consider(bot: BotAthlete, touch: number, path: Vector3[], flight: Flight, now: number): Option | null {
    const { athlete } = bot;
    const busy = Math.max(0, athlete.control.freeAt - now);
    const bonus = (isBusyWith(bot.job, flight) || this.calledHuman === athlete ? KEEP : 0) + (bot.isHuman ? HUMAN_COURTESY : 0);
    if (touch === 3) {
      const attack = this.considerAttack(bot, path, flight, now, busy);
      if (attack) return { ...attack, score: attack.score + bonus };
    }
    const getSlack = ({ stand, power }: Play) => {
      // Lúc lấy lực thì chạy chậm lại, nên cú đánh càng xa càng phải tới sớm.
      const slowdown = getRunSeconds(athlete.motion.placement, stand.spot, bot.pace) > 0 ? CHARGE_SLOWDOWN * power * POWER_CONFIG.chargeSeconds.ground : 0;
      return stand.at - SWING_SECONDS - now - busy - slowdown - getRunSeconds(athlete.motion.placement, stand.spot, bot.pace);
    };
    const play = touch === 1 ? this.planPass(bot, path, now)
      : (touch === 2 && this.planSet(bot, path, now)) || this.planFreeBall(bot, path, now, getSlack);
    if (!play) return null;
    const { stand, aim, power, slip, hitter } = play;
    const slack = getSlack(play);
    const isSetter = athlete.member.role === "setter" && this.world.size > 2;
    const duty = isSetter ? (touch === 2 ? SETTER_BONUS : touch === 1 ? -SETTER_BONUS / 2 : 0) : 0;
    return {
      bot, slack, hitter,
      // Đã dư thời gian thì đứng gần hơn nữa cũng không lợi thêm bao nhiêu.
      score: Math.min(slack, 0.3) * (slack < 0 ? 3 : 1) + Math.min(slack, 1.5) * 0.2 + (slack > 0 ? duty : 0) + bonus,
      job: {
        kind: "play", flight: flight.id, skill: stand.skill, spot: stand.spot, aim, power,
        contactAt: stand.at, releaseAt: stand.at - SWING_SECONDS + this.slip(bot, slip),
      },
    };
  }

  private planPass(bot: BotAthlete, path: Vector3[], now: number): Play | null {
    const aim = this.blur(this.getPassTarget(bot.athlete), 0.5);
    const stand = findStand(bot.athlete.control.tune(PASS), path, now, aim);
    return stand && { stand, aim, power: this.getPower(bot, PASS, stand.point, aim), slip: "receive" };
  }

  /** Lực để bóng tới đúng `aim`; những cú luôn tới đúng chỗ thì đánh mạnh theo trình độ. */
  private getPower({ athlete }: BotAthlete, skill: Skill, from: Spot, aim: Spot) {
    return getNeededPower(athlete.control.tune(skill), from, aim) ?? this.traits.power;
  }

  /** Bước một đưa tới chỗ người sẽ chuyền hai. */
  private getPassTarget({ order, member }: Athlete): Spot {
    if (this.world.size === 2) return { x: 2.4, z: this.world.teams[this.team][1 - order].motion.placement.z * 0.5 };
    return member.role === "setter" ? { x: 2.4, z: 0.8 } : SETTER_SPOT;
  }

  private planSet(bot: BotAthlete, path: Vector3[], now: number): Play | null {
    const hitter = this.chooseHitter(bot);
    if (!hitter) return null;
    const { size } = this.world;
    const lane = size === 2 ? hitter.athlete.motion.placement.z * 0.9 : getAttackLane(hitter.athlete.station, size);
    const hit = { x: 1.2, z: lane };
    for (const skill of [HIGH_SET, SET, PASS]) {
      const stand = findStand(skill, path, now, hit);
      if (!stand) continue;
      const { aim, power } = aimSet(skill, stand.point, hit, getSpikeHeight(hitter.athlete.control.airSeconds));
      return { stand, aim: this.blurAlongNet(aim), power, slip: "set", hitter };
    }
    return null;
  }

  private blurAlongNet(aim: Spot): Spot {
    const { x, z } = this.blur(aim, 0.35);
    return { x: Math.max(0.5, x), z };
  }

  private chooseHitter(setter: BotAthlete): BotAthlete | null {
    const { size } = this.world;
    if (this.hitter && this.hitter !== setter && setter.job?.kind === "play") return this.hitter;
    let [best, bestScore]: [BotAthlete | null, number] = [null, -Infinity];
    for (const bot of this.bots) {
      const { athlete } = bot;
      if (bot === setter || !isFrontRow(athlete.slot, size)) continue;
      const score = athlete.member.attributes.power + this.random() * 0.8 + (bot.isHuman ? 0.35 : 0) - (athlete.member.role === "setter" ? 0.5 : 0);
      if (score > bestScore) [best, bestScore] = [bot, score];
    }
    return best;
  }

  /** Không ai đập được thì đưa bóng sang, càng sâu càng tốt trong lúc còn kịp lấy lực. */
  private planFreeBall(bot: BotAthlete, path: Vector3[], now: number, getSlack: (play: Play) => number): Play | null {
    const z = (this.random() - 0.5) * 5;
    let play: Play | null = null;
    for (const depth of FREE_BALL_DEPTHS) {
      const aim = this.blur({ x: -depth, z }, 0.6);
      const stand = findStand(SET, path, now, aim) ?? findStand(PASS, path, now, aim);
      if (!stand) continue;
      play = { stand, aim, power: this.getPower(bot, stand.skill, stand.point, aim), slip: "receive" };
      if (getSlack(play) > 0) break;
    }
    return play;
  }

  private considerAttack(bot: BotAthlete, path: Vector3[], flight: Flight, now: number, busy: number): Option | null {
    const { athlete } = bot;
    if (!isFrontRow(athlete.slot, this.world.size)) return null;
    const approach = planApproach(path, now, now + busy, athlete.motion.placement, bot.pace, athlete.control.airSeconds);
    if (!approach || approach.slack < -0.12) return null;
    const { contact, slack, ...run } = approach;
    const { skill, aim } = this.pickAttack(contact.point);
    return {
      bot, slack,
      score: 0.6 + Math.min(slack, 0.4) + (this.hitter === bot ? 0.6 : 0) + athlete.member.attributes.power * 0.2,
      job: {
        kind: "spike", flight: flight.id, ...run, contact: contact.point, skill, aim, power: this.getPower(bot, skill, contact.point, aim),
        releaseAt: contact.at - SWING_SECONDS + this.slip(bot, "attack"), isAimed: false,
      },
    };
  }

  /** Đã ở trên không: liếc xem tay chắn đứng đâu rồi đổi hướng vào khoảng trống. */
  private aimInAir(bot: BotAthlete, now: number) {
    const { job, athlete } = bot;
    if (job?.kind !== "spike" || job.isAimed || !athlete.control.isJumping || now < job.jumpAt + LOOK_SECONDS) return;
    const { skill, aim } = this.pickAttack(job.contact);
    Object.assign(job, { skill, aim, power: this.getPower(bot, skill, job.contact, aim), isAimed: true });
  }

  /** Nhắm vào chỗ xa người đỡ nhất. Tay chắn che kín thì bỏ nhỏ hoặc đánh xoáy vòng qua đầu. */
  private pickAttack(from: Vector3) {
    const opponents = this.world.teams[getOpponent(this.team)];
    const defenders = opponents.map(({ motion: { placement } }) => ({ x: -placement.x, z: -placement.z }));
    const hands = opponents.filter(({ control }) => control.isJumping).map(({ motion: { placement } }) => -placement.z);
    const seesGap = this.random() < this.traits.vision;
    const tip = () => ({ skill: TIP, aim: this.blur({ x: -2.8, z: from.z * 0.5 }, 0.5) });
    if (seesGap && this.random() < 0.08) return tip();
    let [best, bestScore, isCovered] = [TARGETS[0], -Infinity, false];
    for (const target of TARGETS) {
      const gap = Math.min(...defenders.map(({ x, z }) => Math.hypot(target.x - x, target.z - z)));
      const crossing = from.z + ((target.z - from.z) * from.x) / (from.x - target.x);
      const isBlocked = hands.some((z) => Math.abs(z - crossing) < BLOCK_WIDTH);
      const score = (seesGap ? gap - (isBlocked ? 6 : 0) : 0) + this.random() * 2;
      if (score > bestScore) [best, bestScore, isCovered] = [target, score, seesGap && isBlocked];
    }
    if (isCovered && this.random() < 0.5) return tip();
    return { skill: isCovered ? ROLL_SHOT : SPIKE, aim: this.blur(best) };
  }

  private getSupportSpot({ athlete }: BotAthlete, touch: number): Spot {
    const { size, ball } = this.world;
    const { slot, station, member } = athlete;
    const base = getDefenceSpot(station, size);
    if (touch === 1 && size === 2) return { x: 3, z: athlete.motion.placement.z * 0.6 };
    if (touch === 1 && member.role === "setter") return SETTER_SPOT;
    // Người tấn công lùi ra để có đà, người còn lại đứng che phía sau.
    if (touch < 3 && isFrontRow(slot, size)) return { x: 4.8, z: size === 2 ? athlete.motion.placement.z : getAttackLane(station, size) * 1.2 };
    const ballZ = this.team === 0 ? ball.position.z : -ball.position.z;
    return { x: base.x, z: base.z * 0.8 + ballZ * 0.2 };
  }

  // ───── Bóng ở sân bên kia ─────

  private defend(flight: Flight, now: number) {
    const { size, rally, ball } = this.world;
    const ballZ = this.team === 0 ? ball.position.z : -ball.position.z;
    if (rally.team !== this.team && rally.touches === 2 && this.blockFlight !== flight.id) {
      this.blockFlight = flight.id;
      this.planBlock(now);
    }
    for (const bot of this.bots) {
      if (bot.isHuman || bot.job?.kind === "block" || bot.athlete.control.isJumping) continue;
      const { x, z } = getDefenceSpot(bot.athlete.station, size);
      bot.assign({ kind: "go", spot: { x, z: z + ballZ * 0.15 } });
    }
  }

  /** Đối phương vừa chuyền hai: đoán chỗ và lúc họ đập để nhảy chắn. */
  private planBlock(now: number) {
    const { size } = this.world;
    const contact = findDescent(this.world.getPath(this.team), getSpikeHeight(AIR_SECONDS), now, -1);
    if (!contact || contact.point.x < -BLOCK_DEPTH) return;
    const { x, z } = contact.point;
    const crossesAt = contact.at - x / SPIKE_FLIGHT_SPEED;
    const near = this.bots
      .filter(({ athlete: { slot } }) => isFrontRow(slot, size))
      .sort((a, b) => Math.abs(a.athlete.motion.placement.z - z) - Math.abs(b.athlete.motion.placement.z - z))
      .slice(0, MAX_BLOCKERS[size]);
    // Người gần bóng nhất đứng giữa, những người sau ghép vào hai bên theo phía họ chạy tới.
    const places = { left: 0, right: 0 };
    const jitter = this.noise() * this.traits.timing;
    near.forEach((bot, i) => {
      if (bot.isHuman || this.random() > this.traits.block) return;
      const { placement } = bot.athlete.motion;
      const side = placement.z < z ? "right" : "left";
      const offset = i === 0 ? 0 : BLOCK_GAP * ++places[side] * (side === "left" ? 1 : -1);
      const spot = { x: 0.5, z: z * 0.92 + offset };
      const jumpAt = crossesAt - getPeakDelay(bot.athlete.control.airSeconds) + jitter;
      if (now + getRunSeconds(placement, spot, bot.pace, 0.3) > jumpAt) return;
      bot.assign({ kind: "block", spot, aim: { x: -7, z: z * 0.5 }, jumpAt });
    });
  }
}

const isBusyWith = (job: Job | null, { id }: Flight) => (job?.kind === "play" || job?.kind === "spike") && job.flight === id;
