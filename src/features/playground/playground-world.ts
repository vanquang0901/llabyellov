import { MathUtils, Vector3 } from "three";
import { BALL_CONFIG, type BallConfig } from "@/features/ball/ball-config";
import { BallSimulation, FIXED_STEP, type BallContact } from "@/features/ball/ball-simulation";
import { solveLaunchVelocity } from "@/features/ball/ballistics";
import { createArenaColliders, type Collider } from "@/features/ball/colliders";
import type { ClipDef, ContactBy, Role, Shot } from "@/features/player/clip-types";
import { getClip } from "@/features/player/clips";
import { getContactPoint } from "@/features/player/solve-pose";
import type { FeedbackEvent, HitEvent } from "@/features/vfx/events";
import { ActorMotion, type Segment } from "@/features/gameplay/actor-motion";
import { readBallMark, type BallMark } from "@/features/gameplay/ball-mark";
import { getSolver, getTouchPoint } from "@/features/gameplay/clip-library";
import { LANDING_HINT_SECONDS, type BallHit, type Court, type Duty } from "@/features/gameplay/court";
import type { Stick } from "@/features/gameplay/input/controllable";
import { Coach } from "./coach";
import type { ExperimentId } from "./experiment-list";
import { LAUNCHES } from "./experiments";
import type { FeedId } from "./feeds";
import { isOutside, predictFlight, predictLaunch, predictRoll, type Landing } from "@/features/gameplay/flight-path";
import { FACING_NET, getStation, toCourt } from "@/features/gameplay/placement";
import { planAction, type ActionPlan } from "./plan-action";
import { PlayerControl } from "@/features/gameplay/player-control";
import { Referee } from "./referee";
import { planDelivery } from "./rivals";
import { planShot } from "@/features/gameplay/shot";
import { seededRandom } from "@/lib/random";

export const MAX_PARTNERS = 5;

/** Sau khi chạm bóng, tay chưa được tính là vật cản để bóng không dội lại lần hai. */
const RELEASE_TIME = 0.25;
const REPEAT_PAUSE = 0.9;
/** Lùi đủ xa để cú phát nhảy chạy đà dài nhất (2,4 m) vẫn bật lên từ sau vạch cuối sân (9 m). */
const SERVE_SPOT_X = 11.5;
const PICK_UP = { reach: 3, speed: 4.8 };

export type TouchEvent = { by: "hand" | BallContact["surface"]; point: Vector3; speed: number; inBounds?: boolean; isLanding?: boolean };

type Carry = { actor: ActorMotion; by: ContactBy };

/**
 * Sân thử: một đồng hồ duy nhất ở bước 1/240 giây điều khiển cả người lẫn bóng,
 * nên tay luôn chạm bóng đúng khung hình ở mọi tốc độ phát.
 */
export class PlaygroundWorld implements Court {
  readonly config: BallConfig = { ...BALL_CONFIG };
  readonly ball: BallSimulation;
  readonly player = new ActorMotion();
  readonly partners = Array.from({ length: MAX_PARTNERS }, () => new ActorMotion());
  partnerCount = 0;
  /** Đối thủ bên kia lưới, chỉ xuất hiện khi được gọi giao bóng. */
  readonly rival = new ActorMotion();
  isRivalShown = false;
  /** Người chơi, các đồng đội rồi tới đối thủ; thứ tự này dùng chung với phần hiển thị. */
  readonly actors = [this.player, ...this.partners, this.rival];
  readonly control = new PlayerControl(this, this.player);
  /** Người hướng dẫn của tab Tập: giao bóng liên tục cho một đòn và chấm từng lần. */
  readonly coach = new Coach(this);
  time = 0;
  netHeight = 2.43;
  /** Vai đang tập, quyết định luật cho phép những đòn nào; null là chơi tự do. */
  role: Role | null = null;

