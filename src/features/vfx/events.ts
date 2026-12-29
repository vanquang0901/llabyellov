import type { PerspectiveCamera, Vector3 } from "three";
import type { BallState } from "@/features/ball/ball-simulation";
import type { Surface } from "@/features/ball/colliders";
import type { ClipDef } from "@/features/player/clip-types";
import type { BoneName } from "@/features/player/skeleton";

/**
 * Hợp đồng giữa luật chơi và hiệu ứng. Luật chơi chỉ phát sự kiện, hiệu ứng chỉ
 * đọc: không hàm nào ở đây được đổi vị trí bóng, nhân vật hay thời gian.
 */

export type HitKind = "serve" | "spike" | "tip" | "set" | "receive" | "dive" | "block" | "catch";
/** Chất lượng canh giờ của cú chạm. Động tác diễn mẫu không có người canh nên bỏ trống. */
export type Grade = "perfect" | "good" | "early" | "late";

/** Tay người chạm bóng, phát ra đúng bước vật lý bóng đổi hướng. */
export type HitEvent = {
  kind: HitKind;
  /** Thứ tự nhân vật trong `VfxFrame.actors`. */
  actor: number;
  point: Vector3;
  /** Vận tốc bóng ngay trước và ngay sau khi chạm, m/s. */
  incoming: Vector3;
  outgoing: Vector3;
  /** Lực người chơi đã chọn, 0–1. */
  power: number;
  grade?: Grade;
};

/** Bóng chạm vật tĩnh hoặc thân người (không phải cú đánh). */
export type BallContactEvent = {
  surface: Surface;
  point: Vector3;
  speed: number;
  inBounds?: boolean;
  /** Lần chạm sàn đầu tiên kể từ cú đánh gần nhất. */
  isLanding?: boolean;
};

export type FeedbackId =
  | "perfectServe" | "powerfulSpike" | "perfectReceive" | "successfulBlock"
  | "divingSave" | "ace" | "pointScored" | "matchPoint" | "matchVictory";
/** Bậc ăn mừng: thường thì nhỏ và kín, mạnh thì rõ hơn, hoàn hảo có thêm nét nhấn riêng. */
export type FeedbackTier = "normal" | "strong" | "perfect";

export type FeedbackEvent = {
  id: FeedbackId;
  /** Mức độ ăn mừng theo chất lượng pha bóng, 0–1. */
  intensity: number;
  point: Vector3;
};

export type VfxBall = {
  position: Vector3;
  velocity: Vector3;
  /** Vận tốc góc, rad/s, theo quy tắc bàn tay phải trong hệ trục sân. */
  spin: Vector3;
  /** 0 là bay thường, 1 là bóng float lắc hết biên độ. */
  float: number;
  state: BallState;
  isHeld: boolean;
  /** Tăng mỗi khi bóng bắt đầu một đường bay mới. */
  flight: number;
};

export type VfxActor = {
  index: number;
  /** Vị trí khớp xương đang hiển thị, trong hệ trục sân. Cùng một object được ghi đè mỗi khung hình. */
  bones: Record<BoneName, Vector3>;
  /** Clip đang chạy; null khi đi lại tự do. */
  clip: { def: ClipDef; time: number } | null;
  /** Tăng mỗi khi nhân vật bị dời chỗ tức thời: phải bỏ qua vận tốc của khung hình đó. */
  teleports: number;
};

export type VfxFrame = {
  /** Thời gian mô phỏng của khung hình, đã nhân tốc độ phát; bằng 0 khi tạm dừng. */
  delta: number;
  /** Thời gian thật, chỉ dùng cho rung camera. */
  realDelta: number;
  camera: PerspectiveCamera;
  ball: VfxBall;
  /** Chỉ gồm nhân vật đang hiện, nhiều nhất là 12 người của hai đội. */
  actors: VfxActor[];
  /** `index` của nhân vật người dùng đang điều khiển, -1 khi không điều khiển ai. */
  focus: number;
};
