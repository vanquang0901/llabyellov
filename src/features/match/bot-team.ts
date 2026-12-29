import { MathUtils, Vector3 } from "three";
import { COURT } from "@/features/arena/dimensions";
import type { AttributeId } from "@/features/gameplay/attributes";
import { AIR_SECONDS } from "@/features/gameplay/player-control";
import { POWER_CONFIG } from "@/features/gameplay/power";
import { findSkill, type Skill } from "@/features/gameplay/skills";
import { aimShot } from "@/features/gameplay/strike";
import { getChance, getLegalTarget, getNeededPower } from "@/features/gameplay/targeting";
import type { Athlete } from "./athlete";
import { BotAthlete, type Job } from "./bot-athlete";
import {
  aimSet, findDescent, findReflex, findStand, getApproachStart, getAttackSeconds, getPeakDelay, getRunSeconds, getServeReach, getSpikeHeight, getSpikeSpot,
  HIGH_DIG, HIGH_SET, PASS, planApproach, QUICK_SET, type Reflex, ROLL_SHOT, SET, SPIKE, TIP, type Stand,
} from "./bot-planning";
import { BOT_LEVELS, type BotLevel, type BotTraits } from "./bot-levels";
import { FINISH_AIMS, pickLane } from "./finishing";
import { getAttackLane, getDefenceSpot, isFrontRow, SETTER_SPOT, type Spot } from "./formation";
import type { Flight, MatchWorld, Phase } from "./match-world";
import { getOpponent, type TeamId } from "./sides";
import { assignSpots, blend, getBackupSpot, getCoverSpots, getDefenceSpots } from "./tactics";

const { clamp } = MathUtils;

/** Cứ ngần này giây lại xem ai đang gần bóng nhất. */
const THINK_SECONDS = 0.1;
/** Đồng đội chuyền thì đoán trước được, nên phản xạ nhanh hơn hẳn so với bóng đối phương. */
const TEAM_REACTION = 0.4;
/** Nhận ra hướng một cú đập mất thêm chừng này giây so với bóng thường. */
const SPIKE_READ = 0.08;
/**
 * Máy thả chuột trễ nhất là chừng này giây so với nhịp chuẩn. Trễ hơn nữa thì tay không kịp vung và bóng rơi ngay trước
 * mặt; canh giờ kém thì bóng đi lệch (bị chấm sớm, muộn) chứ không vung hụt hẳn một quả bóng dễ.
 */
const MAX_LATE_SLIP = 0.045;
/** Hai người chắn đứng cạnh nhau, tay liền tay nhưng vai không chạm. */
const BLOCK_GAP = 0.8;
/** Đội sáu người có cả ba người hàng trước kịp tới thì lập chắn ba; ít người hơn thì phải chừa người đỡ. */
const MAX_BLOCKERS = { 2: 1, 3: 1, 4: 2, 6: 3 } as const;
/** Người đang nhận bóng được ưu tiên giữ việc, để hai người không nhường qua nhường lại. */
const KEEP = 0.2;
/** Bóng ở giữa người chơi và máy thì nhường người chơi. */
const HUMAN_COURTESY = 0.3;
const SETTER_BONUS = 0.7;
/**
 * Đường chuyền hai rơi xuống tầm đập ở cách lưới chừng này. Sát lưới là hay nhất; người đập còn ở xa (vừa lao người
 * cứu bóng chẳng hạn) thì chuyền lùi về phía họ để họ kịp lấy đà.
 */
const SET_DEPTHS = [1.2, 2.5, 3.7];
/**
 * Đội biết đọc đường bóng thì chuyền sát lưới hơn: người đập chạm bóng càng gần lưới thì cú đập càng cắm, và càng dễ
 * tìm ra hướng vòng qua tay chắn mà bóng vẫn nhanh.
 */
const TIGHT_SET_DEPTHS = [0.9, 2.5, 3.7];
const SET_SKILLS = [HIGH_SET, SET, PASS];
/**
 * Bài chuyền nhanh, cho những cỡ đội có hàng chắn riêng (`sizes`; sân hai người thì không). Đường chuyền thấp tới mức
 * bóng chỉ vừa nhô qua tầm tay đập, nên đỉnh đường bóng phải cao hơn tầm đó ít nhất `clearance` mét, và bóng phải bay
 * lâu hơn quãng bật nhảy ít nhất `lead` giây, kẻo người đập phải rời sàn khi bóng còn chưa được chuyền. `bonus` là mức
 * chuyền hai chuộng bài này hơn một đường chuyền thường. Người đập gặp bóng khi nó mới đi nửa đường, nên đích trên sàn
 * được sát lưới hơn đường chuyền thường, tới `netGap` mét.
 */
const QUICK = { sizes: [3, 4, 6] as readonly number[], skills: [HIGH_SET, SET, QUICK_SET, PASS], clearance: 0.06, lead: 0.05, bonus: 0.5, netGap: 0.3 };
/** Mỗi mét chuyền lùi xa lưới thì cú đập kém đi chừng này điểm. */
const DEEP_SET_COST = 0.22;
/**
 * Người đập phải dư ít nhất chừng này giây so với đường chuyền thì mới chuyền cho họ. Người còn đang nằm sàn sau cú lao
 * thì chưa biết sẽ đứng dậy ở đâu, nên phải dư nhiều hơn.
 */