  action: ClipDef | null = null;
  withBall = true;
  isRepeating = false;
  carry: Carry | null = null;
  lastTouch: TouchEvent | null = null;
  /** Điểm rơi của đường bóng hiện tại và lúc cú chạm tạo ra nó. */
  landing: (Landing & { since: number }) | null = null;
  /** Độ cao đỉnh của lần nảy gần nhất, tính tới đáy bóng. */
  bounceHeight = 0;
  /** Lần chạm sàn đầu tiên gần nhất. */
  landedAt = -Infinity;
  /** Vệt bóng của quả vừa rơi, giữ trên sàn tới khi có cú đánh hay quả bóng mới. */
  ballMark: BallMark | null = null;
  /** Tăng mỗi khi bóng bắt đầu một đường bay mới. */
  flight = 0;
  /** Bóng đã chạm sàn trong lượt này. Chân người đụng vào cũng không làm nó sống lại. */
  isBallDead = true;
  /** Đã chạm vật ngoài sân, nên rơi vào trong vạch cũng là bóng hỏng. */
  private isBallOut = false;
  onTouch: ((touch: TouchEvent) => void) | null = null;
  onHit: ((hit: HitEvent) => void) | null = null;
  onFeedback: ((feedback: FeedbackEvent) => void) | null = null;

  private ticks = 0;
  private events: { tick: number; run: () => void }[] = [];
  private immuneUntil = 0;
  private bodies: Collider[] = [];
  private isMeasuringBounce = false;
  private feedCount = 0;
  /** Đường bóng hiện tại, tính một lần khi bóng đổi hướng; `tick` là bước ứng với phần tử đầu tiên. */
  private path: { points: Vector3[]; tick: number } = { points: [], tick: 0 };
  /** Đang diễn mẫu một động tác, người chơi chưa giành lại nhân vật. */
  isDrill = false;
  private isPickingUp = false;
  /** Lần đổi hướng gần nhất do lưới hoặc thân người: phải tính lại điểm rơi. */
  private deflection: { since: number; isFresh: boolean } | null = null;
  private readonly referee = new Referee();

  constructor() {
    const getNetHeight = () => this.netHeight;
    this.ball = new BallSimulation(this.config, createArenaColliders(getNetHeight), getNetHeight);
    this.ball.onContact = (contact) => this.handleContact(contact);
    Object.assign(this.control, { isContextual: true, isAssisted: true });
    this.control.random = seededRandom(1);
    this.reset();
  }

  /** Thời điểm của bước vật lý sắp chạy; mọi lệnh từ bàn phím và chuột tính từ đây. */
  get now() {
    return this.ticks * FIXED_STEP;
  }

  /** Người giao bóng đang lấy đà, bóng chưa bay sang. */
  get isAwaitingHit() {
    return !this.isPickingUp && this.events.length > 0;
  }

  get isBallInPlay() {
    return !this.carry && !["idle", "held", "deadBall"].includes(this.ball.state);
  }

  get isBallHeld() {
    return this.carry !== null;
  }

  isHeldBy(actor: ActorMotion) {
    return this.carry?.actor === actor;
  }

  getPath() {
    return this.path.points.slice(this.ticks - this.path.tick);
  }

  preview(from: Vector3, shot: Shot) {
    return predictLaunch(this.ball, planShot(from, shot, this.config, this.netHeight));
  }

  /** Tập một mình nên lúc nào cũng tính là hàng trước và được chạm bóng liên tiếp. */
  getDuty(): Duty {
    return { role: this.role, isFrontRow: true, hasJustTouched: false, touches: this.partnerCount > 0 ? 1 : 0, blockPartners: 0, isReceivingServe: false };
  }

  /** Điểm rơi trong khoảng thời gian còn được phép nhìn thấy. */
  get visibleLanding() {
    const { landing } = this;
    const remaining = landing ? landing.since + LANDING_HINT_SECONDS - this.now : 0;
    return landing && remaining > 0 ? { ...landing, remaining } : null;
  }

  /** Vật cản của cơ thể, do phần hiển thị cập nhật theo xương. */
  setBodies(bodies: Collider[]) {
    this.bodies = bodies;
  }

  reset() {
    this.coach.stop();
    this.clear();
    this.control.stamina.reset();
    this.player.moveTo({ x: 6, z: 0, yaw: FACING_NET });
    this.player.rest = getClip("A02");
    this.ball.place(new Vector3(4.4, this.config.radius, 1.6));
    this.isBallDead = true;
  }

