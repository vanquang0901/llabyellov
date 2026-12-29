import { Vector3 } from "three";
import { BALL_CONFIG, type BallConfig } from "@/features/ball/ball-config";
import { BallSimulation, FIXED_STEP, type BallContact, type Launch } from "@/features/ball/ball-simulation";
import { solveLaunchVelocity } from "@/features/ball/ballistics";
import { createArenaColliders, type Collider } from "@/features/ball/colliders";
import type { Reaction } from "@/features/gameplay/actor-motion";
import { getSolver } from "@/features/gameplay/clip-library";
import { LANDING_HINT_SECONDS, type BallHit, type Duty } from "@/features/gameplay/court";
import { predictFlight, predictLaunch, type Landing } from "@/features/gameplay/flight-path";
import type { Stick } from "@/features/gameplay/input/controllable";
import { FACING_NET, toCourt } from "@/features/gameplay/placement";
import { SERVE_TAKEOFF_X } from "@/features/gameplay/player-control";
import { planShot } from "@/features/gameplay/shot";
import type { ContactBy, Shot } from "@/features/player/clip-types";
import { getClip } from "@/features/player/clips";
import { getContactPoint } from "@/features/player/solve-pose";
import { adoptBallMark, readBallMark, type BallMark, type MarkSpot } from "@/features/gameplay/ball-mark";
import type { BallContactEvent, HitEvent, HitKind } from "@/features/vfx/events";
import { seededRandom } from "@/lib/random";
import { Athlete } from "./athlete";
import type { BotLevel } from "./bot-levels";
import { BotTeam } from "./bot-team";
import { getDefenceSpot, getReceiveSpot, getSlot, isFrontRow, type Spot } from "./formation";
import type { Member, TeamSize } from "./lineup";
import { Scoreboard, type MatchFormat, type PointResult, type Score } from "./match-rules";
import { createStats, type PlayerStats } from "./match-stats";
import { RallyRules, type PointReason, type Verdict } from "./rally-rules";
import { getOpponent, getSide, TEAMS, turn, turnPoint, type TeamId } from "./sides";

/** Sau khi chạm bóng, thân người chưa được tính là vật cản để bóng không dội lại lần hai. */
const RELEASE_SECONDS = 0.25;
const POINT_SECONDS = 2.6;
const SET_BREAK_SECONDS = 5;
/** Về đội hình: chờ mọi người tới chỗ, nhưng không lâu hơn chừng này. */
const SETUP_SECONDS = { min: 0.9, max: 4.5 };
const IN_PLACE = 0.45;
/** Lùi đủ xa để cú phát nhảy có đà dài nhất (SV08, 2,39 m) vẫn bật lên từ sau vạch cuối sân (9 m). */
const SERVE_SPOT: Spot = { x: 11.5, z: -1.8 };
/** Đấu qua mạng: hai máy cùng chờ một khoảng cố định, đủ cho mọi người về chỗ ở cả hai đầu. */
const REMOTE_SETUP_SECONDS = 3.4;
/** Bóng đã chạm sàn lâu thế này mà đầu bên kia chưa phán quyết thì tin đã thất lạc, bên này tự quyết. */
const STALE_SECONDS = 3;
/** Vệt bóng do máy bên kia gửi sang chờ quả bóng ở máy này chạm sàn lâu nhất chừng này giây rồi cũng hiện. */
const MARK_WAIT_SECONDS = 0.6;
/** Người phát không được giẫm lên vạch cuối sân trước khi tung bóng. */
const SERVE_MIN_X = 9.25;
/** Hai người chắn cách nhau không quá chừng này thì tính là chắn cùng nhau. */
const PARTNER_GAP = 1.05;
/**
 * Cảm xúc sau mỗi điểm: người đầu tiên phản ứng sau `delay` giây, những người khác lệch dần trong `spread` giây
 * để cả đội không giơ tay cùng lúc. Ai còn bận (đang ngã, đang chạy) quá `patience` giây thì thôi.
 */
const CHEER = { delay: 0.3, spread: 0.45, patience: 1.2 };
/** Bấm đổi người liên tiếp trong khoảng này thì lần lượt qua hết đồng đội, không quay lại người cũ. */
const SWITCH_CHAIN_SECONDS = 1.5;

export type Phase =
  /** Hai đội chạy về đội hình. */
  | "setup"
  /** Trọng tài đã cho phép, chờ cú phát chạm bóng. */
  | "serving"
  | "rally"
  /** Bóng chết, công bố điểm. */
  | "point"
  | "setBreak"
  | "finished";

export type Flight = {
  id: number;
  /** Người vừa chạm bóng; null khi bóng đổi hướng vì lưới hoặc thân người. */
  hitter: Athlete | null;
  kind: HitKind | "toss" | "rebound";
  /** Thời điểm cú chạm cho phép xem điểm rơi. */
  hintFrom: number;
  /** Bước của bóng ứng với phần tử đầu tiên của `paths`. */
  startStep: number;
  /** Đường bóng tới lần chạm sàn đầu tiên, theo hệ trục của từng đội. */
  paths: readonly [Vector3[], Vector3[]];
  landing: Landing | null;
  /** Đội mà bóng đang bay về phía họ. Đội này theo dõi và phán quyết đường bóng. */
  owner: TeamId;
};

