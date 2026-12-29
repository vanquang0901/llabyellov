/** Bốn mức lực theo phần trăm thanh lực. `upTo` là mốc cuối của mức đó. */
export const POWER_STAGES = [
  { id: "low", label: "Nhẹ", upTo: 0.3 },
  { id: "medium", label: "Vừa", upTo: 0.6 },
  { id: "high", label: "Mạnh", upTo: 0.85 },
  { id: "max", label: "Tối đa", upTo: 1 },
] as const;
export type PowerStage = (typeof POWER_STAGES)[number];

/** Xét theo phần trăm đã làm tròn, để tên mức luôn khớp con số trên thanh lực. */
export const getPowerStage = (power: number): PowerStage =>
  POWER_STAGES.find(({ upTo }) => Math.round(power * 100) <= upTo * 100) ?? POWER_STAGES[POWER_STAGES.length - 1];

export const POWER_CONFIG = {
  /** Giữ chuột bao lâu thì đầy lực. Trên không chỉ có chừng nửa giây từ lúc bật nhảy tới lúc chạm bóng nên nạp nhanh hơn hẳn. */
  chargeSeconds: { ground: 0.85, air: 0.3 },
  /** Từ mức này trở lên bóng bắt đầu khó kiểm soát; tới 100% thì lệch thêm chừng này lần. */
  overpower: { from: 0.85, scatter: 1.1 },
  /** Lực 0% thì tay chỉ lấy đà và vung theo chừng này phần so với động tác mẫu; 100% là vung trọn. */
  softestSwing: 0.4,
};

/** Lực sau khi giữ chuột thêm `seconds` giây. */
export const chargeUp = (power: number, seconds: number, isAirborne: boolean) =>
  Math.min(1, power + seconds / POWER_CONFIG.chargeSeconds[isAirborne ? "air" : "ground"]);

/** Phần cộng thêm vào độ lệch khi dùng quá nhiều lực, 0 là không phạt. */
export function getOverpower(power: number) {
  const { from, scatter } = POWER_CONFIG.overpower;
  return Math.max(0, (power - from) / (1 - from)) * scatter;
}

/** Biên độ vung tay theo lực, 1 là đúng động tác mẫu. Tăng đều nên mức lực nào trông cũng khác nhau. */
export const getSwingAmplitude = (power: number) =>
  POWER_CONFIG.softestSwing + (1 - POWER_CONFIG.softestSwing) * Math.min(1, Math.max(0, power));
