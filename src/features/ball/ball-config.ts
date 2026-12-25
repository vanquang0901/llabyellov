/**
 * Thông số bóng theo tài liệu "Thông số và mô tả vật lý - bóng chuyền 3D".
 * Kích thước và khối lượng là số đo bóng thi đấu; phần còn lại là giá trị khởi
 * tạo để chỉnh theo cảm giác chơi. Đơn vị SI: mét, kg, giây, radian.
 */
export type BallConfig = {
  radius: number;
  massKg: number;
  gravity: number;
  gravityScale: number;
  /** Lực cản tỉ lệ bậc nhất với vận tốc (1/s). Để 0 vì đã có `airDrag`. */
  linearDrag: number;
  /** Hệ số cản khí động Cd, lực cản tăng theo bình phương tốc độ. */
  airDrag: number;
  /** Độ xoay giảm dần khi bay (1/s). */
  angularDrag: number;
  groundRestitution: number;
  groundFriction: number;
  /** Ma sát lăn, nhân với gia tốc trọng trường. */
  rollingFriction: number;
  bodyRestitution: number;
  bodyFriction: number;
  /** Gia tốc Magnus = hệ số × (độ xoay × vận tốc). */
  magnusCoefficient: number;
  maxMagnusAcceleration: number;
  /** Bóng float: gia tốc lắc ngang tối đa (m/s²) và tần số lắc (Hz). */
  floatAcceleration: number;
  floatFrequency: number;
  maxSpeed: number;
  maxAngularVelocity: number;
};

export const BALL_CONFIG: BallConfig = {
  radius: 0.105,
  massKg: 0.27,
  gravity: 9.81,
  gravityScale: 1,
  linearDrag: 0,
  airDrag: 0.25,
  angularDrag: 0.05,
  groundRestitution: 0.65,
  groundFriction: 0.35,
  rollingFriction: 0.02,
  bodyRestitution: 0.35,
  bodyFriction: 0.25,
  magnusCoefficient: 0.005,
  maxMagnusAcceleration: 7,
  floatAcceleration: 2.6,
  floatFrequency: 1.1,
  maxSpeed: 40,
  maxAngularVelocity: 80,
};

const AIR_DENSITY = 1.2;

/** Hệ số k trong gia tốc cản a = -k·|v|·v. */
export function getDragFactor({ airDrag, radius, massKg }: BallConfig) {
  return (0.5 * AIR_DENSITY * airDrag * Math.PI * radius ** 2) / massKg;
}
