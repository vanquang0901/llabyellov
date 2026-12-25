import { useState } from "react";
import type { FeedbackId } from "@/features/vfx/events";
import type { Timing } from "../player-control";
import type { MissReason } from "../strike";

/** Lời khen gần nhất; `id` tăng dần để cùng một lời nói lại vẫn hiện lại. */
export type Feedback = { id: number; name: FeedbackId };

const FEEDBACK_LABELS: Record<FeedbackId, string> = {
  perfectServe: "Phát bóng hoàn hảo", powerfulSpike: "Đập uy lực", perfectReceive: "Đỡ bóng hoàn hảo", successfulBlock: "Chắn thành công",
  divingSave: "Cứu bóng ngoạn mục", ace: "Ace!", pointScored: "Ghi điểm!", matchPoint: "Điểm quyết định!", matchVictory: "Chiến thắng!",
};
const RESULTS: Record<Timing["result"], { label: string; color: string }> = {
  perfect: { label: "Hoàn hảo", color: "text-amber-300" },
  good: { label: "Tốt", color: "text-emerald-300" },
  early: { label: "Hơi sớm", color: "text-sky-300" },
  late: { label: "Hơi muộn", color: "text-orange-300" },
  miss: { label: "Hụt", color: "text-red-300" },
};
const MISS_LABELS: Record<Exclude<MissReason, "blocked">, string> = {
  early: "thả quá sớm", late: "thả quá muộn", far: "đứng xa bóng", unhit: "chưa bấm khi bóng rơi tới tay",
};
/** Luật hoặc tình huống không cho ra đòn: đây là lời nhắc, không phải cú đánh hụt. */
const BLOCKED = { label: "Chưa được", color: "text-orange-300" };

/** Cú chắn được chấm theo vị trí tay chứ không theo nhịp. */
function getResult({ result, reason, error }: Timing) {
  if (reason === "blocked") return BLOCKED;
  return result === "late" && error === null ? { ...RESULTS.late, label: "Sượt tay" } : RESULTS[result];
}

function describe({ label, result, reason, error, note }: Timing) {
  if (reason === "blocked") return note ?? label;
  if (reason) return `${label}: ${MISS_LABELS[reason]}`;
  if (error === null) return label;
  const ms = Math.round(Math.abs(error) * 1000);
  return `${label} · ${result === "perfect" || ms === 0 ? "đúng nhịp" : `${error < 0 ? "sớm" : "muộn"} ${ms} ms`}`;
}

/** Kết quả canh giờ và lời khen, tự mờ đi. */
export function Captions({ timing, feedback }: { timing: Timing | null; feedback: Feedback | null }) {
  // Lời báo đã mờ hết thì gỡ hẳn, để không chiếm chỗ và không bị trình đọc màn hình đọc lại.
  const [done, setDone] = useState({ feedback: 0, timing: 0 });
  return (
    <div role="status" className="pointer-events-none flex flex-col items-start gap-1.5">
      {feedback && feedback.id !== done.feedback && (
        <p
          key={feedback.id}
          onAnimationEnd={() => setDone((previous) => ({ ...previous, feedback: feedback.id }))}
          className="animate-caption-long rounded-lg bg-slate-900/80 px-3 py-1 text-2xl font-extrabold text-white @3xl:text-[1.375rem] @6xl:text-3xl"
        >
          {FEEDBACK_LABELS[feedback.name]}
        </p>
      )}
      {timing && timing.id !== done.timing && (
        <p
          key={`timing-${timing.id}`}
          onAnimationEnd={() => setDone((previous) => ({ ...previous, timing: timing.id }))}
          className="animate-caption rounded-lg bg-slate-900/80 px-3 py-1"
        >
          <span className={`text-xl font-bold ${getResult(timing).color}`}>{getResult(timing).label}</span>{" "}
          <span className="ml-1 text-sm text-white/90">{describe(timing)}</span>
        </p>
      )}
    </div>
  );
}
