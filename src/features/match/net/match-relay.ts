import { MathUtils, Vector3 } from "three";
import { FIXED_STEP, type Launch } from "@/features/ball/ball-simulation";
import type { ActorMotion } from "@/features/gameplay/actor-motion";
import { CLIPS, HELPER_CLIPS } from "@/features/player/clips";
import type { Grade, HitEvent, HitKind } from "@/features/vfx/events";
import type { Athlete } from "../athlete";
import type { Score } from "../match-rules";
import type { MatchLink, MatchWorld } from "../match-world";
import { getOpponent } from "../sides";
import type { NetBody, NetMessage, Triple, WireLaunch, WirePose, WireScore } from "./messages";

const { clamp, damp } = MathUtils;
/** Tư thế gửi thưa thôi, giữa hai lần bên nhận tự ngoại suy theo vận tốc. */
const POSE_SECONDS = 1 / 12;
/** Đổi động tác thì gửi ngay, nhưng không dày hơn mức này. */
const MIN_POSE_SECONDS = 0.035;
/** Hết trận mà bên kia chưa biết kết quả thì chỉ nhắc lại thưa thớt, để đỡ tốn hạn mức tin nhắn. */
const FINISHED_POSE_SECONDS = 1;
/** Mất tin lâu hơn mức này thì người ở xa đứng lại thay vì chạy tiếp vô định. */
const MAX_EXTRAPOLATION = 0.3;
const MAX_ROUND_TRIP = 0.6;
/** Lệch pha bóng hoặc lệch tỉ số quá lâu thì xin lại tỉ số. */
const OUT_OF_STEP_SECONDS = 1.5;
/** Bóng bay sang sân bên kia được đỡ ở khoảng độ cao này. */
const TOUCH_HEIGHT = 1;

const KNOWN_CLIPS = new Map([...CLIPS, ...HELPER_CLIPS].map((def) => [def.id, def]));

const round = (value: number) => Math.round(value * 1000) / 1000;
const pack = ({ x, y, z }: Vector3): Triple => [round(x), round(y), round(z)];
const packLaunch = ({ position, velocity, spin, float = 0 }: Launch): WireLaunch => ({
  p: pack(position), v: pack(velocity), s: spin ? pack(spin) : [0, 0, 0], f: round(float),
});
/** Hai máy dùng chung hệ trục sân, nên toạ độ nhận về dùng được ngay, không phải lật. */
const unpack = (value: Triple) => new Vector3(...value);

const packScore = ({ points, sets, rotations, serving }: Score): WireScore => [...points, ...sets, ...rotations, serving];

/** Người ở xa: nhận tư thế thưa thớt rồi tự chạy tiếp giữa hai lần nhận. */
class Puppet {
  private pose: WirePose | null = null;
  private receivedAt = 0;

  constructor(private readonly motion: ActorMotion) {}

  receive(pose: WirePose, now: number) {
    if ([pose.c?.[0], pose.o?.[0]].some((id) => id !== undefined && !KNOWN_CLIPS.has(id))) return;
    this.pose = pose;
    this.receivedAt = now;
  }

  tick(now: number) {
    const { motion, pose } = this;
    if (pose) {
      const age = Math.min(now - this.receivedAt, MAX_EXTRAPOLATION);
      const isStale = now - this.receivedAt > MAX_EXTRAPOLATION;
      const [x, z, yaw, vx, vz] = pose.at;
      const { placement } = motion;
      if (pose.c) {
        const def = KNOWN_CLIPS.get(pose.c[0])!;
        motion.pose(def, clamp(pose.c[1] + age * pose.c[2], 0, def.duration), now, 0.1);
        placement.yaw += Math.atan2(Math.sin(yaw - placement.yaw), Math.cos(yaw - placement.yaw)) * (1 - Math.exp(-16 * FIXED_STEP));
      } else {
        // Ăn mừng hay thất vọng là do máy này tự suy ra từ kết quả pha bóng; người ở xa đi hoặc ra đòn thì nó tự tắt.
        if (!motion.isReacting) motion.release(now, 0.2);
        motion.facing = yaw;
      }
      motion.airLift = pose.l && Math.max(0, pose.l[0] + pose.l[1] * age - 4.9 * age * age);
      motion.overlay = pose.o && { def: KNOWN_CLIPS.get(pose.o[0])!, time: pose.o[1] };
      motion.steer(isStale ? 0 : vx, isStale ? 0 : vz);
      placement.x = damp(placement.x, x + vx * age, 12, FIXED_STEP);
      placement.z = damp(placement.z, z + vz * age, 12, FIXED_STEP);
    }
    motion.update(now, FIXED_STEP);
  }
}