  private clear() {
    this.ballMark = null;
    this.events = [];
    this.deflection = null;
    this.isBallOut = false;
    this.isDrill = false;
    this.isRivalShown = false;
    this.referee.reset();
    this.control.cancel();
    this.action = null;
    this.carry = null;
    this.landing = null;
    this.lastTouch = null;
    this.partnerCount = 0;
    this.immuneUntil = 0;
    this.isMeasuringBounce = false;
    this.isPickingUp = false;
    this.bounceHeight = 0;
    this.player.release(this.time, 0);
  }

  private at(time: number, run: () => void) {
    this.events.push({ tick: Math.max(this.ticks, Math.round(time / FIXED_STEP)), run });
    this.events.sort((a, b) => a.tick - b.tick);
  }

  tick() {
    while (this.events.length > 0 && this.events[0].tick <= this.ticks) this.events.shift()?.run();
    this.time = this.now;
    this.coach.tick();
    this.control.tick(this.time);
    this.player.update(this.time, FIXED_STEP);
    if (this.isRivalShown) this.rival.update(this.time, FIXED_STEP);
    for (let i = 0; i < this.partnerCount; i++) this.partners[i].update(this.time, FIXED_STEP);

    if (this.carry) this.ball.hold(this.getCarryPoint(this.carry));
    this.ball.bodies = this.time < this.immuneUntil || this.carry ? [] : this.bodies;
    if (this.deflection) this.deflection.isFresh = false;
    this.ball.step();
    this.keepOnFloor();
    // Bóng tỳ lưới thì chạm nhiều bước liền nhau; đợi rời ra rồi mới tính một lần.
    if (this.deflection && !this.deflection.isFresh) this.updateLanding(this.deflection.since, this.ticks + 1);
    if (this.isMeasuringBounce) {
      this.bounceHeight = Math.max(this.bounceHeight, this.ball.position.y - this.config.radius);
      if (this.ball.velocity.y < 0) this.isMeasuringBounce = false;
    }
    this.ticks++;
  }

  /** Chân đạp lên quả bóng đang nằm thì bóng đứng lại trên sàn, không bị đè lún xuống. */
  private keepOnFloor() {
    const { position } = this.ball;
    if (this.carry || !this.isBallDead || position.y > this.config.radius * 0.9) return;
    this.ball.place(position.clone().setY(this.config.radius));
  }

  // ───── Thử từng động tác ─────

  /** Đưa nhân vật tới vị trí thử rồi diễn động tác, bóng được giao đúng lúc. */
  perform(id: string) {
    const def = getClip(id);
    // Đang tập mà xem mẫu thì bài tập chỉ tạm ngưng, số liệu còn nguyên.
    this.coach.pause();
    this.clear();
    this.isDrill = true;
    this.action = def;
    if (def.loop) return this.performLoop(def);

    const plan = planAction(def, getStation(def), this.withBall);
    const start = this.now;
    const shifted = plan.actors.map((segments) => segments.map((segment): Segment => ({ ...segment, start: segment.start + start })));
    this.partnerCount = shifted.length - 1;
    [this.player, ...this.partners].forEach((actor, i) => {
      if (!shifted[i]) return;
      actor.moveTo(shifted[i][0].from);
      actor.rest = getClip("A02");
      actor.play(shifted[i]);
    });
    if (plan.ball) this.scheduleBall(plan, start, [this.player, ...this.partners]);
    else this.parkBall();
    if (id === "E12") this.at(start + 0.8, () => this.praise([{ id: "matchVictory", intensity: 1, point: this.getPlayerPoint() }]));
    this.at(start + plan.duration + REPEAT_PAUSE, () => {
      if (this.isRepeating) this.perform(id);
      else {
        this.isDrill = false;
        this.action = null;
      }
    });
  }

  private performLoop(def: ClipDef) {
    this.player.playLoop(def, getStation(def), this.now);
    if (this.withBall && def.ball?.hold) this.carry = { actor: this.player, by: def.ball.hold.by };
    else this.parkBall();
  }

  private parkBall() {
    this.ball.place(new Vector3(4.4, this.config.radius, 3.8));
    this.isBallDead = true;
  }

