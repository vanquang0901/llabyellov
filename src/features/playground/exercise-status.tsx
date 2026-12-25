import type { CoachState } from "./coach";
import { describeResult, findExercise } from "./exercises";

/** Số liệu của bài đang tập: số lần đạt, chuỗi đạt, dãy chấm của các lần gần nhất và lời chấm lần vừa rồi. */
export function ExerciseStatus({ state, hasTitle = false }: { state: CoachState; hasTitle?: boolean }) {
  const exercise = findExercise(state.id);
  if (!exercise) return null;
  const { reps, successes, perfects, streak, best, last, recent, isPaused } = state;
  return (
    <div className="text-sm">
      {hasTitle && (
        <p className="flex justify-between gap-2 font-semibold">
          <span className="truncate">Tập: {exercise.skill.label}</span>
          {isPaused && <span className="font-normal text-white/65">Tạm ngưng</span>}
        </p>
      )}
      <p className="tabular-nums">
        Đạt <span className="font-semibold text-amber-300">{successes}/{reps}</span>
        <span className="text-white/75"> · hoàn hảo {perfects} · chuỗi {streak}{best > streak ? ` (dài nhất ${best})` : ""}</span>
      </p>
      <p role="img" aria-label={`${recent.length} lần gần nhất: ${recent.map((isGood) => (isGood ? "đạt" : "hỏng")).join(", ") || "chưa có"}`} className="mt-1 flex h-2 gap-1">
        {recent.map((isGood, i) => (
          <span key={i} className={`size-2 rounded-full ${isGood ? "bg-emerald-400" : "bg-rose-400/80"}`} />
        ))}
      </p>
      <p aria-live="polite" className={`mt-1 min-h-5 ${last?.verdict === "success" ? "text-emerald-300" : "text-rose-200"}`}>
        {last ? describeResult(last, exercise) : <span className="text-white/65">Bóng đang tới, canh nhịp rồi bấm.</span>}
      </p>
    </div>
  );
}