type Trace = { x: number; z: number; lift: number | null; clip: string | null; clipTime: number; cut: number };

/**
 * Nối hai `MatchWorld` chạy ở hai máy thành một trận. Mỗi máy tự điều khiển đội
 * mình và theo dõi quả bóng đang bay về phía mình; bên kia chỉ nhận kết quả.
 *
 * Hai máy dùng chung một hệ trục sân và chung số đội (chủ phòng là đội 0 ở nửa sân +X), nên vị trí bóng,
 * vận tốc, tỉ số và phán quyết đi qua mạng nguyên vẹn: không bên nào phải lật theo góc nhìn của mình.
 *
 * Mất tin thì hai máy có thể phán quyết khác nhau. Tư thế nào gửi đi cũng kèm tỉ số
 * nên chỗ lệch lộ ra ngay ở pha sau, và khi đó khách theo tỉ số của chủ phòng.
 */
export class MatchRelay implements MatchLink {
  /** Bóng vừa được đặt lại theo tin nhận được, kèm chỗ đang hiển thị trước đó. */
  onCorrection: ((from: Vector3) => void) | null = null;
  /** Thời gian đi và về giữa hai máy, giây. */
  roundTrip = 0.1;

  private readonly locals: Athlete[];
  private readonly remotes: Athlete[];
  private readonly puppets: Puppet[];
  private readonly traces: Trace[];
  private sentAt = -Infinity;
  /** Tỉ số vừa đổi vì chuyện ở bên này: báo ngay ở bước kế tiếp, không đợi tới nhịp. */
  private isUrgent = false;
  private sentCuts: number[] = [];
  /** Số lần bóng đã đổi hướng trong pha này, để phát hiện hai bên cùng chạm một lúc. */
  private sequence = 0;
  /** Lần bên này làm bóng đổi hướng gần nhất: số thứ tự, và đường bóng trước đó đã bay được bao nhiêu bước. */
  private own = { q: 0, n: 0 };
  private rally = 0;
  private outOfStepAt: number | null = null;
  /** Tỉ số trong tư thế nhận được gần nhất. */
  private peerScore: WireScore | null = null;

  constructor(
    private readonly world: MatchWorld,
    /** Hai bên chạm bóng ở đúng cùng một bước thì giữ cú chạm của chủ phòng; lệch tỉ số thì theo chủ phòng. */
    private readonly isHost: boolean,
    private readonly send: (message: NetBody) => void,
  ) {
    const remote = world.remote ?? 1;
    this.locals = world.teams[getOpponent(remote)];
    this.remotes = world.teams[remote];
    this.puppets = this.remotes.map(({ motion }) => new Puppet(motion));
    this.traces = this.locals.map((athlete) => this.trace(athlete));
    world.link = this;
  }

  // ───── Gửi đi ─────

  private trace({ motion }: Athlete): Trace {
    const { placement: { x, z }, current, cut, airLift } = motion;
    return { x, z, lift: airLift, clip: current?.def.id ?? null, clipTime: current?.time ?? 0, cut };
  }

  private packPose({ motion }: Athlete, last: Trace): WirePose {
    const { placement: { x, z, yaw }, current, airLift, overlay } = motion;
    const perSecond = (value: number) => round(value / FIXED_STEP);
    const isSameClip = current?.def.id === last.clip;
    return {
      at: [round(x), round(z), round(yaw), clamp(perSecond(x - last.x), -9, 9), clamp(perSecond(z - last.z), -9, 9)],
      // Động tác cảm xúc không gửi đi: đầu bên kia tự cho người này ăn mừng khi nhận được kết quả pha bóng.
      c: current && !motion.isReacting ? [current.def.id, round(current.time), isSameClip ? clamp(perSecond(current.time - last.clipTime), 0, 2) : 1] : null,
      l: airLift === null ? null : [round(airLift), last.lift === null ? 0 : clamp(perSecond(airLift - last.lift), -9, 9)],
      o: overlay && [overlay.def.id, round(overlay.time)],
    };
  }

  /** Vừa bước vào pha mới thì đếm lại từ đầu. */
  private syncRally() {
    if (this.rally === this.world.rallyIndex) return;
    this.rally = this.world.rallyIndex;
    this.sequence = 0;
    this.own = { q: 0, n: 0 };
  }

  private nextSequence() {
    this.syncRally();
    return ++this.sequence;
  }

