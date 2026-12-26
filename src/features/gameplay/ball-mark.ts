import { COURT } from "@/features/arena/dimensions";
import { BALL_MARK_RADIUS, getLineGap } from "@/features/ball/ball-simulation";

/** Vệt quả bóng để lại trên sàn ở lần chạm sàn đầu tiên của một pha bóng. Toạ độ theo hệ trục của sân. */
export type BallMark = {
  x: number;
  z: number;
  /** Vệt còn chạm vạch, dù chỉ sượt mép ngoài, là trong sân. */
  inBounds: boolean;
  /** Mét từ mép vệt tới mép ngoài của vạch sân: dương là nằm hẳn bên ngoài, âm là còn đè lên sân chừng đó. */
  gap: number;
  /** Lúc bóng chạm sàn, theo đồng hồ của trận. */
  at: number;
};

/** Chỗ bóng chạm sàn kèm kết luận của máy đã phán quyết pha bóng, để máy bên kia dựng lại đúng vệt đó. */
export type MarkSpot = Pick<BallMark, "x" | "z" | "inBounds">;

/**
 * Vệt do máy bên kia gửi sang. Toạ độ đi qua mạng đã làm tròn tới milimét, nên trong hay ngoài lấy theo
 * kết luận gửi kèm chứ không tính lại: hai máy không bao giờ đọc ra hai kết quả khác nhau.
 */
export function adoptBallMark({ x, z, inBounds }: MarkSpot, at: number): BallMark {
  return { ...readBallMark({ x, z }, at), inBounds };
}

/** Hướng nhìn của khung soi vệt bóng, dọc theo một trục của sân: phía này nằm trên cùng của khung. */
export type MarkFacing = { x: -1 | 0 | 1; z: -1 | 0 | 1 };

/** Người đứng cuối nửa sân +X nhìn về phía lưới. */
export const DEFAULT_MARK_FACING: MarkFacing = { x: -1, z: 0 };

/** Trục sân gần với hướng camera đang nhìn nhất, để khung soi xoay cùng chiều với những gì đang thấy trên sân. */
export function getMarkFacing({ x, z }: { x: number; z: number }): MarkFacing {
  if (Math.abs(x) >= Math.abs(z)) return { x: x > 0 ? 1 : -1, z: 0 };
  return { x: 0, z: z > 0 ? 1 : -1 };
}

/** Tâm vệt cách mép ngoài của sân không quá mức này thì là bóng sát vạch, đáng soi lại cận cảnh; mét. */
const CLOSE_CALL = 0.45;

export function readBallMark(point: { x: number; z: number }, at: number): BallMark {
  const gap = getLineGap(point);
  return { x: point.x, z: point.z, inBounds: gap <= 0, gap, at };
}

/** Bóng rơi sát vạch biên hoặc vạch cuối sân, trong hay ngoài đều phải nhìn kỹ mới biết. */
export const isCloseCall = ({ gap }: BallMark) => Math.abs(gap + BALL_MARK_RADIUS) <= CLOSE_CALL;

/** Khoảng cách ngắn thì đọc theo xăng-ti-mét, từ một mét trở lên thì theo mét. */
const toLength = (metres: number) => (metres < 0.995 ? `${Math.max(1, Math.round(metres * 100))} cm` : `${metres.toFixed(1).replace(".", ",")} m`);

/** Một câu nói rõ vệt bóng nằm đâu so với vạch, để hai đội cùng đọc ra một kết quả. */
export function describeBallMark({ inBounds, gap }: BallMark) {
  if (!inBounds) return `Ngoài sân: vệt bóng cách vạch ${toLength(gap)}`;
  // Từ mép ngoài của sân vào trong là bề rộng vạch; vệt lấn vào chừng đó thì đang nằm trên vạch.
  const inside = -gap - 2 * BALL_MARK_RADIUS - COURT.lineWidth;
  return inside > 0 ? `Trong sân: vệt bóng cách vạch ${toLength(inside)}` : "Trong sân: vệt bóng chạm vạch";
}
