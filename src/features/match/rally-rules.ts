import { isOutside, isOutsideAntenna } from "@/features/gameplay/flight-path";
import type { BallContact } from "@/features/ball/ball-simulation";
import { NET } from "@/features/arena/dimensions";
import type { HitKind } from "@/features/vfx/events";
import { getOpponent, getSide, type TeamId } from "./sides";

export type PointReason =
  | "kill" | "ace" | "block" | "dropped" | "out" | "double" | "fourTouches" | "underNet" | "outsideAntenna" | "serveFault" | "serveClock";

export type Verdict = { winner: TeamId; reason: PointReason };

const MAX_TOUCHES = 3;

/**
 * Luật của một pha bóng: đếm chạm, bắt lỗi và quyết định ai được điểm. Mỗi hàm
 * trả về phán quyết khi pha bóng kết thúc, null nếu bóng còn trong cuộc.
 *
 * Chưa bắt: lỗi chạm lưới, lỗi tấn công của hàng sau và lỗi sai vị trí.
 */
export class RallyRules {
  /** Đội chạm bóng gần nhất, null khi bóng còn chưa được phát. */
  team: TeamId | null = null;
  /** Người chạm gần nhất. Bỏ trống sau cú chắn vì người chắn được chạm tiếp. */
  athlete: number | null = null;
  touches = 0;
  lastKind: HitKind | "body" | null = null;

  constructor(readonly server: TeamId) {}

  get canPlayAgain() {
    return this.touches < MAX_TOUCHES;
  }

  /** `athlete` là số thứ tự trong đội. */
  hit(team: TeamId, athlete: number, kind: HitKind): Verdict | null {
    const isSameTeam = this.team === team;
    const isDouble = isSameTeam && this.athlete === athlete;
    this.lastKind = kind;
    this.team = team;
    if (kind === "serve") {
      this.athlete = athlete;
      // Đội phát không được chạm lại trước khi bóng sang lưới.
      this.touches = MAX_TOUCHES;
      return null;
    }
    if (kind === "block") {
      this.athlete = null;
      this.touches = 0;
      return null;
    }
    this.athlete = athlete;
    this.touches = isSameTeam ? this.touches + 1 : 1;
    if (isDouble) return this.fault(team, "double");
    return this.touches > MAX_TOUCHES ? this.fault(team, "fourTouches") : null;
  }

  /** Bóng trúng người mà không có cú đánh nào: chỉ tính là một chạm khi tới từ đối phương. */
  deflect(team: TeamId) {
    if (this.team === team) return;
    this.team = team;
    this.athlete = null;
    this.touches = 1;
    this.lastKind = "body";
  }

  contact({ surface, inBounds, point }: Pick<BallContact, "surface" | "inBounds" | "point">): Verdict | null {
    if (this.team === null) return surface === "floor" ? this.fault(this.server, "serveFault") : null;
    if (isOutside(surface)) return this.fault(this.team, this.getErrorReason("out"));
    if (surface !== "floor") return null;
    if (!inBounds) return this.fault(this.team, this.getErrorReason("out"));
    const loser = getSide(point.x);
    if (loser === this.team) return this.fault(loser, this.getErrorReason("dropped"));
    const reason = this.lastKind === "serve" ? "ace" : this.lastKind === "block" ? "block" : "kill";
    return { winner: this.team, reason };
  }

  /** Bóng vừa qua mặt phẳng lưới tại độ cao `y`, cách trục sân `z`. */
  cross(y: number, z: number, netHeight: number): Verdict | null {
    if (this.team === null) return this.fault(this.server, "serveFault");
    if (isOutsideAntenna(z)) return this.fault(this.team, this.getErrorReason("outsideAntenna"));
    return y < netHeight - NET.depth / 2 ? this.fault(this.team, this.getErrorReason("underNet")) : null;
  }

  private getErrorReason(reason: PointReason): PointReason {
    return this.lastKind === "serve" ? "serveFault" : reason;
  }

  private fault(team: TeamId, reason: PointReason): Verdict {
    return { winner: getOpponent(team), reason };
  }
}