  private scheduleBall({ ball }: ActionPlan, start: number, actors: ActorMotion[]) {
    if (!ball) return;
    const { hold, floor, flights, contact } = ball;
    this.immuneUntil = Infinity;
    if (hold) this.carry = { actor: actors[hold.actor], by: hold.by };
    if (floor) this.ball.place(floor);
    if (!hold && !floor && flights[0]) this.ball.hold(flights[0].from);

    for (const { start: at, duration, from, to, isToss, passer } of flights) {
      this.at(start + at, () => {
        const incoming = this.ball.velocity.clone();
        this.carry = null;
        const steps = Math.round(duration / FIXED_STEP);
        this.launch({ position: from, velocity: solveLaunchVelocity(from, to, steps * FIXED_STEP, this.config), toss: isToss });
        // Bóng đang tới tay người chơi, điểm rơi lúc này không có ý nghĩa.
        this.landing = null;
        if (!passer) return;
        const { actor, kind } = passer;
        this.onHit?.({ kind, actor: this.actors.indexOf(actors[actor]), point: from.clone(), incoming, outgoing: this.ball.velocity.clone(), power: 0.7 });
      });
    }
    if (contact) {
      const target = flights.at(-1)?.to;
      this.at(start + contact.time, () => {
        if (target && this.ball.position.distanceTo(target) > 0.4) return;
        const [actor, { by, kind, shot }] = [actors[contact.actor], contact];
        if (shot) this.hitBall({ actor, by, kind, shot, power: 0.7 });
        else this.catchBall(actor, by);
      });
    }
  }

  private launch(launch: Parameters<BallSimulation["launch"]>[0]) {
    this.ball.launch(launch);
    this.ballMark = null;
    this.isBallDead = false;
    this.isBallOut = false;
    this.flight++;
    this.isMeasuringBounce = false;
    this.bounceHeight = 0;
    return this.updateLanding(this.now);
  }

  private updateLanding(since: number, tick = this.ticks) {
    this.deflection = null;
    const { path, landing } = predictFlight(this.ball);
    this.path = { points: path, tick };
    this.landing = landing && { ...landing, inBounds: landing.inBounds && !this.isBallOut, since };
    return path;
  }

  /** Thời khắc tay chạm bóng, dùng chung cho người chơi, đồng đội và đối thủ. */
  hitBall({ actor, kind, shot, power, grade }: BallHit) {
    const incoming = this.ball.velocity.clone();
    const point = this.ball.position.clone();
    this.carry = null;
    this.immuneUntil = this.now + RELEASE_TIME;
    const path = this.launch(planShot(point, shot, this.config, this.netHeight, grade !== "late"));
    // Người chơi biết mình vừa đánh đi đâu, vòng báo chỉ dành cho bóng người khác đánh tới.
    if (actor === this.player && !this.isDrill && this.landing) this.landing.since = -Infinity;
    const hit: HitEvent = { kind, actor: this.actors.indexOf(actor), point, incoming, outgoing: this.ball.velocity.clone(), power, grade };
    this.notify({ by: "hand", point: point.clone(), speed: incoming.length() });
    this.onHit?.(hit);
    // Tay chắn vươn qua lưới thì bóng đã ở phần sân bên kia ngay từ lúc chạm.
    const farSide = actor === this.rival ? 1 : -1;
    const crossing = path.find(({ x }) => x * farSide >= 0);
    const isOverNet = crossing !== undefined && crossing.y > this.netHeight;
    const isOnTarget = isOverNet && this.landing !== null && this.landing.inBounds && this.landing.point.x < 0;
    this.praise(this.referee.judgeHit(hit, actor !== this.rival, { isOverNet, isOnTarget }));
    // Tay người chơi vừa báo nhịp của đúng cú chạm này, kèm tên đòn đã dùng.
    if (actor === this.player && !this.isDrill) this.coach.noticeHit(this.control.timing?.label ?? "", grade, isOverNet);
  }

  private catchBall(actor: ActorMotion, by: ContactBy) {
    const speed = this.ball.velocity.length();
    this.carry = { actor, by };
    this.landing = null;
    this.notify({ by: "hand", point: this.ball.position.clone(), speed });
  }

  isShown(actor: ActorMotion) {
    if (actor === this.rival) return this.isRivalShown;
    return this.actors.indexOf(actor) <= this.partnerCount;
  }

  /** Người đứng gần `point` nhất trong số đang có mặt trên sân. */
  private getNearest({ x, z }: Vector3) {
    const getGap = ({ placement }: ActorMotion) => Math.hypot(placement.x - x, placement.z - z);
    return this.actors.filter((actor) => this.isShown(actor)).reduce((nearest, actor) => (getGap(actor) < getGap(nearest) ? actor : nearest));
  }