/** `scorer` là người ghi điểm; `culprit` là người mắc lỗi làm đội mình mất điểm, null khi không quy được cho ai. */
export type PointEvent = { winner: TeamId; reason: PointReason; result: PointResult; scorer: Athlete | null; culprit: Athlete | null };

export type MatchOptions = {
  format: MatchFormat;
  lineups: readonly [Member[], Member[]];
  /** Trình độ của máy trong từng đội. */
  levels: readonly [BotLevel, BotLevel];
  seed: number;
  firstServer?: TeamId;
  netHeight?: number;
  /** Quá thời gian này chưa phát thì mất điểm; null là không giới hạn. */
  serveSeconds?: number | null;
  /** Đội do máy tính ở đầu bên kia đường mạng điều khiển. Hai máy dùng chung số đội, nên máy này là đội còn lại. */
  remote?: TeamId | null;
};

/** Cầu nối sang đầu bên kia khi đấu qua mạng. Mọi toạ độ đều theo hệ trục sân, chung cho cả hai máy. */
export interface MatchLink {
  /** Chạy một lần mỗi bước, thay cho phần điều khiển của đội ở xa. */
  tick(): void;
  onHit(athlete: Athlete, hit: HitEvent, launch: Launch): void;
  onToss(athlete: Athlete, launch: Launch): void;
  /** Bóng trúng người hoặc lưới bên này nên đổi hướng. */
  onRebound(launch: Launch): void;
  onVerdict(verdict: Verdict): void;
}

/**
 * Trận đấu hoàn chỉnh, không phụ thuộc phần hiển thị: một đồng hồ 1/240 giây
 * điều khiển người, bóng và luật, nên chạy được cả trong bài kiểm thử lẫn trên sân 3D.
 */
export class MatchWorld {
  readonly config: BallConfig = { ...BALL_CONFIG };
  readonly ball: BallSimulation;
  /** Quả bóng theo hệ trục riêng của từng đội. Bóng thật (`ball`) luôn tính theo hệ trục sân. */
  readonly balls: readonly [{ position: Vector3; velocity: Vector3 }, { position: Vector3; velocity: Vector3 }];
  readonly teams: readonly [Athlete[], Athlete[]];
  readonly athletes: Athlete[];
  /** Vận động viên mà người ngồi trước máy đang điều khiển, đổi được giữa trận. */
  human: Athlete | null;
  readonly bots: readonly BotTeam[];
  readonly scoreboard: Scoreboard;
  readonly netHeight: number;
  readonly serveSeconds: number | null;
  readonly remote: TeamId | null;

  phase: Phase = "setup";
  phaseAt = 0;
  rally: RallyRules;
  carrier: Athlete | null = null;
  flight: Flight | null = null;
  /** Pha bóng đã ngã ngũ: bóng còn nảy nhưng không ai đánh được nữa. */
  isBallDead = true;
  landedAt = -Infinity;
  /** Vệt bóng của pha vừa xong, giữ trên sàn tới lượt phát sau để hai đội xem bóng trong hay ngoài. */
  ballMark: BallMark | null = null;
  /** Vệt máy bên kia gửi kèm phán quyết, chưa hiện vì quả bóng ở máy này còn chưa chạm sàn. */
  private awaitedMark: { mark: BallMark; until: number } | null = null;
  /** Tăng mỗi khi bóng bắt đầu một đường bay mới, để hiệu ứng cắt vệt cũ. */
  launches = 0;
  lastPoint: PointEvent | null = null;
  /** Dưới 1 khi bóng bay sang sân ở xa: bóng chậm lại đúng bằng thời gian chờ tin về cú chạm kế tiếp. */
  ballRate = 1;
  /** Pha bóng thứ mấy của trận, để hai đầu mạng biết đang nói về cùng một pha. */
  rallyIndex = 0;
  /**
   * Đường bóng trước đã bay được bao nhiêu bước thì bị cú chạm gần nhất cắt ngang. Hai máy tính cùng một đường
   * bóng nên con số này là đồng hồ chung: hai người cùng với tới một quả bóng thì ai có số nhỏ hơn là chạm trước.
   */
  interruptedSteps = 0;
  link: MatchLink | null = null;
  /** Thành tích của người ngồi trước máy trong trận này, tính trên những gì họ tự tay đánh. */
  readonly stats: PlayerStats = createStats();

