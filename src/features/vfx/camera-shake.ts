export type ShakeLimits = {
  /** Độ lệch ngang và dọc lớn nhất, mét. */
  maxOffset: number;
  /** Góc nghiêng lớn nhất, radian. */
  maxRoll: number;
  /** Số nhịp rung mỗi giây. */
  frequency: number;
  /** Chấn động mất đi mỗi giây; 2,5 nghĩa là cú mạnh nhất tắt sau 0,4 giây. */
  decay: number;
};

/** Hai sóng lệch nhịp cộng lại: rung không đều mà vẫn lặp lại được, bắt đầu từ đỉnh 1 và nằm trong ±1. */
const wave = (phase: number) => 0.65 * Math.cos(phase) + 0.35 * Math.cos(phase * 2.17);

/**
 * Rung camera theo mức chấn động 0–1. Biên độ tỉ lệ bình phương nên cú nhẹ gần như không thấy.
 * Cả nhịp rung chỉ dài vài khung hình, nên khung hình đầu phải là đỉnh: máy nhanh hay chậm đều thấy lệch như nhau.
 */
export function createCameraShake({ maxOffset, maxRoll, frequency, decay }: ShakeLimits) {
  /** Độ lệch trong hệ trục camera: mét và radian. */
  const offset = { x: 0, y: 0, roll: 0 };
  let trauma = 0;
  let time = 0;
  const shake = {
    offset,
    isEnabled: true,
    addTrauma(amount: number) {
      if (!shake.isEnabled) return;
      if (amount <= 0) return;
      time = 0;
      trauma = Math.min(1, trauma + amount);
    },
    /** Dùng thời gian thật để rung không chậm lại theo cảnh quay chậm. */
    update(realDelta: number) {
      if (!shake.isEnabled || trauma === 0) return shake.clear();
      const phase = time * frequency * Math.PI * 2;
      const strength = trauma * trauma;
      offset.x = strength * maxOffset * wave(phase);
      // Cú va giật khung hình xuống trước rồi mới dội lên.
      offset.y = -strength * maxOffset * wave(phase * 1.31);
      offset.roll = strength * maxRoll * wave(phase * 0.83);
      time += realDelta;
      trauma = Math.max(0, trauma - decay * realDelta);
    },
    clear() {
      trauma = 0;
      offset.x = 0;
      offset.y = 0;
      offset.roll = 0;
    },
  };
  return shake;
}

export type CameraShake = ReturnType<typeof createCameraShake>;
