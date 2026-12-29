import type { Vector3 } from "three";
import { ActorMotion } from "@/features/gameplay/actor-motion";
import type { BallHit, Court, Duty } from "@/features/gameplay/court";
import type { Controllable } from "@/features/gameplay/input/controllable";
import type { Placement } from "@/features/gameplay/placement";
import type { TargetState } from "@/features/gameplay/play-state";
import type { Shot } from "@/features/player/clip-types";
import { PlayerControl } from "@/features/gameplay/player-control";
import type { Station } from "./formation";
import type { Member } from "./lineup";
import type { MatchWorld } from "./match-world";
import { turn, turnPlacement, turnPoint, type TeamId } from "./sides";

/**
 * Chuột và bàn phím chỉ điểm, chỉ hướng theo hệ trục sân, còn `control` tính theo hệ trục riêng của đội.
 * Lớp này đứng giữa cho người của đội 1: lật điểm ngắm và hướng lao người, mọi thứ khác chuyển thẳng.
 */
class TurnedInput implements Controllable {
  constructor(private readonly control: PlayerControl) {}

  get aim() {
    return turnPoint(this.control.aim, 1);
  }
  set aim(point) {
    this.control.aim = turnPoint(point, 1);
  }
  get key() {
    return this.control.key;
  }
  set key(key) {
    this.control.key = key;
  }
  get charge() {
    return this.control.charge;
  }
  get isHolding() {
    return this.control.isHolding;
  }
  getSkill: Controllable["getSkill"] = (button) => this.control.getSkill(button);
  press: Controllable["press"] = (button) => this.control.press(button);
  release: Controllable["release"] = (button) => this.control.release(button);
  startJump = () => this.control.startJump();
  dive: Controllable["dive"] = (direction) => this.control.dive(turnPoint(direction, 1));
  adjustSpin: Controllable["adjustSpin"] = (step) => this.control.adjustSpin(step);
  cancelCharge = () => this.control.cancelCharge();
}

/**
 * Một vận động viên trong trận. Người chơi, máy và đối thủ qua mạng đều dùng
 * chung lớp này; khác nhau chỉ ở chỗ ai bấm nút trên `control`.
 */
export class Athlete implements Court {
  /** Đang trong trận thì bóng chỉ rời tay bằng cú phát. */
  readonly dropBall = null;
  /** Trong trận không có lúc nào máy diễn mẫu. */
  readonly isDrill = false;
  readonly motion = new ActorMotion();
  readonly control: PlayerControl;
  /** Lối vào `control` cho chuột và bàn phím: nhận điểm ngắm và hướng theo hệ trục sân. */
  readonly input: Controllable;
  /** Vị trí xoay vòng hiện tại, 0 là người phát. */
  slot: number;
  /** Đã vung tay và sắp chạm bóng, nên thân người đồng đội không được cản đường. */
  isStriking = false;

  constructor(
    private readonly world: MatchWorld,
    readonly team: TeamId,
    /** Số thứ tự trong đội, cũng là thứ tự phát bóng. */
    readonly order: number,
    readonly member: Member,
  ) {
    this.slot = order;
    this.control = new PlayerControl(this, this.motion);
    this.control.setAttributes(member.attributes);
    this.input = team === 0 ? this.control : new TurnedInput(this.control);
  }

  /** Người ngồi trước máy đang điều khiển vận động viên này. */
  get isHuman() {
    return this.world.human === this;
  }

  get station(): Station {
    return { role: this.member.role, slot: this.slot };
  }

  /** Chỗ đứng trong hệ trục sân. */
  get courtPlacement(): Placement {
    return turnPlacement(this.motion.placement, this.team);
  }

  /** Phần ngắm để vẽ lên sân: chỗ ngắm, đường bóng và điểm rơi theo hệ trục sân. */
  getCourtTarget(): TargetState {
    const state = this.control.getTarget();
    const { team } = this;
    if (team === 0) return state;
    const { target, preview } = state;
    return {
      ...state, target: turnPoint(target, team),
      // Kết quả ngắm được nhớ lại trong `control`, nên lật trên bản sao.
      preview: preview && { ...preview, path: preview.path.map((point) => turn(point.clone(), team)), landing: turnPoint(preview.landing, team) },
    };
  }

  get now() {
    return this.world.now;
  }

  get landedAt() {
    return this.world.landedAt;
  }

  get ball() {
    return this.world.balls[this.team];
  }

  get isBallDead() {
    return this.world.isBallDead;
  }

  get isBallInPlay() {
    return this.world.phase === "rally" && !this.world.isBallDead;
  }

  get isBallHeld() {
    return this.world.carrier !== null;
  }

  get isAwaitingHit() {
    return this.world.phase === "serving";
  }

  /** Chỉ được phát khi trọng tài đã cho phép, trước đó cầm bóng trên tay cũng không ra đòn. */
  isHeldBy() {
    return this.world.carrier === this && this.world.phase === "serving";
  }

  getPath(): Vector3[] {
    return this.world.getPath(this.team);
  }

  preview(from: Vector3, shot: Shot) {
    return this.world.preview(this.team, from, shot);
  }

  getDuty(): Duty {
    return this.world.getDuty(this);
  }

  takeControl() {}

  expectTouch() {
    this.isStriking = true;
  }

  forgetTouch() {
    this.isStriking = false;
    this.world.passThrough();
  }

  /** Giữa hai pha bóng, bóng tự về tay người phát. */
  pickUp() {
    return false;
  }

  tossBall(to: Vector3, duration: number) {
    this.isStriking = true;
    this.world.tossBall(this, to, duration);
  }

  hitBall(hit: BallHit) {
    this.world.hitBall(this, hit);
  }
}