  /** `isLegal` là false khi chính cú chạm này là lỗi. */
  onHit: ((hit: HitEvent, athlete: Athlete, isLegal: boolean) => void) | null = null;
  onContact: ((contact: BallContactEvent) => void) | null = null;
  onPoint: ((point: PointEvent) => void) | null = null;
  onPhase: ((phase: Phase) => void) | null = null;
  /**
   * Bóng đập vào người ngoài một cú chạm có chủ đích, ở sân này hoặc theo tin từ đầu bên kia.
   * `velocity` là vận tốc bóng ngay trước đó. Chỉ để hiển thị.
   */
  onBodyHit: ((point: Vector3, velocity: Vector3) => void) | null = null;

  private ticks = 0;
  /** Số bước bóng đã đi, chậm hơn `ticks` khi `ballRate` dưới 1. */
  private ballSteps = 0;
  private flightCount = 0;
  private openUntil = 0;
  private bodies: readonly [Collider[], Collider[]] = [[], []];
  private deflectedBy: "player" | "net" | null = null;
  /** Phán quyết mà đầu bên kia đáng lẽ phải gửi. */
  private unclaimed: { verdict: Verdict; at: number } | null = null;
  private ballDebt = 0;
  private switching: { at: number; visited: Athlete[] } = { at: -Infinity, visited: [] };
  private lastX = 0;
  /** Vận tốc bóng ở đầu bước vật lý đang chạy. */
  private readonly incoming = new Vector3();
  /** Những người còn chờ tới lượt ăn mừng hoặc thất vọng sau điểm vừa rồi. */
  private cheers: { athlete: Athlete; kind: Reaction; at: number }[] = [];
  /** Người chơi đang giữ phím đi lại hoặc cúi người. */
  private isSteering = false;
  /**
   * Người mà cú chạm gần nhất của họ trong pha bóng này là do người chơi tự tay đánh. Người chơi có thể đã đổi sang
   * điều khiển người khác trước khi bóng rơi, nên điểm và lỗi tính theo người này chứ không theo `human`.
   */
  private humanHitter: Athlete | null = null;
  private readonly mirrored = { position: new Vector3(), velocity: new Vector3() };

  constructor({ format, lineups, levels, seed, firstServer = 0, netHeight = 2.43, serveSeconds = null, remote = null }: MatchOptions) {
    this.netHeight = netHeight;
    this.serveSeconds = serveSeconds;
    this.remote = remote;
    this.scoreboard = new Scoreboard(format, firstServer);
    this.rally = new RallyRules(firstServer);
    this.ball = new BallSimulation(this.config, createArenaColliders(() => netHeight), () => netHeight);
    this.ball.onContact = (contact) => this.handleContact(contact);
    this.balls = [this.ball, this.mirrored];
    const recruit = (team: TeamId) => lineups[team].map((member, order) => new Athlete(this, team, order, member));
    this.teams = [recruit(0), recruit(1)];
    this.athletes = this.teams.flat();
    // Đấu qua mạng thì đội hình nào cũng có một người chơi; người của máy này là người thuộc đội không ở xa.
    this.human = this.athletes.find(({ member, team }) => member.isHuman && team !== remote) ?? null;
    if (this.human) Object.assign(this.human.control, { isContextual: true, isAssisted: true });
    this.bots = TEAMS.filter((team) => team !== remote).map((team) => new BotTeam(this, team, levels[team], seededRandom(seed + team)));
    this.athletes.forEach(({ control }, i) => (control.random = seededRandom(seed * 31 + i)));
    this.startSetup(true);
  }

  /** Thời điểm của bước vật lý sắp chạy. */
  get now() {
    return this.ticks * FIXED_STEP;
  }

  get time() {
    return Math.max(0, this.ticks - 1) * FIXED_STEP;
  }

  get size() {
    return this.teams[0].length as TeamSize;
  }

  get server() {
    return this.teams[this.scoreboard.score.serving].find(({ slot }) => slot === 0)!;
  }

  /** Số giây còn lại để phát bóng, null khi không tính giờ. */
  get serveRemaining() {
    // Đã vào động tác phát thì đồng hồ dừng, không cắt ngang cú đánh.
    if (this.serveSeconds === null || this.phase !== "serving" || !this.carrier || this.carrier.control.isServing) return null;
    return Math.max(0, this.phaseAt + this.serveSeconds - this.now);
  }

  private get humanTeam() {
    return this.bots.find(({ team }) => team === this.human?.team);
  }

  isLocal(team: TeamId) {
    return team !== this.remote;
  }

  setBodies(bodies: readonly [Collider[], Collider[]]) {
    this.bodies = bodies;
  }

  /** Điểm rơi của bóng do người khác đánh tới sân người chơi, chỉ trong khoảng thời gian còn được nhìn. */
  get visibleLanding() {
    const { flight, human } = this;
    if (!flight?.landing || !human || this.isBallDead || flight.kind === "toss" || flight.hitter === human) return null;
    if (getSide(flight.landing.point.x) !== human.team) return null;
    const remaining = flight.hintFrom + LANDING_HINT_SECONDS - this.now;
    return remaining > 0 ? { ...flight.landing, remaining } : null;
  }

