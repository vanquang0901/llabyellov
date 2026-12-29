import type { BotLevel } from "@/features/match/bot-levels";
import type { TeamSize } from "@/features/match/lineup";
import { FORMATS, type FormatId } from "@/features/match/match-rules";
import { STAT_IDS, type PlayerStats } from "@/features/match/match-stats";
import type { TeamId } from "@/features/match/sides";

/**
 * Cách tính điểm kinh nghiệm của một trận. Máy chủ mới là nơi cấp điểm (hàm `record_match` trong
 * `supabase/migrations`), các con số ở đây phải khớp với các hằng số trong hàm đó; `match-xp.test.ts` kiểm việc này.
 */
export const XP_RULES = {
  /** Mỗi điểm số được đánh trong trận, của cả hai đội: trận nhiều set, set dài thì được nhiều hơn. */
  perPoint: 2,
  /** Thành tích của riêng người chơi. Tổng phần này không vượt quá phần điểm theo độ dài trận. */
  kill: 6,
  ace: 10,
  block: 8,
  touch: 1,
  perfect: 1,
  /** Mỗi lỗi làm đội mình mất điểm bị trừ chừng này. */
  fault: 3,
  /** Phần trăm theo loại trận: đấu với người thật được trọn, đấu với máy thì theo độ khó. */
  modePercent: { online: 100, hell: 100, hard: 80, normal: 60, easy: 40 },
  /** Thua thì chỉ nhận một nửa. */
  lossPercent: 50,
  /** Cả trận phải chạm bóng hợp lệ ít nhất chừng này lần, không thì trận không có điểm: treo máy chờ thua không kiếm được gì. */
  minTouches: 1,
  /** Giới hạn máy chủ dùng để gạt bản ghi vô lý: điểm cao nhất của một set, và số lần chạm bóng tối đa cho mỗi điểm số. */
  maxSetPoints: 99,
  maxTouchesPerPoint: 12,
  /** Mỗi điểm số của trận phải mất ít nhất chừng này giây: hai trận liền nhau quá sát thì trận sau không được ghi. */
  minSecondsPerPoint: 5,
} as const;

/** `solo` là đấu với máy, `online` là đấu với người khác qua mạng. Xem máy đấu thì không có điểm. */
export type RankedMode = "solo" | "online";
/** Điểm từng set: của đội mình rồi của đối phương. */
export type SetScore = readonly [own: number, opponent: number];

export type MatchReport = {
  /** Mã riêng của trận, sinh lúc bắt đầu: gửi lại nhiều lần thì chỉ được ghi một lần. */
  id: string;
  mode: RankedMode;
  /** Độ khó của đội máy; đấu qua mạng thì null. */
  level: BotLevel | null;
  format: FormatId;
  size: TeamSize;
  sets: readonly SetScore[];
  stats: PlayerStats;
};

export type XpBreakdown = {
  /** Phần theo độ dài trận. */
  base: number;
  /** Phần theo thành tích, đã ghim trong khoảng 0 tới `base`. */
  performance: number;
  modePercent: number;
  resultPercent: number;
  isWin: boolean;
  /** Người chơi gần như không chạm bóng cả trận (dưới `XP_RULES.minTouches`), nên trận không có điểm. */
  isIdle: boolean;
  /** Điểm kinh nghiệm cuối cùng. */
  xp: number;
};

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;

/** Số set mỗi bên thắng. */
export function countSets(sets: readonly SetScore[]): [own: number, opponent: number] {
  return [sets.filter(([own, opponent]) => own > opponent).length, sets.filter(([own, opponent]) => opponent > own).length];
}

/** Dãy điểm các set có phải là một trận đã đánh xong theo đúng thể thức hay không. */
export function isFinishedMatch(format: FormatId, sets: readonly SetScore[]) {
  const { points, setsToWin, decidingPoints } = FORMATS[format];
  const won = [0, 0];
  for (const set of sets) {
    // Đã có đội thắng trận thì không còn set nào nữa.
    if (won.includes(setsToWin) || !set.every(isCount) || Math.max(...set) > XP_RULES.maxSetPoints) return false;
    const isDeciding = setsToWin > 1 && won.every((count) => count === setsToWin - 1);
    const target = isDeciding ? decidingPoints : points;
    const [high, low] = [Math.max(...set), Math.min(...set)];
    // Thắng set phải đủ điểm và hơn hai điểm; đã quá mốc thì chỉ hơn đúng hai điểm.
    if (high < target || high - low < 2 || (high > target && high - low !== 2)) return false;
    won[set[0] > set[1] ? 0 : 1]++;
  }
  return won.includes(setsToWin);
}

/** Thành tích có khớp nổi với tỉ số không: máy chủ gạt bản ghi không qua được các mức này. */
export function isPlausibleStats({ sets, stats }: Pick<MatchReport, "sets" | "stats">) {
  if (!STAT_IDS.every((id) => isCount(stats[id]))) return false;
  const [own, opponent] = [sum(sets.map(([points]) => points)), sum(sets.map(([, points]) => points))];
  const { kills, aces, blocks, faults, touches, perfects } = stats;
  return kills + aces + blocks <= own && faults <= opponent && touches <= (own + opponent) * XP_RULES.maxTouchesPerPoint && perfects <= touches;
}

/** Điểm kinh nghiệm của một trận đã đánh xong, kèm từng phần để giải thích cho người chơi. */
export function getMatchXp({ mode, level, sets, stats }: Pick<MatchReport, "mode" | "level" | "sets" | "stats">): XpBreakdown {
  const { perPoint, kill, ace, block, touch, perfect, fault, modePercent, lossPercent, minTouches } = XP_RULES;
  const base = perPoint * sum(sets.flat());
  const earned = kill * stats.kills + ace * stats.aces + block * stats.blocks + touch * stats.touches + perfect * stats.perfects - fault * stats.faults;
  const performance = Math.min(base, Math.max(0, earned));
  const [own, opponent] = countSets(sets);
  const isWin = own > opponent;
  const percent = mode === "online" ? modePercent.online : modePercent[level ?? "easy"];
  const resultPercent = isWin ? 100 : lossPercent;
  const isIdle = stats.touches < minTouches;
  const xp = isIdle ? 0 : Math.floor(((base + performance) * percent * resultPercent) / 10_000);
  return { base, performance, modePercent: percent, resultPercent, isWin, isIdle, xp };
}

/** Giây tối thiểu phải cách trận được ghi trước đó. */
export function getMinSeconds(sets: readonly SetScore[]) {
  return sum(sets.flat()) * XP_RULES.minSecondsPerPoint;
}

/** Điểm các set theo góc nhìn của đội `home`, lấy từ bảng điểm của trận. */
export function toSetScores(history: readonly (readonly [number, number])[], home: TeamId): SetScore[] {
  return history.map((points) => [points[home], points[home === 0 ? 1 : 0]]);
}
