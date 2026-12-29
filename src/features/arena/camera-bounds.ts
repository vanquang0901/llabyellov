import { PORTAL } from "./assets/corner-frame";
import { STAND, STAND_FRONT, STAND_HEIGHT } from "./dimensions";

const SLOPE = STAND.riser / STAND.tread;
const ON_FLOOR = 0.5;
const ABOVE_FRONT_ROW = 1.4;
const ABOVE_CORNER = STAND_HEIGHT + 0.8;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

/**
 * Độ cao thấp nhất của camera tại (x, z). Đường dốc khán đài được kéo dài ra
 * ngoài nhà, nên camera không chui vào bê tông và luôn nhìn qua được khán đài
 * xuống sân. Hàm liên tục để hình không bị giật khi kéo qua mép.
 */
export function getMinCameraHeight(x: number, z: number) {
  const depthX = Math.abs(x) - STAND_FRONT.x;
  const depthZ = Math.abs(z) - STAND_FRONT.z;
  const depth = Math.max(depthX, depthZ);
  const overStand = depth <= 0
    ? ON_FLOOR + (ABOVE_FRONT_ROW - ON_FLOOR) * clamp01(depth + 1)
    : ABOVE_FRONT_ROW + depth * SLOPE;

  // Khối góc cao bằng lối đi trên cùng, bắt đầu từ tường chéo.
  const u = depthX + STAND.cornerInset;
  const v = depthZ + STAND.cornerInset;
  if (u <= 0 || v <= 0) return overStand;
  const cornerRamp = clamp01((u + v - PORTAL.setback) / 2 + 1);
  return Math.max(overStand, ABOVE_CORNER * cornerRamp);
}