  /** Phần đường bóng còn lại, theo hệ trục của `team`. */
  getPath(team: TeamId): Vector3[] {
    const { flight } = this;
    return flight ? flight.paths[team].slice(this.ballSteps - flight.startStep) : [];
  }

  /** Đường bay nếu một người của `team` đánh bóng từ `from`, tính y như cú đánh thật. */
  preview(team: TeamId, from: Vector3, shot: Shot) {
    const { path, landing } = predictLaunch(this.ball, this.toCourtLaunch(planShot(from, shot, this.config, this.netHeight), team));
    if (team === 1) path.forEach((point) => turn(point, team));
    if (landing) turn(landing.point, team);
    return { path, landing };
  }

  getDuty(athlete: Athlete): Duty {
    const { rally, flight } = this;
    const { team, order, slot, member, motion } = athlete;
    const isOurBall = rally.team === team && flight?.owner === team;
    const gaps = this.teams[team]
      .filter((mate) => mate !== athlete && mate.control.isBlocking)
      .map((mate) => Math.abs(mate.motion.placement.z - motion.placement.z))
      .sort((a, b) => a - b);
    let blockPartners = 0;
    // Người thứ ba đứng sau người thứ hai vẫn thuộc cùng một hàng chắn.
    while (blockPartners < gaps.length && gaps[blockPartners] < PARTNER_GAP * (blockPartners + 1)) blockPartners++;
    return {
      role: member.role, isFrontRow: isFrontRow(slot, this.size), blockPartners,
      hasJustTouched: isOurBall && rally.athlete === order,
      touches: isOurBall ? rally.touches : 0,
      isReceivingServe: rally.server !== team && (rally.team === null || rally.lastKind === "serve"),
    };
  }

  // ───── Người chơi ─────

  /** Hướng đi người chơi đang giữ, theo hệ trục sân. Lúc về đội hình thì máy dẫn đường cho tới khi họ tự đi. */
  steer(stick: Stick) {
    const { human } = this;
    if (!human) return;
    if (stick.x !== 0 || stick.z !== 0) this.takeOver();
    this.isSteering = stick.x !== 0 || stick.z !== 0 || stick.isCrouching;
    // Cúi người không phải là đi nên không tự cắt được động tác cảm xúc.
    if (stick.isCrouching && human.motion.isReacting) human.motion.release(this.now);
    const isGuided = this.phase === "setup" && this.humanTeam?.isHumanGuided;
    human.control.move(isGuided ? { x: 0, z: 0, isSprinting: false, isCrouching: stick.isCrouching } : turnPoint(stick, human.team));
  }

  /** Người chơi muốn tự đi. Hết giờ mà còn chưa ra sau vạch phát bóng thì máy đưa ra đó đã. */
  takeOver() {
    if (this.humanTeam && !this.isServerLate) this.humanTeam.isHumanGuided = false;
  }

  /**
   * Lệnh ra đòn của người chơi: nhảy, lao người, bấm chuột. Tới lượt phát mà hết giờ về đội hình vẫn chưa ra
   * sau vạch thì bỏ qua lệnh cho tới khi máy dẫn họ ra tới nơi, kẻo cứ lao người mãi thì trận không bao giờ phát bóng.
   */
  act(run: () => void) {
    if (this.isServerLate && this.server === this.human) return;
    this.takeOver();
    run();
  }

  private get isServerLate() {
    const { motion: { placement }, team } = this.server;
    return this.phase === "setup" && this.isLocal(team) && this.now - this.phaseAt > SETUP_SECONDS.max && placement.x < SERVE_MIN_X;
  }

  /** Chuyển sang đồng đội gần bóng nhất; bấm tiếp thì tới người gần thứ nhì, cứ thế lần lượt. */
  switchHuman(): Athlete | null {
    const { human, flight, rally, now, humanTeam } = this;
    if (!human || !humanTeam || this.phase === "finished") return null;
    if (now - this.switching.at > SWITCH_CHAIN_SECONDS) this.switching.visited = [];
    const { visited } = this.switching;
    const { x, z } = flight?.landing && flight.owner === human.team && !this.isBallDead ? flight.landing.point : this.ball.position;
    const getRank = (athlete: Athlete) => {
      const { placement } = athlete.motion;
      const hasTouched = rally.team === human.team && rally.athlete === athlete.order && !this.isBallDead;
      return Math.hypot(placement.x - x, placement.z - z) + (hasTouched ? 100 : 0) + (visited.includes(athlete) ? 1000 : 0);
    };
    // Đồng đội đang phát bóng thì để họ phát cho xong: nhận người đó giữa chừng là mất lần bấm thứ hai, thành lỗi phát bóng.
    const [next] = this.teams[human.team].filter((mate) => mate !== human && !mate.control.isServing).sort((a, b) => getRank(a) - getRank(b));
    if (!next) return null;
    this.switching = { at: now, visited: visited.includes(next) ? [human] : [...visited, human] };
    this.human = next;
    human.control.leave();
    Object.assign(next.control, { isContextual: true, isAssisted: true });
    // Kết quả canh giờ còn lại là của máy đánh từ trước, không phải của người chơi.
    next.control.timing = null;
    humanTeam.swapHuman(human, next, now);
    return next;
  }

