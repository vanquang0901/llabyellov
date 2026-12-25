import { MatchReward, type Reward } from "@/features/progress/match-reward";
import type { Match } from "./create-match";
import { getOpponent } from "./sides";

type Rematch = "ready" | "asked" | "invited" | "gone";
type Props = {
  match: Match;
  /** Tên đội của máy này rồi tên đội kia. */
  names: readonly [string, string];
  hasHuman: boolean;
  /** Đấu qua mạng thì phải cả hai cùng đồng ý mới có trận mới. */
  rematch: Rematch;
  onRematch: () => void;
  onLeave: () => void;
  /** Điểm kinh nghiệm của trận này; null khi trận không được tính (xem máy đấu) hoặc chưa tới lúc ghi. */
  reward: Reward | null;
  onRetryReward: () => void;
};
const REMATCH_NOTES: Record<Rematch, string | null> = {
  ready: null, asked: "Đang chờ đối thủ đồng ý…", invited: "Đối thủ muốn đấu lại.", gone: "Đối thủ đã rời phòng.",
};

/** Bảng kết quả khi trận đấu kết thúc. */
export function MatchResult({ match, names, hasHuman, rematch, onRematch, onLeave, reward, onRetryReward }: Props) {
  const { score, home } = match.getHud();
  const { winner, history, sets } = score;
  if (winner === null) return null;
  /** Đội của máy này đứng trước, như trên bảng điểm. */
  const teams = [home, getOpponent(home)] as const;
  const title = !hasHuman ? `${names[teams.indexOf(winner)]} thắng trận` : winner === home ? "Bạn thắng trận!" : "Bạn thua trận";
  return (
    <section aria-label="Kết quả trận đấu" className="pointer-events-auto m-auto flex w-full max-w-sm flex-col gap-4 rounded-lg bg-slate-900 p-5 text-center">
      <h2 className="text-2xl font-extrabold">{title}</h2>
      {history.length > 1 && <p className="text-lg tabular-nums">Set: {teams.map((team) => sets[team]).join("–")}</p>}
      <table className="mx-auto text-sm tabular-nums">
        <tbody>
          {teams.map((team, i) => (
            <tr key={team}>
              <th scope="row" className="py-1 pr-4 text-left font-normal text-white/75">{names[i]}</th>
              {history.map((points, set) => (
                <td key={set} className={`px-2 py-1 text-lg ${points[team] > points[getOpponent(team)] ? "font-bold text-amber-300" : ""}`}>{points[team]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {reward && <MatchReward reward={reward} onRetry={onRetryReward} />}
      {REMATCH_NOTES[rematch] && <p role="status" className="text-sm">{REMATCH_NOTES[rematch]}</p>}
      <div className="flex justify-center gap-2">
        {(rematch === "ready" || rematch === "invited") && (
          <button type="button" onClick={onRematch} className="rounded-md bg-amber-300 px-4 py-2 font-semibold text-slate-900 outline-offset-2 hover:bg-amber-200 focus-visible:outline-2">
            Đấu lại
          </button>
        )}
        <button type="button" onClick={onLeave} className="rounded-md bg-white/10 px-4 py-2 outline-offset-2 hover:bg-white/20 focus-visible:outline-2">
          Chọn trận khác
        </button>
      </div>
    </section>
  );
}
