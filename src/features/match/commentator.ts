import type { FeedbackEvent, HitEvent } from "@/features/vfx/events";
import { COURT } from "@/features/arena/dimensions";
import { Referee } from "@/features/playground/referee";
import type { Athlete } from "./athlete";
import type { MatchWorld, Phase, PointEvent } from "./match-world";
import { turn } from "./sides";

/** Điểm giữa sân đối phương, để màn ăn mừng không che người chơi. */
const CELEBRATION_X = -COURT.length / 4;

/**
 * Chọn khoảnh khắc để khen. Có người chơi thì chỉ khen cú chạm của họ và điểm của
 * đội họ, để giữa mười hai người vẫn biết lời khen dành cho ai. Xem máy đấu thì khen cả hai đội.
 */
export class Commentator {
  private readonly referee = new Referee();
  private hasAnnouncedMatchPoint = "";

  constructor(private readonly world: MatchWorld) {}

  judgeHit(hit: HitEvent, athlete: Athlete): FeedbackEvent[] {
    const { flight, netHeight, human } = this.world;
    if (human ? athlete !== human : false) return [];
    const { team } = athlete;
    const [path, landing] = [flight?.paths[team] ?? [], flight?.landing ?? null];
    const crossing = path.find(({ x }) => x < 0);
    const landsAcross = landing !== null && (team === 0 ? landing.point.x < 0 : landing.point.x > 0);
    // Trọng tài sân thử luôn coi đội nhà ở nửa sân +X.
    const events = this.referee.judgeHit({ ...hit, outgoing: turn(hit.outgoing.clone(), team), incoming: turn(hit.incoming.clone(), team) }, true, {
      isOverNet: crossing !== undefined && crossing.y > netHeight,
      isOnTarget: landsAcross && landing.inBounds,
    });
    return events;
  }

  judgePoint({ winner, reason, scorer, result }: PointEvent): FeedbackEvent[] {
    if (this.world.human && winner !== this.world.human.team) return [];
    if (result.isMatchOver) return [];
    const point = this.world.ball.position.clone();
    const isEarned = reason === "ace" || reason === "kill" || reason === "block";
    const isOwn = scorer !== null && scorer === this.world.human;
    if (reason === "ace") return [{ id: "ace", intensity: isOwn ? 1 : 0.7, point }];
    return [{ id: "pointScored", intensity: isOwn ? 1 : isEarned ? 0.6 : 0.3, point }];
  }

  judgePhase(phase: Phase): FeedbackEvent[] {
    const { scoreboard, human } = this.world;
    const { matchPoint, score } = scoreboard;
    const center = (team: 0 | 1) => this.world.ball.position.clone().set(team === 0 ? CELEBRATION_X : -CELEBRATION_X, 1.6, 0);
    if (phase === "finished" && score.winner !== null && (!human || score.winner === human.team)) {
      return [{ id: "matchVictory", intensity: 1, point: center(score.winner) }];
    }
    // Chỉ báo điểm quyết định một lần cho mỗi đội trong một set.
    if (phase !== "serving" || matchPoint === null || (human && matchPoint !== human.team)) return [];
    const key = `${score.history.length}-${matchPoint}`;
    if (this.hasAnnouncedMatchPoint === key) return [];
    this.hasAnnouncedMatchPoint = key;
    return [{ id: "matchPoint", intensity: 0.8, point: center(matchPoint) }];
  }
}
