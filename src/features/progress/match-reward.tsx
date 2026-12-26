import Link from "next/link";
import { ROUTES } from "@/config/routes";
import { isEliteLevel, LEVEL_LABELS, type BotLevel } from "@/features/match/bot-levels";
import { STAT_IDS, STAT_LABELS, type PlayerStats } from "@/features/match/match-stats";
import type { RecordOutcome } from "./account";
import { LevelMeter } from "./level-meter";
import { getProgress } from "./levels";
import type { XpBreakdown } from "./match-xp";

export type Reward = {
  /** Mã trận mà phần thưởng này thuộc về. */
  id: string;
  /** Điểm trận này đáng được, tính sẵn trên máy; máy chủ mới là nơi quyết định cuối cùng. */
  breakdown: XpBreakdown;
  level: BotLevel | null;
  stats: PlayerStats;
  outcome: RecordOutcome | "saving";
};

const LOGIN_HREF = `${ROUTES.login}?next=${encodeURIComponent(ROUTES.match)}`;
const LINK = "font-semibold text-amber-300 underline underline-offset-4 outline-offset-2 hover:text-amber-200 focus-visible:outline-2";

/** Lời báo cho trận mà người chơi không chạm bóng. */
export const IDLE_NOTE = "Trận này không có điểm kinh nghiệm vì bạn không chạm bóng lần nào.";

/** Cách ra con số, đọc được thành một dòng. */
export function describeBreakdown({ base, performance, modePercent, resultPercent, isWin }: XpBreakdown, level: BotLevel | null) {
  // "Dễ", "Vừa", "Khó" là tính từ nên viết thường giữa câu; "Hell" là tên riêng của cấp độ.
  const name = level && (isEliteLevel(level) ? `cấp ${LEVEL_LABELS[level]}` : LEVEL_LABELS[level].toLowerCase());
  const mode = level ? `đấu với máy ${name} ×${modePercent}%` : `đấu với người ×${modePercent}%`;
  return `Độ dài trận ${base} + thành tích ${performance}, ${mode}${isWin ? "" : `, thua ×${resultPercent}%`}`;
}

/** Phần điểm kinh nghiệm trong bảng kết quả trận. */
export function MatchReward({ reward, onRetry }: { reward: Reward; onRetry: () => void }) {
  const { breakdown, level, stats, outcome } = reward;
  const earned = outcome !== "saving" && outcome.status === "saved" ? outcome : null;
  // Tin con số máy chủ trả về: chỉ báo "không có điểm" khi máy chủ cũng cấp 0.
  const isIdle = breakdown.isIdle && (earned === null || earned.xp === 0);
  const [before, after] = earned ? [getProgress(earned.previousXp).level, getProgress(earned.totalXp).level] : [0, 0];
  return (
    <div className="flex flex-col gap-2 border-t border-white/15 pt-3 text-sm">
      <dl aria-label="Thành tích của bạn" className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-white/85">
        {STAT_IDS.map((id) => (
          <div key={id} className="flex gap-1.5">
            <dt>{STAT_LABELS[id]}</dt>
            <dd className="font-semibold tabular-nums text-white">{stats[id]}</dd>
          </div>
        ))}
      </dl>
      <div role="status" className="flex flex-col gap-1.5">
        {outcome === "saving" && <p className="text-white/75">Đang ghi điểm kinh nghiệm…</p>}
        {isIdle && outcome !== "saving" && (earned || outcome.status === "guest") && <p className="text-white/85">{IDLE_NOTE}</p>}
        {earned && (
          <>
            {!isIdle && <p className="text-lg font-bold text-amber-300">+{earned.xp} điểm kinh nghiệm</p>}
            {after > before && <p className="font-semibold">Lên cấp {after}!</p>}
            <div className="text-left"><LevelMeter xp={earned.totalXp} /></div>
            {!isIdle && <p className="text-xs text-white/65">{describeBreakdown(breakdown, level)}</p>}
          </>
        )}
        {outcome !== "saving" && outcome.status === "guest" && !isIdle && (
          <p>
            Trận này đáng <span className="font-semibold text-amber-300">{breakdown.xp} điểm kinh nghiệm</span>, nhưng bạn chưa đăng nhập nên không được cộng.{" "}
            <Link href={LOGIN_HREF} className={LINK}>Đăng nhập</Link> hoặc <Link href={ROUTES.register} className={LINK}>tạo tài khoản</Link> trước trận sau.
          </p>
        )}
        {outcome !== "saving" && outcome.status === "rejected" && (
          <p className="text-white/85">
            {outcome.reason === "too_soon"
              ? "Trận này không được tính điểm kinh nghiệm vì kết thúc quá sát trận trước."
              : "Máy chủ không nhận kết quả trận này nên không có điểm kinh nghiệm."}
          </p>
        )}
        {outcome !== "saving" && outcome.status === "failed" && (
          <p className="text-white/85">
            Chưa ghi được {breakdown.xp} điểm kinh nghiệm của trận này.{" "}
            <button type="button" onClick={onRetry} className={LINK}>Thử lại</button>
          </p>
        )}
      </div>
    </div>
  );
}