  /** Bên này vừa làm bóng đổi hướng: ghi lại để phân xử nếu bên kia cũng chạm đúng quả bóng đó. */
  private claim() {
    this.own = { q: this.nextSequence(), n: this.world.interruptedSteps };
    return this.own;
  }

  tick() {
    const { world } = this;
    const { now } = world;
    this.syncRally();
    this.puppets.forEach((puppet) => puppet.tick(now));
    const hasNewClip = this.locals.some(({ motion }, i) => motion.cut !== this.sentCuts[i]);
    const isFinished = world.phase === "finished";
    const wait = isFinished ? FINISHED_POSE_SECONDS : hasNewClip ? MIN_POSE_SECONDS : POSE_SECONDS;
    // Bên kia cũng đã biết kết quả thì thôi hẳn, ngồi xem kết quả không tốn tin nào.
    const isSettled = isFinished && this.peerScore !== null && this.hasSameScore(this.peerScore);
    if (this.isUrgent || (!isSettled && now - this.sentAt >= wait)) {
      this.isUrgent = false;
      this.sentAt = now;
      this.sentCuts = this.locals.map(({ motion }) => motion.cut);
      const { lastPoint, scoreboard, ballMark } = world;
      const hasVerdict = this.isRallyOver && lastPoint !== null;
      this.send({
        t: "pose", r: world.rallyIndex, s: packScore(scoreboard.score), v: hasVerdict ? [lastPoint.winner, lastPoint.reason] : null,
        spot: hasVerdict && ballMark ? [round(ballMark.x), round(ballMark.z), ballMark.inBounds] : null,
        a: this.locals.map((athlete, i) => this.packPose(athlete, this.traces[i])),
      });
    }
    this.locals.forEach((athlete, i) => {
      this.traces[i] = this.trace(athlete);
    });
    if (this.outOfStepAt !== null && now - this.outOfStepAt > OUT_OF_STEP_SECONDS) {
      this.outOfStepAt = now;
      this.send({ t: "ask" });
    }
  }

  /**
   * Bên kia nhận tin muộn nửa vòng rồi trả lời muộn nửa vòng nữa. Bóng ở đây bay chậm lại đúng
   * chừng ấy, để tới tay họ vừa lúc tin về cú chạm của họ tới nơi.
   */
  private slowDown() {
    const { world } = this;
    const { flight } = world;
    if (!flight || flight.owner !== world.remote) return;
    const path = flight.paths[world.remote];
    const touch = path.findIndex(({ x, y }, i) => x > 0.3 && y < TOUCH_HEIGHT && i > 0 && path[i - 1].y >= y);
    const seconds = Math.max(0.15, (touch < 0 ? path.length : touch) * FIXED_STEP);
    world.ballRate = seconds / (seconds + Math.min(this.roundTrip, MAX_ROUND_TRIP));
  }

  onHit(athlete: Athlete, { kind, incoming, power, grade }: HitEvent, launch: Launch) {
    this.send({
      t: "hit", r: this.world.rallyIndex, ...this.claim(), o: athlete.order, k: kind, b: packLaunch(launch), i: pack(incoming),
      p: round(power), g: grade ?? null, w: this.world.flight!.owner,
    });
    this.slowDown();
  }

  onToss(athlete: Athlete, launch: Launch) {
    this.send({ t: "toss", r: this.world.rallyIndex, q: this.nextSequence(), o: athlete.order, b: packLaunch(launch) });
  }

  onRebound(launch: Launch) {
    this.send({ t: "turn", r: this.world.rallyIndex, ...this.claim(), b: packLaunch(launch), w: this.world.flight!.owner, touch: this.world.rally.lastKind === "body" });
    this.slowDown();
  }

  /** Phán quyết đi kèm mọi tư thế cho tới pha sau nên không cần tin riêng, lạc một tin cũng không sao. */
  onVerdict() {
    this.isUrgent = true;
  }

  // ───── Nhận về ─────