  // ───── Đồng hồ ─────

  tick() {
    const { now } = this;
    this.advance(now);
    for (const bots of this.bots) bots.think();
    if (this.cheers.length > 0) this.cheer(now);
    // Hai người hai đội cùng với tới bóng trong một bước thì người ở bên lưới đang có bóng chạm trước.
    const near = getSide(this.ball.position.x);
    for (const team of [near, getOpponent(near)]) {
      if (!this.isLocal(team)) continue;
      for (const { control, motion } of this.teams[team]) {
        control.tick(now);
        motion.update(now, FIXED_STEP);
      }
    }
    this.link?.tick();
    this.keepServerBehindLine();

    this.ballDebt += this.ballRate;
    if (this.ballDebt >= 1) {
      this.ballDebt -= 1;
      this.stepBall();
    }
    this.ticks++;
    if (this.deflectedBy) this.trackRebound(this.deflectedBy);
    if (this.unclaimed && now > this.unclaimed.at + STALE_SECONDS) this.decide(this.unclaimed.verdict);
    if (this.awaitedMark && now >= this.awaitedMark.until) this.showAwaitedMark();
  }

  private stepBall() {
    const { ball, carrier } = this;
    if (carrier) ball.hold(this.getHoldPoint(carrier));
    ball.bodies = this.getObstacles();
    this.incoming.copy(ball.velocity);
    ball.step();
    this.ballSteps++;
    this.syncMirror();
    if (this.phase === "rally" && !this.isBallDead) this.watchNet();
    this.lastX = ball.position.x;
    // Chân đạp lên quả bóng đang nằm thì bóng đứng lại trên sàn, không bị đè lún xuống.
    if (this.isBallDead && !carrier && ball.position.y < this.config.radius * 0.9) {
      ball.place(ball.position.clone().setY(this.config.radius));
    }
  }

  private syncMirror() {
    turn(this.mirrored.position.copy(this.ball.position), 1);
    turn(this.mirrored.velocity.copy(this.ball.velocity), 1);
  }

  /** Bóng chỉ vướng người của đội đang phải đỡ; đồng đội của người vừa đánh coi như đã tránh ra. */
  private getObstacles(): Collider[] {
    if (this.carrier || this.now < this.openUntil || this.athletes.some(({ isStriking }) => isStriking)) return [];
    if (this.isBallDead) return this.bodies.flat();
    const { team } = this.rally;
    if (team === null || !this.isLocal(getOpponent(team))) return [];
    return this.bodies[getOpponent(team)];
  }

  passThrough() {
    this.openUntil = this.now + RELEASE_SECONDS;
  }

  // ───── Nhịp trận đấu ─────

  /** Bóng chết: không ai chạm hay ghi điểm được nữa cho tới quả phát sau. */
  /** Người của đội thua đã mắc lỗi: người chạm bóng sau cùng, hoặc người phát khi bóng còn chưa được phát đi. */
  private getCulprit(loser: TeamId) {
    const { rally, flight, server } = this;
    if (rally.team === null) return server.team === loser ? server : null;
    if (rally.team !== loser) return null;
    if (rally.athlete !== null) return this.teams[loser].find(({ order }) => order === rally.athlete) ?? null;
    // Sau cú chắn thì luật không ghi tên người chạm; bóng tự bật vào người thì không ai ra đòn cả.
    return rally.lastKind !== "body" && flight?.hitter?.team === loser ? flight.hitter : null;
  }

  private clearMark() {
    this.ballMark = null;
    this.awaitedMark = null;
  }

  private showAwaitedMark() {
    if (!this.awaitedMark) return;
    this.ballMark = { ...this.awaitedMark.mark, at: this.now };
    this.awaitedMark = null;
  }

  private stopPlay() {
    this.isBallDead = true;
    this.unclaimed = null;
    this.ballRate = 1;
  }

  private enter(phase: Phase) {
    this.phase = phase;
    this.phaseAt = this.now;
    if (phase === "serving") this.clearMark();
    this.onPhase?.(phase);
  }

