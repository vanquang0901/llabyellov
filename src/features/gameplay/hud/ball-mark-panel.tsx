import { COURT } from "@/features/arena/dimensions";
import { BALL_MARK_RADIUS } from "@/features/ball/ball-simulation";
import { DEFAULT_MARK_FACING, describeBallMark, isCloseCall, type BallMark, type MarkFacing } from "../ball-mark";

/** Khung nhìn từ trên xuống, mỗi cạnh dài chừng này mét, vệt bóng ở chính giữa. */
const WINDOW = 0.9;
const [LENGTH, WIDTH, LINE] = [COURT.length, COURT.width, COURT.lineWidth];
/** Vạch giữa sân và hai vạch tấn công, theo trục dọc sân. */
const CROSS_LINES = [0, -COURT.attackLine, COURT.attackLine];

/** Lỗi của đội mình ở pha vừa xong: ai mắc lỗi và lỗi gì, cả hai đã viết sẵn thành lời. */
export type BallFault = { who: string; what: string };

type Props = {
  mark: BallMark | null;
  /** Có khi đội của người xem mất điểm vì lỗi của chính mình: khung báo bóng lỗi và ai lỗi thay cho lời xác nhận vệt bóng. */
  fault?: BallFault | null;
  /** Camera đang nhìn dọc theo trục nào của sân: phía đó nằm trên cùng của khung, để hình khớp với những gì thấy trên sân. */
  facing?: MarkFacing;
};

/**
 * Vệt bóng của pha vừa xong, kèm kết luận: vệt còn chạm vạch là trong sân. Bóng ra ngoài thì lúc nào cũng báo, bóng trong sân
 * thì chỉ báo khi sát vạch. Bóng sát vạch có thêm hình soi từ trên xuống, đúng tỉ lệ với vạch sân. Đội mình mất điểm vì lỗi
 * của mình thì không còn gì phải xác nhận: khung báo "Bóng lỗi" và ai lỗi, vệt bóng chỉ còn là dòng chú thích.
 */
export function BallMarkPanel({ mark, fault = null, facing = DEFAULT_MARK_FACING }: Props) {
  if (!mark) return null;
  const isClose = isCloseCall(mark);
  if (!fault && !isClose && mark.inBounds) return null;
  const { x, z, inBounds } = mark;
  // Phía camera đang nhìn tới nằm trên, bên phải của camera nằm bên phải; tâm vệt ở giữa khung.
  const right = { x: -facing.z, z: facing.x };
  const turn = `matrix(${right.x} ${-facing.x} ${right.z} ${-facing.z} ${-(right.x * x + right.z * z)} ${facing.x * x + facing.z * z})`;
  const color = inBounds ? "#5dff9b" : "#ff5c5c";
  return (
    <figure role="status" className={`flex items-center gap-2.5 rounded-lg bg-slate-900/90 p-1.5 pr-3 ${isClose ? "" : "pl-3"}`}>
      {isClose && <svg viewBox={`${-WINDOW / 2} ${-WINDOW / 2} ${WINDOW} ${WINDOW}`} className="size-20 shrink-0 rounded-md" aria-hidden>
        <rect x={-WINDOW / 2} y={-WINDOW / 2} width={WINDOW} height={WINDOW} fill="#1292aa" />
        <g transform={turn}>
          <rect x={-LENGTH / 2} y={-WIDTH / 2} width={LENGTH} height={WIDTH} fill="#ffffff" />
          <rect x={-LENGTH / 2 + LINE} y={-WIDTH / 2 + LINE} width={LENGTH - 2 * LINE} height={WIDTH - 2 * LINE} fill="#fa8f6b" />
          {CROSS_LINES.map((at) => <rect key={at} x={at - LINE / 2} y={-WIDTH / 2} width={LINE} height={WIDTH} fill="#ffffff" />)}
          <circle cx={x} cy={z} r={BALL_MARK_RADIUS} fill="#101a2b" fillOpacity={0.9} stroke={color} strokeWidth={0.012} />
        </g>
      </svg>}
      {fault ? (
        <figcaption className="text-sm leading-snug">
          <span className="block text-xs font-semibold text-[#ff5c5c]">Bóng lỗi</span>
          <span className="block font-semibold">{fault.who}: {fault.what}</span>
          {(isClose || !inBounds) && <span className="block text-xs text-white/65">{describeBallMark(mark)}</span>}
        </figcaption>
      ) : (
        <figcaption className="text-sm leading-snug">
          <span className="block text-xs text-white/65">Vệt bóng</span>
          <span className="font-semibold" style={{ color }}>{describeBallMark(mark)}</span>
        </figcaption>
      )}
    </figure>
  );
}
