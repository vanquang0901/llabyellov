import type { Key } from "./pose";

export type ClipGroup = "common" | "attack" | "set" | "receive" | "block" | "serve" | "special";
export type Role = "setter" | "outside" | "middle" | "opposite" | "libero";
/** Tư thế ở hai đầu clip, để bộ điều khiển biết cần chuyển tiếp gì. */
export type Posture = "stand" | "prone" | "seated" | "airborne" | "planted";

/** Bộ phận chạm bóng. Điểm chạm được tính từ xương tại đúng thời điểm `at`. */
export type ContactBy =
  | "leftPalm" | "rightPalm" | "palms" | "forearms" | "rightFingers" | "leftFingers" | "rightHandBack";

/** Toạ độ theo đội đang đứng: depth là khoảng cách tới lưới (âm là phần sân đối phương), lane dương là bên trái. */
export type CourtPoint = readonly [depth: number, lane: number];
export type CourtPosition = readonly [depth: number, height: number, lane: number];

export type Shot = {
  to: CourtPoint;
  /** Độ cao tâm bóng tại đích, mặc định là chạm sàn. */
  toHeight?: number;
  /** Chọn một trong hai: tốc độ rời tay (m/s) hoặc độ cao đỉnh đường bóng (m). */
  speed?: number;
  /**
   * Cú đập mạnh giữ tốc độ: ở tốc độ `speed` mà bóng không qua được lưới để rơi đúng `to` thì chỗ rơi lùi sâu dần
   * về phía điểm này, tới khi vừa qua lưới. Không có thì giữ chỗ rơi và bóng phải đi chậm, bổng hơn.
   */
  deepTo?: CourtPoint;
  apex?: number;
  /** rad/s, dương là topspin. */
  topspin?: number;
  sidespin?: number;
  float?: number;
};

export type BallCue = {
  /** Bóng bay tới đúng điểm chạm sau `time` giây. */
  feed?: {
    from: CourtPosition;
    time: number;
    /** Đích đến khi clip không chạm bóng, chỉ nhìn bóng bay qua. */
    to?: CourtPosition;
    /** Đường bóng treo trước đó, để nhìn kịp khi cú đánh tới quá nhanh. */
    setUp?: { from: CourtPosition; time: number };
  };
  /** Cầm bóng từ đầu clip rồi thả ra để bay tới điểm chạm; không có `release` là giữ mãi. */
  hold?: { by: ContactBy; release?: number };
  /** Bóng nằm sẵn trên sàn tại điểm chạm. */
  onFloor?: boolean;
  contact?: { at: number; by: ContactBy };
  /** Bỏ trống `shot` nghĩa là bắt giữ bóng. */
  shot?: Shot;
};

/** Đồng đội xuất hiện cùng cho các động tác nhiều người. */
export type Partner = {
  clip: string;
  /** Vị trí so với nhân vật chính lúc bắt đầu, theo hệ trục của clip. */
  offset: readonly [x: number, z: number];
  yaw?: number;
  delay?: number;
  /** Đồng đội này là người đánh bóng, dùng `ball` của clip họ. */
  hitsBall?: boolean;
};

export type ClipDef = {
  id: string;
  name: string;
  label: string;
  group: ClipGroup;
  keys: Key[];
  duration: number;
  loop?: boolean;
  /** Quãng đường nhân vật tự đi trong clip (root motion). */
  travel?: readonly (readonly [time: number, x: number, z: number])[];
  /** Góc xoay của nhân vật trong clip, độ. */
  turn?: readonly (readonly [time: number, degrees: number])[];
  /** Khoảng thời gian rời đất. Độ cao suy ra từ thời gian bay nên luôn đúng trọng lực. */
  jumps?: readonly { takeoff: number; land: number }[];
  starts?: Posture;
  ends?: Posture;
  /** Vận tốc [x, z] ứng với clip di chuyển tại chỗ, m/s. */
  velocity?: readonly [x: number, z: number];
  /** Tắt khi đầu phải theo đúng động tác thay vì nhìn bóng. */
  ignoresBall?: boolean;
  ball?: BallCue;
  /** Vị trí đứng để thử động tác. */
  station?: { at: CourtPoint; facing?: number };
  /** Clip chạy ngay trước để tạo đà, ví dụ chạy đà ba bước trước khi đập. */
  leadIn?: string;
  partners?: Partner[];
  roles?: Role[];
  isMvp?: boolean;
};