  receive(message: NetMessage) {
    const { world } = this;
    this.syncRally();
    switch (message.t) {
      case "pose":
        message.a.forEach((pose, i) => this.puppets[i]?.receive(pose, world.now));
        this.peerScore = message.s;
        if (message.v && message.r === world.rallyIndex && !this.isRallyOver) {
          const { spot } = message;
          world.applyVerdict({ winner: message.v[0], reason: message.v[1] }, spot && { x: spot[0], z: spot[1], inBounds: spot[2] });
        }
        // Có thể chỉ do trễ, nên đợi một chút rồi mới hỏi.
        if (this.isOutOfStep(message)) this.outOfStepAt ??= world.now;
        else this.outOfStepAt = null;
        return;
      case "toss": {
        const server = this.remotes[message.o];
        if (!server || !this.accept(message) || world.server !== server || world.phase === "rally") return;
        return this.correct(() => world.applyToss(server, { ...this.unpackLaunch(message.b), toss: true }));
      }
      case "hit": {
        const hitter = this.remotes[message.o];
        if (!hitter || !this.accept(message)) return;
        const launch = this.unpackLaunch(message.b);
        const hit: HitEvent = {
          kind: message.k as HitKind, actor: world.athletes.indexOf(hitter), point: launch.position.clone(), incoming: unpack(message.i),
          outgoing: launch.velocity.clone(), power: clamp(message.p, 0, 1), grade: (message.g as Grade | null) ?? undefined,
        };
        return this.correct(() => world.applyHit(hitter, launch, hit, message.w));
      }
      case "turn":
        if (world.phase !== "rally" || !this.accept(message)) return;
        return this.correct(() => world.applyRebound(this.unpackLaunch(message.b), message.w, message.touch));
      case "ask":
        // Giữa hai pha thì tỉ số sắp đổi; bên kia sẽ hỏi lại khi pha mới đã bắt đầu.
        if (world.phase === "point" || world.phase === "setBreak") return;
        return this.send({ t: "state", r: world.rallyIndex, q: this.sequence, score: world.scoreboard.score });
      case "state":
        if (!this.isOutOfStep({ r: message.r, s: packScore(message.score), v: null })) return;
        this.outOfStepAt = null;
        world.adopt(message.score, message.r);
        this.rally = world.rallyIndex;
        this.sequence = message.q;
        this.own = { q: 0, n: 0 };
        this.isUrgent = true;
    }
  }

  /** Pha bóng này đã có phán quyết. */
  private get isRallyOver() {
    const { phase } = this.world;
    return phase === "point" || phase === "setBreak" || phase === "finished";
  }

  private hasSameScore(theirs: WireScore) {
    return packScore(this.world.scoreboard.score).every((value, i) => value === theirs[i]);
  }

  /**
   * Bên này đang sai và phải theo bên kia. Khách luôn theo tỉ số của chủ phòng; chủ phòng chỉ theo khách
   * khi lỡ mất hẳn kết quả của một pha, và đã xong trận thì không tin nhắn nào mở lại được.
   */
  private isOutOfStep({ r, s, v }: { r: number; s: WireScore; v: unknown }) {
    const { rallyIndex, scoreboard: { format } } = this.world;
    if (this.isHost) return r > rallyIndex && !this.isRallyOver;
    const isHostDone = Math.max(s[2], s[3]) >= format.setsToWin;
    // Một bên vừa có phán quyết thì tỉ số lệch chỉ vì bên kia chưa nghe tin, nên chỉ so khi pha đó còn mở ở cả hai.
    if (isHostDone || (r === rallyIndex && v === null && !this.isRallyOver)) return !this.hasSameScore(s);
    return r > rallyIndex;
  }

  /**
   * Tin về bóng chỉ dùng được khi nói về đúng pha này và chưa bị cú chạm khác vượt mặt. Cùng số thứ tự nghĩa là
   * hai bên cùng chạm một quả bóng trước khi nghe tin của nhau: ai chạm sớm hơn trên đường bóng đó (`n` nhỏ hơn)
   * thì cú chạm của người đó được giữ, bên còn lại bỏ cú của mình mà theo. Hai máy so cùng hai con số nên luôn
   * ra cùng một kết quả. Trùng cả `n`, hoặc tin không có `n` (tung bóng), thì giữ cú của chủ phòng.
   */
  private accept({ r, q, n }: { r: number; q: number; n?: number }) {
    if (r !== this.world.rallyIndex || this.isRallyOver) return false;
    if (q < this.sequence) return false;
    if (q === this.sequence) {
      const mine = this.own.q === q ? this.own.n : null;
      const isTheirsFirst = n !== undefined && mine !== null && n !== mine ? n < mine : !this.isHost;
      if (!isTheirsFirst) return false;
    }
    this.sequence = q;
    return true;
  }

  private correct(apply: () => void) {
    const from = this.world.ball.position.clone();
    apply();
    this.onCorrection?.(from);
  }

  private unpackLaunch({ p, v, s, f }: WireLaunch): Launch {
    return { position: unpack(p), velocity: unpack(v), spin: unpack(s), float: clamp(f, 0, 1) };
  }
}