  private advance(now: number) {
    const elapsed = now - this.phaseAt;
    switch (this.phase) {
      case "setup": {
        if (elapsed < (this.remote === null ? SETUP_SECONDS.min : REMOTE_SETUP_SECONDS)) return;
        const isReady = this.athletes.every((athlete) => !this.isLocal(athlete.team) || this.isInPlace(athlete));
        if (!isReady && elapsed <= SETUP_SECONDS.max) return;
        if (!this.isServerLate) return this.enter("serving");
        if (this.humanTeam && this.server === this.human) this.humanTeam.isHumanGuided = true;
        return;
      }
      case "serving":
        if (this.serveRemaining === 0 && this.isLocal(this.rally.server)) {
          this.decide({ winner: getOpponent(this.rally.server), reason: "serveClock" });
        }
        return;
      case "point": {
        if (elapsed < POINT_SECONDS) return;
        const { isMatchOver, isSetOver } = this.lastPoint!.result;
        if (isMatchOver) return this.enter("finished");
        if (isSetOver) return this.enter("setBreak");
        return this.startSetup();
      }
      case "setBreak":
        if (elapsed < SET_BREAK_SECONDS) return;
        this.scoreboard.startNextSet();
        this.startSetup();
    }
  }

  /**
   * Đội thắng ăn mừng, đội thua thất vọng; điểm kết thúc trận thì là mừng chiến thắng. Chỉ là hình ảnh:
   * đồng hồ trận đấu không chờ, và lệnh đi về đội hình hay bất cứ lệnh nào khác đều cắt ngang được.
   */
  private startCheers({ winner, result }: PointEvent) {
    const { now } = this;
    this.cheers = this.athletes.map((athlete) => ({
      athlete,
      kind: athlete.team !== winner ? "disappointed" : result.isMatchOver ? "victory" : "celebrate",
      // Lệch nhau theo tỉ lệ vàng nên không có hai người nào bắt đầu cùng một nhịp.
      at: now + CHEER.delay + ((athlete.order * 0.618 + athlete.team * 0.37) % 1) * CHEER.spread,
    }));
  }

  private cheer(now: number) {
    this.cheers = this.cheers.filter(({ athlete, kind, at }) => {
      if (now < at) return true;
      const { motion, control } = athlete;
      // Người chơi đang ra lệnh thì để yên cho họ.
      const isCommanding = athlete === this.human && (this.isSteering || control.charge !== null || control.key !== null);
      if (isCommanding || now > at + CHEER.patience) return false;
      motion.react(kind, now);
      return !motion.isReacting;
    });
  }

  /** Hết giờ mừng điểm: ai còn đang diễn thì thôi để về đội hình. */
  private endCheers() {
    this.cheers = [];
    for (const { motion } of this.athletes) if (motion.isReacting) motion.release(this.now);
  }

  /** Chỗ mỗi người phải về trước khi phát bóng. */
  getSetupSpot(athlete: Athlete): Spot {
    if (athlete === this.server) return SERVE_SPOT;
    const getSpot = athlete.team === this.rally.server ? getDefenceSpot : getReceiveSpot;
    return getSpot(athlete.station, this.size);
  }

  isInPlace(athlete: Athlete) {
    const { x, z } = athlete.motion.placement;
    const spot = this.getSetupSpot(athlete);
    return Math.hypot(spot.x - x, spot.z - z) < IN_PLACE;
  }

  private startSetup(isFirst = false) {
    const { serving, rotations } = this.scoreboard.score;
    this.rally = new RallyRules(serving);
    this.stopPlay();
    this.endCheers();
    this.flight = null;
    this.humanHitter = null;
    this.rallyIndex++;
    for (const athlete of this.athletes) {
      athlete.slot = getSlot(athlete.order, rotations[athlete.team], this.size);
      athlete.isStriking = false;
    }
    if (isFirst) {
      for (const athlete of this.athletes) {
        athlete.motion.moveTo({ ...this.getSetupSpot(athlete), yaw: FACING_NET });
        athlete.motion.rest = getClip("A02");
      }
    }
    this.carrier = this.server;
    this.ball.hold(this.getHoldPoint(this.server));
    this.syncMirror();
    this.enter("setup");
  }

  private keepServerBehindLine() {
    if (this.phase !== "serving") return;
    const { carrier, flight } = this;
    if (carrier) {
      if (this.isLocal(carrier.team) && !carrier.control.isServing) carrier.motion.placement.x = Math.max(SERVE_MIN_X, carrier.motion.placement.x);
      return;
    }
    // Tự tung bóng rồi chạy đà: chân chưa rời sàn thì chưa được bước qua vạch cuối sân.
    const tosser = flight?.kind === "toss" ? flight.hitter : null;
    if (tosser && this.isLocal(tosser.team) && tosser.control.isRunningUp) tosser.motion.placement.x = Math.max(SERVE_TAKEOFF_X, tosser.motion.placement.x);
  }

  /** Bóng đang nằm ở tay nào của người phát. */
  getGrip({ motion }: Athlete): ContactBy {
    return motion.current?.def.ball?.hold?.by ?? "leftPalm";
  }

  private getHoldPoint(athlete: Athlete) {
    const { motion, team } = athlete;
    const def = motion.current?.def ?? getClip("SV01");
    const point = toCourt(motion.placement, getContactPoint(getSolver(def).solve(motion.current?.time ?? 0), this.getGrip(athlete)));
    return turn(point, team);
  }

