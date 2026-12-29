import { getOpponent, type TeamId } from "./sides";

type Pair = [home: number, away: number];

export type MatchFormat = {
  /** Điểm để thắng một set, luôn phải hơn đối phương ít nhất hai điểm. */
  points: number;
  /** Số set phải thắng để thắng trận. */
  setsToWin: number;
  /** Điểm của set quyết định khi hai đội đang hoà set. */
  decidingPoints: number;
};

export const FORMATS = {
  quick: { points: 7, setsToWin: 1, decidingPoints: 7 },
  single: { points: 15, setsToWin: 1, decidingPoints: 15 },
  full: { points: 25, setsToWin: 1, decidingPoints: 25 },
  bestOf3: { points: 25, setsToWin: 2, decidingPoints: 15 },
  bestOf5: { points: 25, setsToWin: 3, decidingPoints: 15 },
} as const satisfies Record<string, MatchFormat>;
export type FormatId = keyof typeof FORMATS;

const LEAD = 2;

export type Score = {
  points: Pair;
  sets: Pair;
  /** Điểm của các set đã xong. */
  history: Pair[];
  serving: TeamId;
  /** Số lần mỗi đội đã xoay vòng; người phát là `order[rotation % sĩ số]`. */
  rotations: Pair;
  winner: TeamId | null;
};

export type PointResult = {
  isSetOver: boolean;
  isMatchOver: boolean;
  /** Đội vừa giành lại quyền phát nên phải xoay một vị trí. */
  hasRotated: boolean;
};

/** Tính điểm, set và quyền phát. Không biết gì về bóng hay cầu thủ. */
export class Scoreboard {
  readonly score: Score;

  constructor(readonly format: MatchFormat, private readonly firstServer: TeamId = 0) {
    this.score = { points: [0, 0], sets: [0, 0], history: [], serving: firstServer, rotations: [0, 0], winner: null };
  }

  /** Điểm cần đạt của set đang đấu. */
  get target() {
    const { setsToWin, points, decidingPoints } = this.format;
    const isDeciding = setsToWin > 1 && this.score.sets.every((sets) => sets === setsToWin - 1);
    return isDeciding ? decidingPoints : points;
  }

  private wouldWinSet(team: TeamId, points: number) {
    return points >= this.target && points - this.score.points[getOpponent(team)] >= LEAD;
  }

  /** Đội chỉ còn thiếu một điểm là thắng cả trận. */
  get matchPoint(): TeamId | null {
    const { points, sets, history, winner } = this.score;
    // Set vừa xong thì điểm số vẫn còn trên bảng cho tới khi set sau bắt đầu.
    const isSetOver = history.length > 0 && history.at(-1)!.every((point, team) => point === points[team]);
    if (winner !== null || isSetOver) return null;
    const team = points[0] >= points[1] ? 0 : 1;
    return sets[team] === this.format.setsToWin - 1 && this.wouldWinSet(team, points[team] + 1) ? team : null;
  }

  award(team: TeamId): PointResult {
    const { score } = this;
    if (score.winner !== null) return { isSetOver: true, isMatchOver: true, hasRotated: false };
    score.points[team]++;
    const hasRotated = score.serving !== team;
    if (hasRotated) score.rotations[team]++;
    score.serving = team;
    if (!this.wouldWinSet(team, score.points[team])) return { isSetOver: false, isMatchOver: false, hasRotated };

    score.sets[team]++;
    score.history.push([...score.points]);
    if (score.sets[team] === this.format.setsToWin) score.winner = team;
    return { isSetOver: true, isMatchOver: score.winner !== null, hasRotated };
  }

  /** Set sau đổi quyền phát đầu tiên và trở lại đội hình xuất phát. */
  startNextSet() {
    const { score } = this;
    score.points = [0, 0];
    score.rotations = [0, 0];
    score.serving = score.history.length % 2 === 0 ? this.firstServer : getOpponent(this.firstServer);
  }
}