const HITTER_SPARE = { ready: 0, down: 0.15 };
/** Chuyền cứu: đồng đội phải dư chừng này giây để còn kịp lấy lực đưa bóng sang. */
const RESCUE_SPARE = 0.5;
/** Bóng chuyền cứu được đồng đội đỡ ở tầm này, mét. */
const RESCUE_HEIGHT = 1;
/** Chuyền cao tay phải dư chừng này giây mới chắc tay; ít hơn thì đỡ bằng tay dưới, còn lao người được. */
const SET_MARGIN = 0.1;
/** Người chơi trễ quá mức này mà vẫn chưa vung tay thì đồng đội máy đứng gần nhất vào cứu thay. */
const HUMAN_RESCUE = -0.2;
/**
 * Sân hai người: người giữ lưới đứng chờ cách lưới `x` mét, không dạt ra biên quá `maxZ`; người còn lại lùi về `deep`.
 * Đã giữ lưới thì cứ giữ, trừ khi đồng đội đang gần lưới hơn họ quá `keep` mét.
 */
const KEEPER = { x: 1.3, maxZ: 3.3, deep: 5.8, keep: 1 };
/**
 * Đỡ bằng phản xạ: cú đập đi qua tầm tay của một người đang đứng yên thì người đó khỏi cần nhận ra hướng bóng rồi mới
 * chạy, chỉ việc đưa tay ra: đệm bóng nếu bóng từ ngang hông trở xuống, đỡ cao tay nếu bóng ngang ngực, ngang đầu.
 */
const REFLEX_SKILLS = [PASS, HIGH_DIG];
/** Bóng đập từ xa lưới hơn mức này thì khỏi chắn. */
const BLOCK_DEPTH = 3.6;
const SPIKE_FLIGHT_SPEED = 20;
/** Bóng qua lưới cách tay chắn hơn mức này thì lọt. */
const BLOCK_WIDTH = 0.75;
/** Từ lúc bấm nhảy tới lúc nhìn thấy tay chắn, vẫn còn kịp đổi hướng vung. */
const LOOK_SECONDS = 0.3;

const SWING_SECONDS = 0.1;
/** Cú đập rời tay chừng này giây thì tới lưới. */
const NET_SECONDS = 0.04;
/** Đồng hồ phát bóng còn ít hơn chừng này thì máy phát ngay và chỉ lấy ít lực, kẻo hết giờ khi còn cầm bóng. */
const SERVE_SPARE_SECONDS = 1.2;
const HURRIED_SERVE_POWER = 0.3;
/** Đang lấy lực thì mỗi giây chạy hụt mất ngần này giây. */
const CHARGE_SLOWDOWN = 0.45;

/** Càng sâu càng khó cho đối phương, nhưng càng cần nhiều lực; mức cuối chỉ vừa qua lưới, dành cho lúc tới bóng quá trễ. */
const FREE_BALL_DEPTHS = [6.6, 4.6, 2.8, 1.6];

const TARGETS: readonly Spot[] = [
  { x: -8, z: 3.4 }, { x: -8, z: -3.4 }, { x: -8.2, z: 0 }, { x: -6.6, z: 2 }, { x: -6.6, z: -2 }, { x: -5.2, z: 3.8 }, { x: -5.2, z: -3.8 },
  { x: -4, z: 3.5 }, { x: -4, z: -3.5 }, { x: -6, z: 0 },
];
/** Chỗ bỏ nhỏ: ngay sau tay chắn, và hai góc gần lưới. */
const TIP_DEPTH = 2.6;
/** Người đỡ đứng xa chỗ bóng rơi hơn mức này thì coi như bỏ trống với một cú bỏ nhỏ. */
const TIP_GAP = 2.6;

/** Chỉ số quyết định người này canh nhịp đều tay tới đâu ở từng việc. */
const STEADINESS = { receive: "defense", set: "technique", attack: "power", serve: "accuracy" } as const satisfies Record<string, AttributeId>;

/**
 * `hitter` là người được chuyền cho và `hit` là chỗ họ sẽ đập, chỉ có khi đây là đường chuyền hai. `hitAt` là lúc bóng
 * tới tay họ, chỉ có ở bài chuyền nhanh: người đập phải chạy đà theo giờ đó chứ không chờ thấy bóng.
 */