  /** Hai đầu mạng lệch nhau sau khi rớt tin: nhận tỉ số của đầu bên kia rồi vào pha kế tiếp. */
  adopt(score: Score, rallyIndex: number) {
    Object.assign(this.scoreboard.score, score);
    // Điểm vừa rồi là do đầu bên kia tính, nên thông báo cũ ở đây có thể đã sai.
    this.lastPoint = null;
    if (score.winner === null) {
      this.rallyIndex = rallyIndex - 1;
      return this.startSetup();
    }
    this.rallyIndex = rallyIndex;
    this.stopPlay();
    this.endCheers();
    this.enter("finished");
  }

  // ───── Bóng ─────

  private track({ owner, ...flight }: Pick<Flight, "hitter" | "kind" | "hintFrom"> & { owner?: TeamId }) {
    const { path, landing } = predictFlight(this.ball);
    this.interruptedSteps = this.flight ? this.ballSteps - this.flight.startStep : 0;
    this.flight = {
      ...flight, landing, startStep: this.ballSteps,
      id: ++this.flightCount,
      paths: [path, path.map((point) => turn(point.clone(), 1))],
      owner: owner ?? (landing ? getSide(landing.point.x) : (this.rally.team ?? this.rally.server)),
    };
  }

  /** `owner` chỉ có khi tin đến từ đầu bên kia: bên đó đã quyết định ai theo dõi đường bóng này. */
  private launch(launch: Launch, flight: Pick<Flight, "hitter" | "kind"> & { owner?: TeamId }) {
    this.carrier = null;
    this.ball.launch(launch);
    this.lastX = launch.position.x;
    this.isBallDead = false;
    this.deflectedBy = null;
    this.unclaimed = null;
    // Bóng ở máy này đã chạm sàn nhưng bên kia báo là họ cứu được: vệt vừa rồi không có thật.
    this.clearMark();
    this.ballRate = 1;
    this.launches++;
    this.syncMirror();
    this.track({ ...flight, hintFrom: this.now });
  }

  tossBall(athlete: Athlete, to: Vector3, duration: number) {
    const position = this.balls[athlete.team].position.clone();
    const steps = Math.round(duration / FIXED_STEP);
    const launch = this.toCourtLaunch({ position, velocity: solveLaunchVelocity(position, to, steps * FIXED_STEP, this.config), toss: true }, athlete.team);
    this.applyToss(athlete, launch);
    this.link?.onToss(athlete, launch);
  }

  applyToss(athlete: Athlete, launch: Launch) {
    if (this.phase === "setup") this.enter("serving");
    this.launch(launch, { hitter: athlete, kind: "toss" });
  }

  /** `planShot` tính theo hệ trục của đội vừa đánh. */
  private toCourtLaunch({ position, velocity, spin, ...rest }: Launch, team: TeamId): Launch {
    return { ...rest, position: turn(position, team), velocity: turn(velocity, team), spin: spin && turn(spin, team) };
  }

  hitBall(athlete: Athlete, { kind, shot, power, grade }: BallHit) {
    const { team } = athlete;
    athlete.isStriking = false;
    this.passThrough();
    if (this.isBallDead) return;
    const launch = this.toCourtLaunch(planShot(this.balls[team].position.clone(), shot, this.config, this.netHeight, grade !== "late"), team);
    const hit: HitEvent = {
      kind, actor: this.athletes.indexOf(athlete), point: this.ball.position.clone(),
      incoming: this.ball.velocity.clone(), outgoing: launch.velocity.clone(), power, grade,
    };
    const verdict = this.applyHit(athlete, launch, hit);
    this.link?.onHit(athlete, hit, launch);
    if (verdict) this.decide(verdict);
  }

  /** Cú chạm đã xảy ra, ở đây hoặc ở đầu bên kia: đổi đường bóng và đếm chạm. */
  applyHit(athlete: Athlete, launch: Launch, hit: HitEvent, owner?: TeamId): Verdict | null {
    // Bóng đã đổi hướng nên những cánh tay khác đang vung tới chỗ cũ đều trượt.
    for (const other of this.athletes) {
      if (other === athlete) continue;
      if (other.isStriking) other.control.dropContact();
      other.isStriking = false;
    }
    this.launch(launch, { hitter: athlete, kind: hit.kind, owner });
    if (this.phase === "serving" || this.phase === "setup") this.enter("rally");
    const verdict = this.rally.hit(athlete.team, athlete.order, hit.kind);
    if (athlete === this.human) {
      this.humanHitter = athlete;
      if (verdict === null) this.stats.touches++;
      if (verdict === null && hit.grade === "perfect") this.stats.perfects++;
    } else if (athlete === this.humanHitter) this.humanHitter = null;
    this.onHit?.(hit, athlete, verdict === null);
    return verdict;
  }