  private getPlayerPoint() {
    return new Vector3(this.player.placement.x, 0, this.player.placement.z);
  }

  private praise(feedback: FeedbackEvent[]) {
    for (const event of feedback) this.onFeedback?.(event);
  }

  private notify(touch: TouchEvent) {
    this.lastTouch = touch;
    this.onTouch?.(touch);
  }

  private handleContact({ surface, point, speed, ...contact }: BallContact) {
    const isLanding = surface === "floor" && !this.isBallDead;
    const inBounds = contact.inBounds && !this.isBallOut;
    if (surface === "floor") {
      if (isLanding) {
        this.landedAt = this.now;
        this.ballMark = readBallMark(point, this.now);
        // Bóng chạm sàn là hết một pha, như trong trận có đội ghi điểm: thể lực đầy lại.
        this.control.stamina.reset();
      }
      this.isBallDead = true;
      this.deflection = null;
      this.landing = null;
      this.bounceHeight = 0;
      this.isMeasuringBounce = speed > 0.5;
    } else if (!this.isBallDead) {
      this.isBallOut ||= isOutside(surface);
      // Chỉ cú chạm của đối thủ mới cho xem lại điểm rơi; lưới hay thân người nhà thì không.
      const isRival = surface === "player" && this.getNearest(point) === this.rival;
      this.deflection = { since: isRival ? this.now : (this.landing?.since ?? -Infinity), isFresh: true };
    }
    this.praise(this.referee.judgeContact({ surface, point, speed, inBounds, isLanding }));
    // Khi bóng lăn hoặc nảy lắt nhắt thì không ghi đè lần chạm đáng chú ý.
    if (surface !== "floor" || isLanding || speed > 1) this.notify({ by: surface, point, speed, inBounds, isLanding });
    if (isLanding) this.coach.noticeLanding(point, inBounds === true);
  }

  /** Điểm giữ bóng tính từ clip; phần hiển thị sẽ bám theo xương thật. */
  getCarryPoint({ actor, by }: Carry) {
    const def = actor.current?.def ?? getClip("SV01");
    return toCourt(actor.placement, getContactPoint(getSolver(def).solve(actor.current?.time ?? 0), by));
  }

  // ───── Chơi tự do ─────

  /** Hướng đi và tư thế người chơi đang giữ. */
  steer(stick: Stick) {
    if ((stick.x !== 0 || stick.z !== 0) && this.player.isLooping) this.takeControl();
    this.control.move(stick);
  }

  /** Người chơi ra lệnh trong lúc đang diễn mẫu: dừng diễn, trả nhân vật lại cho họ. */
  takeControl() {
    if (!this.isDrill) return;
    this.isDrill = false;
    this.events = [];
    this.action = null;
    this.partnerCount = 0;
    this.immuneUntil = 0;
    this.player.release(this.now);
    if (this.ball.state !== "held" || this.carry) return;
    this.launch({ position: this.ball.position.clone(), velocity: new Vector3() });
    this.landing = null;
  }

  /** Đang có cú chạm được hẹn trước nên tay chân không được cản bóng. */
  expectTouch() {
    this.immuneUntil = Infinity;
  }

  forgetTouch() {
    this.immuneUntil = this.now + RELEASE_TIME;
  }

  tossBall(to: Vector3, duration: number) {
    const position = this.ball.position.clone();
    const steps = Math.round(duration / FIXED_STEP);
    this.carry = null;
    this.expectTouch();
    this.launch({ position, velocity: solveLaunchVelocity(position, to, steps * FIXED_STEP, this.config), toss: true });
    this.landing = null;
  }

  dropBall() {
    if (!this.carry) return;
    const position = this.getCarryPoint(this.carry);
    this.carry = null;
    this.forgetTouch();
    this.launch({ position, velocity: new Vector3(-1, 1.2, 0) });
    this.landing = null;
  }

