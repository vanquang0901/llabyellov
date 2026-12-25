import { useSyncExternalStore } from "react";
import type { BallState } from "@/features/ball/ball-simulation";
import { BallMarkPanel } from "@/features/gameplay/hud/ball-mark-panel";
import type { Hud, Playground } from "./create-playground";
import { ExerciseStatus } from "./exercise-status";

const STATE_LABELS: Record<BallState, string> = {
  idle: "Đứng yên", held: "Trong tay", tossed: "Vừa tung", flying: "Đang bay", spinning: "Bay xoáy", rolling: "Đang lăn",
  bouncing: "Đang nảy", netContact: "Chạm lưới", playerContact: "Chạm người", outOfBounds: "Ngoài sân", deadBall: "Bóng chết",
};
const SURFACE_LABELS = {
  hand: "Tay", floor: "Sàn", net: "Lưới", post: "Cột lưới", antenna: "Ăng-ten", barrier: "Hàng rào", stand: "Khán đài",
  wall: "Tường", ceiling: "Trần", furniture: "Bàn ghế", player: "Cơ thể",
};

const number = (value: number, digits = 1) =>
  value.toLocaleString("vi-VN", { minimumFractionDigits: digits, maximumFractionDigits: digits });

function getPhase({ clipTime, contactAt }: Hud) {
  if (contactAt === null) return null;
  if (Math.abs(clipTime - contactAt) < 0.05) return "Chạm bóng";
  return clipTime < contactAt ? "Lấy đà" : "Kết thúc";
}

function describeTouch({ lastTouch }: Hud) {
  if (!lastTouch) return "–";
  const { by, speed, inBounds } = lastTouch;
  const place = inBounds === undefined ? "" : inBounds ? ", trong sân" : ", ngoài sân";
  return `${SURFACE_LABELS[by]}${place} · ${number(speed)} m/s`;
}

/** `isCompact` chỉ giữ ba dòng, để khi chơi bảng không che bóng. */
export function PlaygroundHud({ playground, isCompact = false }: { playground: Playground; isCompact?: boolean }) {
  const hud = useSyncExternalStore(playground.subscribe, playground.getHud, playground.getHud);
  const phase = getPhase(hud);
  const progress = hud.clipDuration ? (hud.clipTime / hud.clipDuration) * 100 : 0;

  return (
    <div className="rounded-lg bg-slate-900/90 p-3 text-sm md:w-68">
      <p className="font-semibold">{hud.actionLabel}</p>
      <p className="flex justify-between text-white/75">
        <span>{hud.clipLabel}</span>
        <span>{phase}</span>
      </p>
      <div aria-hidden className="relative mt-1.5 h-1.5 rounded-full bg-white/20">
        <div className="h-full rounded-full bg-white" style={{ width: `${progress}%` }} />
        {hud.contactAt !== null && (
          <div
            className="absolute -top-1 h-3.5 w-0.5 bg-amber-300"
            style={{ left: `${(hud.contactAt / hud.clipDuration) * 100}%` }}
          />
        )}
      </div>

      <p className={`mt-2 truncate text-white/85 tabular-nums ${isCompact ? "" : "md:hidden"}`}>
        {STATE_LABELS[hud.ballState]} · {number(hud.speed * 3.6, 0)} km/h · cao {number(hud.height, 2)} m
      </p>
      <dl className={`mt-3 hidden ${isCompact ? "" : "md:grid"} grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t border-white/15 pt-2 tabular-nums [&_dd]:text-right [&_dt]:text-white/65`}>
        <dt>Bóng</dt>
        <dd>{STATE_LABELS[hud.ballState]}</dd>
        <dt>Tốc độ</dt>
        <dd>{number(hud.speed)} m/s · {number(hud.speed * 3.6, 0)} km/h</dd>
        <dt>Độ xoáy</dt>
        <dd>{number(hud.spin / (Math.PI * 2))} vòng/s</dd>
        <dt>Độ cao</dt>
        <dd>{number(hud.height, 2)} m</dd>
        <dt>Nảy cao</dt>
        <dd>{hud.bounceHeight > 0.02 ? `${number(hud.bounceHeight, 2)} m` : "–"}</dd>
        <dt>Điểm rơi</dt>
        <dd>{hud.landsInBounds === null ? "–" : hud.landsInBounds ? "Trong sân" : "Ngoài sân"}</dd>
        <dt>Chạm cuối</dt>
        <dd>{describeTouch(hud)}</dd>
      </dl>
      {/* Bảng điều khiển có thể đang ẩn hoặc ở tab khác, nên kết quả bài tập luôn hiện ở đây. */}
      {hud.coach && <div className="mt-2 border-t border-white/15 pt-2"><ExerciseStatus state={hud.coach} hasTitle /></div>}
      <div className="mt-2 empty:hidden">
        <BallMarkPanel mark={hud.ballMark} facing={hud.markFacing} />
      </div>
    </div>
  );
}