type Play = { stand: Stand; aim: Spot; power: number; slip: "receive" | "set"; hitter?: BotAthlete; hit?: Spot; hitAt?: number };
type SpikeJob = Extract<Job, { kind: "spike" }>;
/** `spot` là chỗ người này sẽ chạm bóng, để đồng đội biết mà bọc lót. */
type Option = { bot: BotAthlete; job: Job | null; slack: number; score: number; spot: Spot; hitter?: BotAthlete; hit?: Spot; hitAt?: number };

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
  /** Người mà chuyền hai vừa chuyền cho, và chỗ họ sẽ đập. */
  private hitter: BotAthlete | null = null;
  private hit: Spot | null = null;
  /** Bài chuyền nhanh đã hẹn: ai chuyền, và lúc bóng tới tay người đập. Null khi đường chuyền sắp tới là chuyền thường. */
  private quick: { setter: BotAthlete; at: number } | null = null;
  /** Người đang giữ lưới ở sân hai người. */
  private keeper: BotAthlete | null = null;
  /** Chỗ đối phương sắp đập dọc theo lưới, null khi chưa đoán được. */
  private attackZ: number | null = null;
  /** Pha bóng này cả đội có tính toán như dân chuyên không; gieo một lần cho mỗi đường bóng để không đổi ý giữa chừng. */
  private isCrafty = false;
  /** Pha bóng này đội có chơi bài chuyền nhanh không. */
  private isQuick = false;
  /** Số may rủi của từng người cho đường bóng này, để việc chọn người đập không đổi qua mỗi lần nghĩ. */
  private readonly luck = new Map<BotAthlete, number>();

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
    const slip = this.noise() * this.traits.timing * (1.4 - 0.7 * athlete.member.attributes[STEADINESS[task]]);
    return task === "serve" ? slip : Math.min(slip, MAX_LATE_SLIP);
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
    this.hit = null;
    this.quick = null;
    this.keeper = null;
    this.attackZ = null;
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
    const aim = this.blur(this.pickServeTarget(), 0.8);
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

  /** Phát vào đâu: thường là ngẫu nhiên trong nửa sau sân; tính toán thì nhắm chỗ xa mọi người đỡ nhất. */
  private pickServeTarget(): Spot {
    const random = { x: -5.5 - this.random() * 2.2, z: (this.random() - 0.5) * 6 };
    if (this.random() >= this.traits.craft) return random;
    const receivers = this.world.teams[getOpponent(this.team)].map(({ motion: { placement } }) => ({ x: -placement.x, z: -placement.z }));
    let [best, bestGap] = [random, -Infinity];
    for (const x of [-5.2, -6.4, -7.6]) {
      for (const z of [-3.4, -1.7, 0, 1.7, 3.4]) {
        const gap = Math.min(...receivers.map((at) => Math.hypot(at.x - x, at.z - z))) + this.random() * 0.8;
        if (gap > bestGap) [best, bestGap] = [{ x, z }, gap];
      }
    }
    return best;
  }

  // ───── Bóng trong cuộc ─────

  private notice(flight: Flight, now: number) {
    const isOurs = flight.hitter?.team === this.team && flight.kind !== "rebound";
    this.seenFlight = flight.id;
    // Cả đội càng mệt thì càng chậm nhận ra đường bóng.
    const reflexes = this.bots.reduce((sum, { athlete }) => sum + athlete.control.reflexes, 0) / this.bots.length;
    // Cú đập đi nhanh và thấp, khó đọc hơn một đường bóng bổng: trình độ nào cũng mất thêm một nhịp mới nhận ra hướng.
    const read = flight.kind === "spike" ? SPIKE_READ : 0;
    this.planAt = now + (isOurs ? this.traits.reaction * TEAM_REACTION : this.traits.reaction * (0.85 + 0.3 * this.random()) + read) / reflexes;
    this.calledHuman = null;
    this.leaves = this.judgeOut(flight);
    this.isCrafty = this.random() < this.traits.craft;
    for (const bot of this.bots) this.luck.set(bot, this.random());
    // Cấp không biết chuyền nhanh thì không gieo số nào, để trận đấu của họ không đổi.
    const { quick } = this.traits;
    this.isQuick = quick > 0 && QUICK.sizes.includes(this.world.size) && this.random() < quick;
    if (isOurs) this.follow(flight, now);
    else this.hitter = this.hit = null;
    this.quick = null;
    if (!isOurs && flight.kind === "spike") this.digByReflex(flight, now);
  }

  /**
   * Cú đập bay thẳng vào chỗ một người đang đứng: người đó đỡ bằng phản xạ ngay, không chờ cả đội nhận ra hướng bóng.
   * Vẫn phải canh nhịp như mọi cú đỡ, và tay không thể vung sớm hơn quãng phản xạ: bóng tới nhanh hơn thế thì vung trễ.
   * Cấp càng thấp càng hay bị bất ngờ (`reflex`): lần đó không ai đưa tay, cả đội nhận ra hướng bóng rồi mới đỡ như cũ.
   */
  private digByReflex(flight: Flight, now: number) {
    const { reflex, reaction } = this.traits;
    if (reflex <= 0 || this.leaves) return;
    const path = this.world.getPath(this.team);
    let [taker, dig]: [BotAthlete | null, Reflex | null] = [null, null];
    for (const bot of this.bots) {
      const { control, motion: { placement } } = bot.athlete;
      if (bot.isHuman || control.isJumping || control.freeAt > now) continue;
      const aim = this.getPassTarget(bot.athlete);
      for (const skill of REFLEX_SKILLS) {
        const option = findReflex(control.tune(skill), path, now, placement, aim);
        // Hai người cùng với tới thì bóng là của người phải với tay ít hơn.
        if (option && (!dig || option.stretch < dig.stretch)) [taker, dig] = [bot, option];
      }
    }
    if (!taker || !dig || this.random() >= reflex) return;
    const { athlete } = taker;
    const { x, z } = athlete.motion.placement;
    const aim = this.blur(this.getPassTarget(athlete), 0.5);
    // Tay vung được sớm nhất sau đúng quãng phản xạ như với mọi đường bóng khác, càng mệt càng chậm; chỉ bớt được nhịp
    // đọc hướng cú đập và nhịp cả đội phân việc.
    const earliest = now + (reaction * (0.85 + 0.3 * this.random())) / athlete.control.reflexes;
    taker.assign({
      kind: "play", flight: flight.id, skill: dig.skill, spot: { x, z }, aim, power: this.getPower(taker, dig.skill, { x, z }, aim),
      contactAt: dig.contactAt, releaseAt: Math.max(earliest, dig.releaseAt + this.slip(taker, "receive")), isReflex: true,
    });
  }

  /**
   * Đường chuyền nhanh vừa rời tay chuyền hai: người đã chạy đà trước chỉnh lại theo đường bóng thật ngay, không phải
   * chờ nhận ra bóng như mọi khi. Đường chuyền hỏng tới mức không đập được thì bỏ, để cả đội tính lại.
   */
  private follow(flight: Flight, now: number) {
    const bot = this.bots.find(({ job }) => job?.kind === "spike" && job.isEarly);
    if (bot?.job?.kind !== "spike") return;
    const { rally } = this.world;
    const { isRunning } = bot.job;
    const isSet = rally.team === this.team && rally.touches === 2;
    const attack = isSet ? this.considerAttack(bot, this.world.getPath(this.team), flight, now, Math.max(0, bot.athlete.control.freeAt - now), isRunning) : null;
    if (attack?.job?.kind === "spike") bot.assign({ ...attack.job, isRunning });
    else bot.stop();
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
    this.attackZ = null;
    // Ai đã vào đà đập, hoặc đã vung tay và tay sắp gặp bóng, thì bóng là của người đó: không ai được chen vào nữa.
    const locked = this.bots.find((bot) => this.isCommitted(bot, flight));
    const options: Option[] = [];
    for (const bot of locked ? [] : this.bots) {
      if (bot.athlete.order === lastTouch || bot.triedFlight === flight.id) continue;
      const option = this.consider(bot, touch, path, flight, now);
      if (option) options.push(option);
    }
    options.sort((a, b) => b.score - a.score);
    let [best] = options;
    // Người chơi rõ ràng không còn kịp thì máy vào cứu thay, kẻo cả đội đứng nhìn bóng rơi.
    const rescuer = best?.bot.isHuman && best.slack < HUMAN_RESCUE ? options.find(({ bot, slack }) => !bot.isHuman && slack > best.slack) : null;
    if (rescuer) best = rescuer;
    const taker = locked ?? best?.bot ?? null;
    this.calledHuman = !locked && best?.bot.isHuman ? best.bot.athlete : null;
    if (best?.bot.isHuman && best.hitter) [this.hitter, this.hit] = [best.hitter, best.hit ?? null];
    if (best && !best.bot.isHuman && !isBusyWith(best.bot.job, flight) && best.job) {
      // Giữ nguyên kế hoạch cũ, nếu không máy sẽ được gieo lại độ lệch sau mỗi lần nghĩ.
      best.bot.assign(best.job);
      if (best.hitter) [this.hitter, this.hit, this.quick] = [best.hitter, best.hit ?? null, best.hitAt === undefined ? null : { setter: best.bot, at: best.hitAt }];
    }
    const contact = best?.spot ?? (locked ? locked.athlete.motion.placement : null);
    const early = touch === 2 ? this.sendEarly(taker, flight) : null;
    // Bài chuyền nhanh bị huỷ (người khác phải nhận bóng thay chuyền hai) thì người đã chạy đà trước quay lại với đội.
    for (const bot of this.bots) if (bot !== early && bot.job?.kind === "spike" && bot.job.isEarly) bot.stop();
    this.support(taker, touch, contact, early);
  }

  /**
   * Bài chuyền nhanh: người đập vào đà ngay khi chuyền hai nhận việc, nhắm tới đúng chỗ và đúng lúc đã hẹn. Trả về người
   * đó, null khi đường chuyền sắp tới không phải chuyền nhanh.
   */
  private sendEarly(taker: BotAthlete | null, flight: Flight): BotAthlete | null {
    const { hitter, hit, quick } = this;
    // Chuyền hai vung tay xong là hết việc, dù bóng còn chưa rời tay: chừng nào họ còn là người nhận bóng thì bài vẫn còn.
    if (!hitter || !hit || !quick || taker !== quick.setter || hitter === taker || hitter.isHuman) return null;
    const { job, athlete: { control } } = hitter;
    if (job?.kind === "spike" && job.isEarly && job.flight === flight.id) return hitter;
    if (control.isJumping) return null;
    const contact = new Vector3(hit.x, getSpikeHeight(control.airSeconds), hit.z);
    const target = getSpikeSpot(contact);
    hitter.assign({
      kind: "spike", flight: flight.id, target, start: getApproachStart(target), jumpAt: quick.at - getPeakDelay(control.airSeconds), contact, skill: SPIKE,
      aim: { x: -7.5, z: 0 }, power: this.traits.power, releaseAt: quick.at - SWING_SECONDS, isRunning: false, isAimed: true, lanes: null, isEarly: true,
    });
    return hitter;
  }

  /** Đã vào việc với đường bóng này tới mức không đổi người được nữa. */
  private isCommitted({ job, athlete, isHuman, triedFlight }: BotAthlete, flight: Flight) {
    if (job?.kind === "spike" && !job.isEarly && job.flight === flight.id && (job.isRunning || athlete.control.isJumping)) return true;
    if (job?.kind === "play" && job.isReflex && job.flight === flight.id) return true;
    return athlete.isStriking && (isHuman || triedFlight === flight.id);
  }

  /**
   * Những người không chạm bóng lần này: người sắp được chuyền cho lùi ra lấy đà, chuyền hai vào chỗ, còn lại bọc lót
   * quanh chỗ bóng sắp được chạm. `contact` là chỗ đó, null khi chưa ai nhận bóng.
   */
  private support(taker: BotAthlete | null, touch: number, contact: Spot | null, early: BotAthlete | null = null) {
    const { size } = this.world;
    const { cover } = this.traits;
    const free = this.bots.filter((bot) => bot !== taker && bot !== early && !bot.isHuman && !bot.athlete.control.isJumping);
    const spots = new Map<BotAthlete, Spot>();
    for (const bot of free) spots.set(bot, this.getSupportSpot(bot, touch));
    const hitter = touch === 2 && this.hitter && free.includes(this.hitter) ? this.hitter : null;
    if (hitter && this.hit) spots.set(hitter, getApproachStart(getSpikeSpot(this.hit)));
    // Lần chạm ba là cú đập: mọi người còn lại vây quanh người đập. Trước đó thì hàng sau lo bọc lót, hàng trước lo lấy đà.
    const hit = touch === 3 ? contact : touch === 2 ? this.hit : null;
    const helpers = free.filter((bot) => bot !== hitter && (touch === 3 || !this.isAttacker(bot)));
    if (hit && helpers.length > 0) {
      const cover3 = getCoverSpots(hit, touch === 3 ? helpers.length : Math.min(helpers.length, size === 6 ? 2 : 1));
      const picks = assignSpots(helpers.map(({ athlete }) => athlete.motion.placement), cover3);
      helpers.forEach((bot, i) => picks[i] >= 0 && spots.set(bot, blend(spots.get(bot)!, cover3[picks[i]], cover)));
    } else if (touch === 1 && contact) {
      // Một người đứng sau lưng người đỡ bước một: bóng bật khỏi tay họ thì còn người cứu.
      const backups = helpers.filter(({ athlete }) => athlete.member.role !== "setter" || size <= 3);
      const spot = getBackupSpot(contact);
      const [nearest] = backups.sort((a, b) => getGap(a.athlete.motion.placement, spot) - getGap(b.athlete.motion.placement, spot));
      if (nearest && size > 2) spots.set(nearest, blend(spots.get(nearest)!, spot, cover));
    }
    for (const bot of free) bot.assign({ kind: "go", spot: spots.get(bot)! });
  }

  /** Người sẽ lên đập nếu được chuyền: hàng trước, trừ chuyền hai khi đội đủ đông. */
  private isAttacker({ athlete }: BotAthlete) {
    const { size } = this.world;
    return isFrontRow(athlete.slot, size) && !(athlete.member.role === "setter" && size > 3);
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
      // Còn sức thì chạy nước rút tới bóng. Lúc lấy lực thì chạy chậm lại, nên cú đánh càng xa càng phải tới sớm.
      const run = getRunSeconds(athlete.motion.placement, stand.spot, bot.pace, undefined, bot.canRush);
      const slowdown = run > 0 ? CHARGE_SLOWDOWN * power * POWER_CONFIG.chargeSeconds.ground : 0;
      return stand.at - SWING_SECONDS - now - busy - slowdown - run;
    };
    const play = touch === 1 ? this.planPass(bot, path, now)
      : (touch === 2 && (this.planSet(bot, path, now, getSlack) ?? this.planRescue(bot, path, now, getSlack))) || this.planFreeBall(bot, path, now, getSlack);
    if (!play) return null;
    const { stand, aim, power, slip, hitter, hit, hitAt } = play;
    const slack = getSlack(play);
    const isSetter = athlete.member.role === "setter" && this.world.size > 2;
    const duty = isSetter ? (touch === 2 ? SETTER_BONUS : touch === 1 ? -SETTER_BONUS / 2 : 0) : 0;
    return {
      bot, slack, hitter, hit, hitAt, spot: stand.spot,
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

  /**
   * Chuyền cho ai và chuyền kiểu gì. Xét từng người đập với từng kiểu chuyền: người chuyền phải kịp tới bóng, người
   * đập phải kịp chạy đà tới chỗ bóng rơi; trong những cách còn kịp thì ưu tiên người đập mạnh. Không ai kịp thì thôi
   * chuyền, để `planFreeBall` đưa bóng sang.
   */
  private planSet(bot: BotAthlete, path: Vector3[], now: number, getSlack: (play: Play) => number): Play | null {
    const { size } = this.world;
    // Đã nhận việc chuyền thì giữ nguyên người đập đã chọn.
    const kept = this.hitter && this.hitter !== bot && bot.job?.kind === "play" ? this.hitter : null;
    const blockers = this.world.teams[getOpponent(this.team)].filter(({ slot }) => isFrontRow(slot, size)).map(({ motion: { placement } }) => -placement.z);
    const skills = this.isQuick && !bot.isHuman ? QUICK.skills : SET_SKILLS;
    const depths = this.traits.finish > 0 ? TIGHT_SET_DEPTHS : SET_DEPTHS;
    let [best, bestScore]: [Play | null, number] = [null, -Infinity];
    for (const hitter of this.bots) {
      const { athlete } = hitter;
      if (hitter === bot || (kept && hitter !== kept) || !isFrontRow(athlete.slot, size)) continue;
      const lane = size === 2 ? clamp(athlete.motion.placement.z * 0.9, -3.3, 3.3) : getAttackLane(athlete.station, size);
      const { airSeconds, freeAt } = athlete.control;
      const liking = athlete.member.attributes.power * 0.5 + this.luck.get(hitter)! * 0.6 + (hitter.isHuman ? 0.35 : 0) - (athlete.member.role === "setter" ? 0.5 : 0)
        // Tính toán: chuyền ra chỗ hàng chắn đối phương đứng xa nhất.
        + (this.isCrafty ? Math.min(2.5, ...blockers.map((z) => Math.abs(z - lane))) * 0.3 : 0);
      for (const depth of depths) {
        const spot = { x: depth, z: lane };
        for (const skill of skills) {
          const isQuick = skill === QUICK_SET;
          // Người chơi không biết trước bài, nên không ai chuyền nhanh cho họ; và chỉ chuyền nhanh sát lưới.
          if (isQuick && (hitter.isHuman || depth !== depths[0])) continue;
          const stand = findStand(skill, path, now, spot);
          if (!stand) continue;
          const height = getSpikeHeight(airSeconds);
          const set = isQuick ? this.aimQuick(bot, stand, spot, height, now) : { ...aimSet(skill, stand.point, spot, height), hit: spot };
          if (!set || (isQuick && set.seconds < getPeakDelay(airSeconds) + QUICK.lead)) continue;
          const { aim, power, seconds, hit } = set;
          const play: Play = { stand, aim, power, slip: "set", hitter, hit, hitAt: isQuick ? stand.at + seconds : undefined };
          const spare = stand.at + seconds - Math.max(now, freeAt) - getAttackSeconds(athlete.motion.placement, getSpikeSpot(hit), hitter.pace, airSeconds);
          if (spare < (freeAt > now ? HITTER_SPARE.down : HITTER_SPARE.ready) && !hitter.isHuman) continue;
          // Người đập đã sẵn sàng thì dân chuyên chuyền nhanh, không cho hàng chắn kịp dựng.
          const tempo = isQuick ? QUICK.bonus : skill === HIGH_SET ? (this.isCrafty && spare > 0.5 ? 0 : 0.2) : skill === SET ? 0.15 : 0;
          const slack = getSlack(play) - (skill === PASS ? 0 : SET_MARGIN);
          // Chuyền cao tay mà tới trễ là hụt hẳn, vì không lao người được như khi đỡ tay dưới.
          if (skill !== PASS && slack < -SET_MARGIN) continue;
          const score = Math.min(slack, 0) * 6 + Math.min(spare, 0.25) * 3 + liking + tempo - (depth - depths[0]) * DEEP_SET_COST;
          if (score > bestScore) [best, bestScore] = [play, score];
        }
      }
    }
    return best && { ...best, aim: this.blurAlongNet(best.aim, best.hitAt === undefined ? undefined : QUICK.netGap) };
  }

  /**
   * Đường chuyền nhanh từ chỗ `stand` tới làn `hit`, và chỗ bóng thật sự ngang tầm tay đập (`height`). Bài này cần gần
   * hết lực, nên chuyền hai phải tới nơi rồi còn đủ giờ đứng yên lấy lực, kẻo bóng đi non và thấp hơn dự tính. Bóng chỉ
   * vừa nhô qua tầm tay đập, nên phải chạy thử đúng cú chuyền để biết người đập gặp bóng ở đâu, lúc nào.
   */
  private aimQuick(bot: BotAthlete, stand: Stand, hit: Spot, height: number, now: number) {
    const { control, motion: { placement } } = bot.athlete;
    const skill = control.tune(QUICK_SET);
    const { aim, power, apex } = aimSet(skill, stand.point, hit, height, QUICK.netGap);
    if (apex < height + QUICK.clearance || getGap(stand.point, aim) > skill.distance[1]) return null;
    const charge = power * POWER_CONFIG.chargeSeconds.ground;
    if (stand.at - SWING_SECONDS - Math.max(now, control.freeAt) - getRunSeconds(placement, stand.spot, bot.pace) < charge) return null;
    const { path } = this.world.preview(this.team, stand.point, aimShot(skill, stand.point, aim, power));
    const contact = findDescent(path, height, stand.at);
    return contact && { aim, power, seconds: contact.at - stand.at, hit: { x: contact.point.x, z: contact.point.z } };
  }

  /**
   * Không ai kịp lên đập, mà chính người chạm hai cũng tới trễ: lấy lực đưa bóng sang thì không kịp, bóng sẽ rơi lại sân
   * mình. Khi đó chỉ cần hất bóng thật cao về phía đồng đội, cho họ đủ giờ đứng dậy và đánh sang ở lần chạm ba.
   */
  private planRescue(bot: BotAthlete, path: Vector3[], now: number, getSlack: (play: Play) => number): Play | null {
    const free = this.planFreeBall(bot, path, now, getSlack);
    if (free && getSlack(free) >= 0) return null;
    let [best, bestSpare]: [Play | null, number] = [null, RESCUE_SPARE];
    for (const mate of this.bots) {
      if (mate === bot) continue;
      const { placement } = mate.athlete.motion;
      const hit = { x: clamp(placement.x, 1.5, 7.5), z: clamp(placement.z, -3.8, 3.8) };
      // Hất cao tay thì bóng bổng hơn, nhưng tới trễ thì phải đỡ tay dưới mới còn lao người được.
      const plays = [HIGH_SET, PASS].flatMap((skill): (Play & { seconds: number })[] => {
        const stand = findStand(skill, path, now, hit);
        if (!stand) return [];
        const { aim, power, seconds } = aimSet(skill, stand.point, hit, RESCUE_HEIGHT);
        return [{ stand, aim, power, slip: "set", seconds }];
      });
      const pick = plays.find((option) => option.stand.skill === PASS || getSlack(option) >= 0);
      if (!pick) continue;
      const { seconds, ...play } = pick;
      const { stand } = play;
      const spare = stand.at + seconds - Math.max(now, mate.athlete.control.freeAt) - getRunSeconds(placement, hit, mate.pace);
      if (spare > bestSpare && getSlack(play) > (free ? getSlack(free) : -Infinity)) [best, bestSpare] = [play, spare];
    }
    return best;
  }

  private blurAlongNet(aim: Spot, netGap = 0.5): Spot {
    const { x, z } = this.blur(aim, 0.35);
    return { x: Math.max(netGap, x), z };
  }

  /** Không ai đập được thì đưa bóng sang, càng sâu càng tốt trong lúc còn kịp lấy lực. */
  private planFreeBall(bot: BotAthlete, path: Vector3[], now: number, getSlack: (play: Play) => number): Play | null {
    const z = (this.random() - 0.5) * 5;
    let play: Play | null = null;
    for (const depth of FREE_BALL_DEPTHS) {
      const aim = this.blur({ x: -depth, z }, 0.6);
      // Cao tay thì chuẩn hơn nhưng phải tới sớm; không kịp thì đỡ tay dưới, trễ nữa vẫn còn lao người được.
      for (const skill of [SET, PASS]) {
        const stand = findStand(skill, path, now, aim);
        if (!stand) continue;
        play = { stand, aim, power: this.getPower(bot, stand.skill, stand.point, aim), slip: "receive" };
        if (getSlack(play) > (skill === SET ? SET_MARGIN : 0)) return play;
      }
    }
    return play;
  }

  private considerAttack(bot: BotAthlete, path: Vector3[], flight: Flight, now: number, busy: number, isRolling = false): Option | null {
    const { athlete, job } = bot;
    const isBackRow = !isFrontRow(athlete.slot, this.world.size);
    const approach = planApproach(path, now, now + busy, athlete.motion.placement, bot.pace, athlete.control.airSeconds, isBackRow, isRolling);
    if (!approach) return null;
    const { contact, slack, target, jumpAt } = approach;
    const score = 0.6 + Math.min(slack, 0.4) + (this.hitter === bot ? 0.6 : 0) + athlete.member.attributes.power * 0.2 - (isBackRow ? 0.3 : 0);
    // Đang chạy đà cho đúng đường bóng này thì giữ nguyên hướng đập đã chọn.
    if (job?.kind === "spike" && job.flight === flight.id) return { bot, slack, score, spot: target, job };
    // Người đọc đường bóng chỉ chốt hướng khi đã ở trên không; trước đó cứ ngắm chéo về cuối sân.
    const lanes = this.reads() ? [] : null;
    const { skill, aim } = lanes ? { skill: SPIKE, aim: { x: -7.5, z: contact.point.z > 0 ? -3 : 3 } } : this.pickAttack(contact.point);
    // Hàng sau phải giậm nhảy sau vạch 3 m, nên chạy đà thẳng từ phía sau chứ không chạy chéo.
    const start = isBackRow ? { x: target.x + 3.5, z: target.z } : approach.start;
    return {
      bot, slack, score, spot: target,
      job: {
        kind: "spike", flight: flight.id, target, start, jumpAt, contact: contact.point, skill, aim, power: this.getPower(bot, skill, contact.point, aim),
        releaseAt: contact.at - SWING_SECONDS + this.slip(bot, "attack"), isRunning: false, isAimed: false, lanes, isEarly: false,
      },
    };
  }

  /** Đã ở trên không: liếc xem tay chắn đứng đâu rồi đổi hướng vào khoảng trống. */
  private aimInAir(bot: BotAthlete, now: number) {
    const { job, athlete } = bot;
    if (job?.kind !== "spike" || job.isAimed) return;
    // Chạy thử mỗi nhịp một hướng, rải từ lúc nhận đường chuyền, để việc tính không dồn hết vào một khung hình.
    if (job.lanes && job.lanes.length < FINISH_AIMS.length) this.scout(bot, job);
    if (!athlete.control.isJumping || now < job.jumpAt + LOOK_SECONDS) return;
    const { skill, aim } = this.pickFinish(bot, job, now) ?? this.pickAttack(job.contact);
    Object.assign(job, { skill, aim, power: this.getPower(bot, skill, job.contact, aim), isAimed: true });
  }

  /** Lần đập này có đọc đường bóng không. Cấp không biết đọc thì không gieo số nào, để trận đấu của họ không đổi. */
  private reads() {
    const { finish } = this.traits;
    return finish > 0 && this.random() < finish;
  }

  /** Chạy thử thêm một hướng đập từ chỗ sẽ chạm bóng, đúng như đường ngắm người chơi thấy khi giữ chuột. */
  private scout({ athlete: { control } }: BotAthlete, { contact, lanes }: SpikeJob) {
    const skill = control.tune(SPIKE);
    const { power } = this.traits;
    const { target } = getLegalTarget(skill, contact, FINISH_AIMS[lanes!.length]);
    const radius = control.getScatter(skill, power);
    const { path, landing } = this.world.preview(this.team, contact, aimShot(skill, contact, target, power, 0, 0, radius));
    lanes!.push({ aim: target, path, chance: landing?.inBounds ? getChance(landing.point, radius, true) : 0 });
  }

  /**
   * Chốt hướng đập bằng cách đọc đường bóng: hướng nào bóng tới đích trước người đỡ và không qua tay chắn. Tay chắn
   * nhảy lên khi còn đang chạy thì trôi ngang tiếp trên không, nên phải tính chỗ tay họ sẽ ở lúc bóng qua lưới.
   */
  private pickFinish(bot: BotAthlete, job: SpikeJob, now: number) {
    if (!job.lanes) return null;
    while (job.lanes.length < FINISH_AIMS.length) this.scout(bot, job);
    const opponents = this.world.teams[getOpponent(this.team)];
    const defenders = opponents.filter(({ control }) => !control.isJumping).map(({ motion: { placement } }) => ({ x: -placement.x, z: -placement.z }));
    const lead = job.releaseAt + SWING_SECONDS + NET_SECONDS - now;
    const hands = opponents.filter(({ control }) => control.isJumping).map(({ control, motion: { placement } }) => -(placement.z + control.driftZ * lead));
    const lane = pickLane(job.lanes, defenders, hands);
    return lane && { skill: SPIKE, aim: this.blur(lane.aim) };
  }

  /** Nhắm vào chỗ xa người đỡ nhất. Tay chắn che kín thì bỏ nhỏ hoặc đánh xoáy vòng qua đầu. */
  private pickAttack(from: Vector3) {
    const opponents = this.world.teams[getOpponent(this.team)];
    const defenders = opponents.filter(({ control }) => !control.isJumping).map(({ motion: { placement } }) => ({ x: -placement.x, z: -placement.z }));
    const hands = opponents.filter(({ control }) => control.isJumping).map(({ motion: { placement } }) => -placement.z);
    const seesGap = this.random() < this.traits.vision;
    const getGap = (target: Spot) => Math.min(9, ...defenders.map(({ x, z }) => Math.hypot(target.x - x, target.z - z)));
    const tipSpot = { x: -TIP_DEPTH, z: clamp(from.z * 0.6, -3.6, 3.6) };
    const tip = () => ({ skill: TIP, aim: this.blur(tipSpot, 0.5) });
    if (seesGap && this.random() < 0.08) return tip();
    // Sau tay chắn không có ai đứng thì bỏ nhỏ là ăn điểm dễ nhất.
    if (seesGap && hands.length > 0 && getGap(tipSpot) > TIP_GAP && this.random() < 0.6) return tip();
    let [best, bestScore, isCovered] = [TARGETS[0], -Infinity, false];
    for (const target of TARGETS) {
      const crossing = from.z + ((target.z - from.z) * from.x) / (from.x - target.x);
      const isBlocked = hands.some((z) => Math.abs(z - crossing) < BLOCK_WIDTH);
      const score = (seesGap ? getGap(target) - (isBlocked ? 6 : 0) : 0) + this.random() * 2;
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
    const { cover, net } = this.traits;
    const ballZ = this.team === 0 ? ball.position.z : -ball.position.z;
    if (rally.team !== this.team && rally.touches === 2 && this.blockFlight !== flight.id) {
      this.blockFlight = flight.id;
      this.attackZ = this.planBlock(now);
    }
    if (rally.team === this.team || rally.touches < 2) this.attackZ = null;
    // Đường chuyền nhanh lệch sát lưới tới mức sẽ rơi sang sân bên kia: người đã vào đà vẫn đập được nó ở sân mình.
    const isHitting = ({ job }: BotAthlete) => job?.kind === "spike" && job.flight === flight.id;
    const free = this.bots.filter((bot) => !bot.isHuman && bot.job?.kind !== "block" && !bot.athlete.control.isJumping && !isHitting(bot));
    const blockers = this.bots.filter((bot) => bot.job?.kind === "block" || bot.athlete.control.isJumping).length;
    // Biết đối phương đập ở đâu thì cả đội dàn quanh điểm đó; chưa biết thì giữ khu của mình và dịch theo bóng.
    const shape = this.attackZ === null ? null : getDefenceSpots(this.attackZ, blockers, free.length);
    const picks = shape && assignSpots(free.map(({ athlete }) => athlete.motion.placement), shape);
    // Sân hai người, chưa biết đối phương đập ở đâu: một người giữ lưới chờ chắn, người kia một mình lo phía sau.
    const keeper = shape ? null : this.pickKeeper();
    free.forEach((bot, i) => {
      const { x, z } = getDefenceSpot(bot.athlete.station, size);
      const base = { x, z: z + ballZ * (0.15 + 0.15 * cover) };
      const duty = !keeper ? null : bot === keeper ? this.getKeeperSpot(ballZ) : { x: KEEPER.deep, z: ballZ * 0.35 };
      bot.assign({ kind: "go", spot: duty ? blend(base, duty, net) : shape && picks && picks[i] >= 0 ? blend(base, shape[picks[i]], cover) : base });
    });
  }

  /**
   * Sân hai người: ai giữ lưới trong lúc bóng ở sân bên kia. Là người đang gần lưới nhất (người vừa đập xong, hoặc đồng
   * đội của người phát); đã chọn rồi thì giữ, trừ khi người kia gần lưới hơn hẳn. Null ở cỡ đội khác và ở cấp không
   * giữ lưới. Người chơi cũng được tính: họ đang ở lưới thì đồng đội máy lùi về lo phía sau.
   */
  private pickKeeper() {
    if (this.traits.net <= 0 || this.world.size !== 2) return null;
    const getDepth = (bot: BotAthlete) => bot.athlete.motion.placement.x - (bot === this.keeper ? KEEPER.keep : 0);
    this.keeper = this.bots.reduce((best, bot) => (getDepth(bot) < getDepth(best) ? bot : best));
    return this.keeper;
  }

  /** Chỗ người giữ lưới đứng chờ: trước mặt người sắp đập (ở sân hai người là người vừa đỡ bước một), chưa rõ thì theo bóng. */
  private getKeeperSpot(ballZ: number): Spot {
    const { rally, teams } = this.world;
    const opponent = getOpponent(this.team);
    const passer = rally.team === opponent && rally.touches === 1 ? teams[opponent].find(({ order }) => order === rally.athlete) : null;
    const z = passer ? -passer.motion.placement.z * 0.9 : ballZ * 0.6;
    return { x: KEEPER.x, z: clamp(z, -KEEPER.maxZ, KEEPER.maxZ) };
  }

  /** Đối phương vừa chuyền hai: đoán chỗ và lúc họ đập để nhảy chắn. */
  private planBlock(now: number): number | null {
    const { size } = this.world;
    const contact = findDescent(this.world.getPath(this.team), getSpikeHeight(AIR_SECONDS), now, -1);
    if (!contact) return null;
    const { x, z } = contact.point;
    if (x < -BLOCK_DEPTH) return z;
    const crossesAt = contact.at - x / SPIKE_FLIGHT_SPEED;
    const keeper = this.pickKeeper();
    // Sân hai người đã có người giữ lưới thì chỉ người đó lên chắn, dù đồng đội có đứng thẳng hàng với bóng hơn.
    const near = keeper ? [keeper] : this.bots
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
    return z;
  }
}

const getGap = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);

const isBusyWith = (job: Job | null, { id }: Flight) => (job?.kind === "play" || job?.kind === "spike") && job.flight === id;