  /** Bóng chết nằm gần thì chạy tới nhặt lên. Trả về false nếu không có gì để nhặt. */
  pickUp(): boolean {
    const { ball, player } = this;
    if (this.carry || (this.isBallInPlay && !this.isBallDead)) return false;
    const def = getClip("E14");
    const { at, by } = def.ball?.contact ?? { at: 0, by: "palms" as const };
    const { x, z, yaw } = player.placement;
    const reach = toCourt({ x: 0, z: 0, yaw: FACING_NET }, getTouchPoint(def, by, at));
    const path = predictRoll(ball);
    const from = { x: 0, z: 0, yaw: FACING_NET };
    const index = path.findIndex((point, i) => {
      [from.x, from.z] = [point.x - reach.x, point.z - reach.z];
      const distance = Math.hypot(from.x - x, from.z - z);
      return point.y < reach.y + 0.1 && from.x > 0.3 && distance <= PICK_UP.reach && distance <= ((i + 1) * FIXED_STEP - at) * PICK_UP.speed;
    });
    if (index < 0) return false;

    const wait = (index + 1) * FIXED_STEP - at;
    player.play([
      { kind: "move", start: this.now, duration: Math.max(wait, FIXED_STEP), from: { x, z, yaw }, to: from, fade: 0 },
      { kind: "clip", def, start: this.now + wait, rate: 1, from, fade: 0.16 },
    ]);
    this.expectTouch();
    this.isPickingUp = true;
    this.at(this.now + wait + at, () => {
      this.isPickingUp = false;
      this.catchBall(player, by);
    });
    return true;
  }

  /** Người chơi tự gọi bóng: đối thủ đánh sang, đồng đội chuyền, hoặc trao tận tay để phát. Bài đang tập thì dừng. */
  feed(id: FeedId) {
    this.coach.stop();
    this.deliver(id);
  }

  // ───── Tập từng đòn ─────

  startExercise(id: string) {
    this.coach.start(id);
  }

  stopExercise() {
    this.coach.stop();
  }

  /** Bỏ quả đang dở, giao ngay quả kế tiếp của bài đang tập. */
  nextBall() {
    this.coach.next();
  }

  /**
   * Đưa bóng vào cuộc. `onPath` nhận đường bóng sẽ bay tới người chơi (tính trước khi người giao bóng chạm bóng),
   * để người hướng dẫn kịp đặt người chơi vào đúng tầm tay.
   */
  deliver(id: FeedId, onPath?: (path: Vector3[]) => void) {
    const { player } = this;
    this.takeControl();
    // Đang cầm hoặc đang tung bóng thì bỏ cú phát đó đi.
    if (this.carry?.actor === player || this.control.isServing) {
      this.control.cancel();
      player.release(this.now);
    } else if (this.isPickingUp) player.release(this.now);
    this.control.dropContact();
    this.events = [];
    this.carry = null;
    this.landing = null;
    this.ballMark = null;
    this.deflection = null;
    this.isPickingUp = false;
    this.partnerCount = 0;
    this.action = null;
    this.referee.reset();
    if (id === "ball") {
      this.control.cancel();
      player.release(this.now, 0);
      player.moveTo({ x: SERVE_SPOT_X, z: MathUtils.clamp(player.placement.z, -3.8, 3.8), yaw: FACING_NET });
      this.carry = { actor: player, by: "leftPalm" };
      this.landing = null;
      return;
    }
    const { def, station, isRival } = planDelivery(id, player.placement, this.feedCount++);
    const plan = planAction(def, station, true, isRival);
    const [shot, from] = [plan.ball?.contact?.shot, plan.ball?.flights.at(-1)?.to];
    if (onPath && shot && from) onPath(this.preview(from, shot).path);
    const actor = isRival ? this.rival : this.partners[0];
    if (isRival) this.isRivalShown = true;
    else this.partnerCount = 1;
    const start = this.now;
    const segments = plan.actors[0].map((segment): Segment => ({ ...segment, start: segment.start + start }));
    actor.moveTo(segments[0].from);
    actor.rest = getClip("A02");
    actor.facing = station.yaw;
    actor.play(segments);
    this.scheduleBall(plan, start, [actor]);
  }

  // ───── Thử bóng ─────

  runExperiment(id: ExperimentId) {
    this.coach.stop();
    this.clear();
    this.player.moveTo({ x: 6.4, z: -3.4, yaw: FACING_NET });
    this.launch(LAUNCHES[id](this.config, this.netHeight));
  }
}