  private trackRebound(by: "player" | "net") {
    this.deflectedBy = null;
    const { flight } = this;
    if (this.isBallDead || !flight) return;
    // Đường bóng đang do đầu bên kia theo dõi thì chỉ vẽ lại, ai theo dõi tiếp là do bên đó quyết.
    const isOurs = this.isLocal(flight.owner);
    this.track({ hitter: flight.hitter, kind: "rebound", hintFrom: flight.hintFrom, owner: isOurs ? undefined : flight.owner });
    if (isOurs && (by === "player" || this.flight!.owner !== flight.owner)) this.link?.onRebound(this.getLaunch());
  }

  /** Trạng thái hiện tại của bóng, đủ để đầu bên kia dựng lại đường bay. */
  private getLaunch(): Launch {
    const { position, velocity, spin, float } = this.ball;
    return { position: position.clone(), velocity: velocity.clone(), spin: spin.clone(), float };
  }

  applyRebound(launch: Launch, owner: TeamId, isTouch: boolean) {
    const hitter = this.flight?.hitter ?? null;
    if (isTouch) this.onBodyHit?.(launch.position, this.ball.velocity);
    if (isTouch && this.rally.team !== null) this.rally.deflect(getOpponent(this.rally.team));
    this.launch(launch, { hitter, kind: "rebound", owner });
  }

  private watchNet() {
    const { position } = this.ball;
    if (this.lastX === 0 || Math.sign(position.x) === Math.sign(this.lastX)) return;
    this.judge(this.rally.cross(position.y, position.z, this.netHeight));
  }

  private handleContact({ surface, point, speed, ...contact }: BallContact) {
    const isLanding = surface === "floor" && !this.isBallDead;
    if (isLanding) {
      this.landedAt = this.now;
      this.ballMark = readBallMark(point, this.now);
    }
    if (surface === "floor") this.showAwaitedMark();
    this.onContact?.({ surface, point, speed, inBounds: contact.inBounds, isLanding });
    if (surface === "player") this.onBodyHit?.(point, this.incoming);
    if (this.isBallDead) return;
    if (surface === "player" && this.rally.team !== null) {
      this.rally.deflect(getOpponent(this.rally.team));
      // Chỉ đối thủ chạm bóng mới cho xem lại điểm rơi; bóng sượt qua người đội mình thì vòng báo đã tắt không hiện lại.
      if (this.flight && this.rally.team !== this.human?.team) this.flight.hintFrom = this.now;
    }
    if (surface === "player" || (surface === "net" && this.deflectedBy !== "player")) this.deflectedBy = surface;
    this.judge(this.rally.contact({ surface, point, inBounds: contact.inBounds }));
  }

  /** Chỉ đội đang theo dõi đường bóng được phán quyết, nên hai đầu mạng không bao giờ cãi nhau. */
  private judge(verdict: Verdict | null) {
    if (!verdict || !this.flight) return;
    if (this.isLocal(this.flight.owner)) this.decide(verdict);
    else this.unclaimed ??= { verdict, at: this.now };
  }

  private decide(verdict: Verdict) {
    if (this.phase !== "rally" && this.phase !== "serving") return;
    this.link?.onVerdict(verdict);
    this.applyVerdict(verdict);
  }

  /**
   * `mark` chỉ có khi phán quyết đến từ máy bên kia: vệt bóng của họ (null là pha đó không có vệt) thay cho
   * vệt máy này tự tính, để hai đội xem cùng một vệt. Bóng ở đây chưa chạm sàn thì chờ nó chạm rồi mới hiện.
   */
  applyVerdict({ winner, reason }: Verdict, mark?: MarkSpot | null) {
    if (mark !== undefined) {
      const landedAt = this.ballMark?.at;
      this.clearMark();
      if (mark && landedAt !== undefined) this.ballMark = adoptBallMark(mark, landedAt);
      else if (mark) this.awaitedMark = { mark: adoptBallMark(mark, this.now), until: this.now + MARK_WAIT_SECONDS };
    }
    const isEarned = reason === "kill" || reason === "ace" || reason === "block";
    this.stopPlay();
    this.carrier = null;
    const scorer = isEarned ? (this.flight?.hitter ?? null) : null;
    const culprit = isEarned ? null : this.getCulprit(getOpponent(winner));
    // Bóng chưa được phát đi mà đã mất điểm (tung hỏng, quá giờ) thì lỗi thuộc về người chơi nếu họ đang cầm bóng phát.
    const isOwn = (athlete: Athlete | null) => athlete !== null && (athlete === this.humanHitter || (this.rally.team === null && athlete === this.human));
    if (isOwn(scorer)) this.stats[reason === "ace" ? "aces" : reason === "block" ? "blocks" : "kills"]++;
    if (isOwn(culprit)) this.stats.faults++;
    this.lastPoint = { winner, reason, scorer, culprit, result: this.scoreboard.award(winner) };
    // Có đội ghi điểm là mọi người lấy lại đủ thể lực cho pha sau.
    for (const { control } of this.athletes) control.stamina.reset();
    this.enter("point");
    this.startCheers(this.lastPoint);
    this.onPoint?.(this.lastPoint);
  }
}
