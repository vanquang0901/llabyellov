import type { Vector3 } from "three";
import { ActorMotion } from "@/features/gameplay/actor-motion";
import type { BallHit, Court, Duty } from "@/features/gameplay/court";
import type { Placement } from "@/features/gameplay/placement";
import type { Shot } from "@/features/player/clip-types";
import { PlayerControl } from "@/features/gameplay/player-control";
import type { Station } from "./formation";
import type { Member } from "./lineup";
import type { MatchWorld } from "./match-world";
import { turnPlacement, type TeamId } from "./sides";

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
