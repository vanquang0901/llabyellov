import type { Surface } from "@/features/ball/colliders";
import type { FeedbackId, HitKind } from "@/features/vfx/events";
import type { Range } from "@/features/vfx/vfx-config";

/** Một số cố định, hoặc khoảng `[nhẹ, mạnh]` được nội suy theo cường độ 0–1 của cú chạm. */
export type Amount = number | Range;

/**
 * Mọi con số của âm thanh. Mỗi tiếng là vài lớp chồng lên nhau, mỗi lớp là tiếng ồn đã lọc hoặc một
 * nốt. Thời gian tính bằng giây, tần số bằng Hz.
 */
type Envelope = {
  /** Vào trễ hơn đầu tiếng. */
  delay?: number;
  attack: number;
  /** Giữ nguyên độ lớn chừng này rồi mới tắt dần. */
  hold?: number;
  decay: Amount;
  /** Độ lớn đỉnh, 0–1. */
  gain: Amount;
  frequency: Amount;
  /** Tần số cuối tiếng so với đầu tiếng; dưới 1 là trầm dần. */
  glide?: number;
};
export type NoiseLayer = Envelope & { source: "noise"; filter: "lowpass" | "bandpass" | "highpass"; q?: number };
export type ToneLayer = Envelope & {
  source: "sine" | "triangle";
  /** Hạt lăn trong còi: rung cao độ (Hz) và rung độ lớn (0–1). */
  trill?: { rate: number; pitch: number; level: number };
};
export type SoundLayer = NoiseLayer | ToneLayer;
export type Sound = {
  layers: readonly SoundLayer[];
  /** Tiếng cùng loại phải cách nhau ít nhất chừng này, kẻo dính thành một tiếng rè. */
  gap?: number;
  /** Cao độ mỗi lần lệch ngẫu nhiên bao nhiêu phần, để các cú chạm không giống hệt nhau. */
  variation?: number;
  /** Phần tiếng vọng lại từ nhà thi đấu, 0–1. Tiếng báo trên giao diện thì không vang. */
  echo?: number;
};

const PEA = { rate: 34, pitch: 130, level: 0.55 };
/** Còi có hai nốt lệch nhau nên nghe rít và rung. */
const whistle = (hold: number): Sound => ({
  echo: 0.3,
  layers: [
    { source: "triangle", frequency: 2780, trill: PEA, attack: 0.012, hold, decay: 0.07, gain: 0.1 },
    { source: "sine", frequency: 3120, trill: PEA, attack: 0.012, hold, decay: 0.07, gain: 0.08 },
    { source: "noise", filter: "bandpass", frequency: 3400, q: 2, attack: 0.02, hold, decay: 0.05, gain: 0.05 },
  ],
});

/** Lòng bàn tay hoặc hai cẳng tay của người chắn: một tiếng bịch, vào sau `delay` giây. */
const blockThud = (delay: number, share: number): SoundLayer[] => [
  { source: "sine", frequency: [150, 118], glide: 0.55, delay, attack: 0.002, decay: [0.14, 0.24], gain: [0.3 * share, 0.7 * share] },
  { source: "noise", filter: "bandpass", frequency: [800, 1300], q: 0.8, delay, attack: 0.001, decay: [0.06, 0.1], gain: [0.25 * share, 0.7 * share] },
];

export const SOUNDS = {
  /** Lòng bàn tay quất vào bóng: tiếng chát sáng, thân tiếng và tiếng thụp trầm. */
  slap: {
    variation: 0.05,
    echo: 0.22,
    layers: [
      { source: "noise", filter: "bandpass", frequency: [1500, 3400], q: 0.7, attack: 0.001, decay: [0.05, 0.11], gain: [0.2, 0.95] },
      { source: "noise", filter: "lowpass", frequency: [600, 1100], attack: 0.001, decay: [0.08, 0.16], gain: [0.22, 0.6] },
      { source: "sine", frequency: [185, 128], glide: 0.5, attack: 0.002, decay: [0.11, 0.28], gain: [0.2, 0.75] },
    ],
  },
  /** Đầu ngón tay bỏ nhỏ. */
  tip: {
    variation: 0.05,
    echo: 0.12,
    layers: [
      { source: "noise", filter: "bandpass", frequency: [1000, 1500], q: 0.9, attack: 0.002, decay: [0.05, 0.06], gain: [0.16, 0.28] },
      { source: "sine", frequency: [260, 230], glide: 0.7, attack: 0.002, decay: [0.08, 0.11], gain: [0.1, 0.18] },
    ],
  },
  /** Chuyền: hai bàn tay chạm lệch nhau một chút. */
  set: {
    variation: 0.05,
    echo: 0.12,
    layers: [
      { source: "noise", filter: "bandpass", frequency: [850, 1100], q: 0.8, attack: 0.003, decay: [0.055, 0.075], gain: [0.18, 0.3] },
      { source: "noise", filter: "bandpass", frequency: [950, 1250], q: 0.8, delay: 0.013, attack: 0.003, decay: [0.055, 0.075], gain: [0.14, 0.24] },
      { source: "sine", frequency: [230, 205], glide: 0.7, attack: 0.003, decay: [0.1, 0.13], gain: [0.14, 0.24] },
    ],
  },
  /** Đệm bóng bằng cẳng tay: tiếng "thụp" tròn, ít tiếng chát. */
  pass: {
    variation: 0.05,
    echo: 0.18,
    layers: [
      { source: "sine", frequency: [205, 172], glide: 0.5, attack: 0.002, decay: [0.13, 0.22], gain: [0.32, 0.62] },
      { source: "noise", filter: "lowpass", frequency: [700, 1200], attack: 0.002, decay: [0.07, 0.1], gain: [0.24, 0.55] },
    ],
  },
  /** Bóng đập vào tay chắn rồi dội xuống: hai tiếng bịch sát nhau. */
  block: { variation: 0.05, echo: 0.22, layers: [...blockThud(0, 1), ...blockThud(0.045, 0.7)] },
  /** Ôm bóng vào tay. */
  catch: {
    variation: 0.05,
    layers: [{ source: "noise", filter: "lowpass", frequency: 520, attack: 0.004, decay: 0.12, gain: 0.45 }],
  },
  /** Bóng nảy trên sàn: tiếng bụp kèm chút ngân của ruột bóng. */
  bounce: {
    variation: 0.04,
    echo: 0.2,
    layers: [
      { source: "sine", frequency: [190, 138], glide: 0.6, attack: 0.002, decay: [0.1, 0.25], gain: [0.09, 0.75] },
      { source: "noise", filter: "bandpass", frequency: [900, 1700], q: 0.7, attack: 0.001, decay: [0.04, 0.09], gain: [0.05, 0.55] },
      { source: "sine", frequency: [470, 430], attack: 0.002, decay: [0.07, 0.15], gain: [0.02, 0.12] },
    ],
  },
  /** Bóng cọ vào mặt lưới. */
  net: {
    gap: 0.12,
    variation: 0.08,
    echo: 0.1,
    layers: [
      { source: "noise", filter: "bandpass", frequency: [2100, 3000], q: 0.8, glide: 0.6, attack: 0.012, decay: [0.12, 0.24], gain: [0.1, 0.34] },
      { source: "noise", filter: "lowpass", frequency: 420, attack: 0.006, decay: [0.06, 0.1], gain: [0.1, 0.32] },
    ],
  },
  /** Ăng-ten hoặc cột lưới: tiếng keng của ống rỗng. */
  ping: {
    gap: 0.1,
    variation: 0.02,
    echo: 0.25,
    layers: [
      { source: "sine", frequency: 1460, attack: 0.001, decay: [0.22, 0.42], gain: [0.05, 0.13] },
      { source: "sine", frequency: 2390, attack: 0.001, decay: [0.14, 0.28], gain: [0.03, 0.08] },
      { source: "noise", filter: "bandpass", frequency: 2600, q: 1, attack: 0.001, decay: [0.02, 0.03], gain: [0.08, 0.2] },
    ],
  },
  /** Hàng rào, khán đài, tường, trần và đồ đạc. */
  knock: {
    gap: 0.06,
    variation: 0.06,
    echo: 0.25,
    layers: [
      { source: "sine", frequency: [128, 104], glide: 0.6, attack: 0.002, decay: [0.12, 0.24], gain: [0.1, 0.55] },
      { source: "noise", filter: "lowpass", frequency: [380, 750], attack: 0.002, decay: [0.08, 0.13], gain: [0.1, 0.5] },
    ],
  },
  /** Bóng trúng thân người. */
  body: {
    gap: 0.08,
    variation: 0.05,
    layers: [
      { source: "sine", frequency: [150, 126], glide: 0.6, attack: 0.003, decay: [0.08, 0.15], gain: [0.12, 0.42] },
      { source: "noise", filter: "lowpass", frequency: [420, 620], attack: 0.003, decay: [0.06, 0.1], gain: [0.1, 0.34] },
    ],
  },

  /** Hai nốt đi lên khi canh giờ hoàn hảo, vào sau tiếng chạm bóng. */
  perfect: {
    gap: 0.3,
    layers: [
      { source: "sine", frequency: 1175, delay: 0.05, attack: 0.004, decay: 0.16, gain: 0.06 },
      { source: "sine", frequency: 1760, delay: 0.12, attack: 0.004, decay: 0.3, gain: 0.06 },
    ],
  },
  /** Khán giả ồ lên rồi lắng xuống. */
  crowd: {
    gap: 0.5,
    variation: 0.06,
    echo: 0.35,
    layers: [
      { source: "noise", filter: "bandpass", frequency: [560, 680], q: 1.6, glide: 0.85, attack: 0.22, hold: 0.15, decay: [0.8, 2.2], gain: [0.1, 0.5] },
      { source: "noise", filter: "lowpass", frequency: [800, 1200], glide: 0.7, attack: 0.32, hold: 0.1, decay: [0.7, 1.9], gain: [0.03, 0.22] },
    ],
  },
  /** Lực vừa vượt qua một mức; mức càng cao thì nốt càng cao. */
  tick: {
    gap: 0,
    layers: [
      { source: "triangle", frequency: [880, 1480], attack: 0.001, decay: [0.05, 0.07], gain: [0.07, 0.11] },
      { source: "noise", filter: "highpass", frequency: 3500, attack: 0.001, decay: 0.015, gain: [0.03, 0.05] },
    ],
  },

  /** Đế giày miết sàn rồi bật lên. */
  jump: {
    variation: 0.08,
    layers: [
      { source: "noise", filter: "bandpass", frequency: 1500, q: 4, glide: 1.5, attack: 0.006, decay: 0.06, gain: 0.15 },
      { source: "sine", frequency: 105, glide: 0.7, attack: 0.003, decay: 0.12, gain: 0.22 },
    ],
  },
  /** Hai bàn chân chạm sàn lệch nhau một chút. */
  land: {
    variation: 0.06,
    layers: [
      { source: "sine", frequency: 98, glide: 0.6, attack: 0.003, decay: 0.17, gain: 0.36 },
      { source: "noise", filter: "lowpass", frequency: 520, attack: 0.002, decay: 0.09, gain: 0.24 },
      { source: "noise", filter: "lowpass", frequency: 600, delay: 0.035, attack: 0.002, decay: 0.09, gain: 0.18 },
    ],
  },
  /** Thân người chạm sàn rồi trượt đi. */
  dive: {
    layers: [
      { source: "sine", frequency: 92, glide: 0.6, delay: 0.05, attack: 0.004, decay: 0.2, gain: 0.36 },
      { source: "noise", filter: "bandpass", frequency: 1100, q: 0.8, glide: 0.45, attack: 0.05, hold: 0.08, decay: 0.32, gain: 0.14 },
    ],
  },
  /** Đòn chưa dùng được: hai nốt trầm đi xuống. */
  blocked: {
    gap: 0.15,
    layers: [
      { source: "triangle", frequency: 208, attack: 0.006, decay: 0.14, gain: 0.2 },
      { source: "triangle", frequency: 165, delay: 0.09, attack: 0.006, decay: 0.2, gain: 0.2 },
    ],
  },
  cancel: {
    gap: 0.1,
    layers: [{ source: "sine", frequency: 420, glide: 0.55, attack: 0.005, decay: 0.11, gain: 0.12 }],
  },
  switch: {
    gap: 0.05,
    layers: [
      { source: "sine", frequency: 620, attack: 0.003, decay: 0.05, gain: 0.09 },
      { source: "sine", frequency: 930, delay: 0.05, attack: 0.003, decay: 0.07, gain: 0.09 },
    ],
  },
  /** Hết sức: thở ra rồi hít vào. */
  exhausted: {
    gap: 1.5,
    layers: [
      { source: "noise", filter: "bandpass", frequency: 780, q: 1.1, glide: 0.7, attack: 0.1, decay: 0.32, gain: 0.26 },
      { source: "noise", filter: "bandpass", frequency: 1250, q: 1.4, glide: 1.2, delay: 0.5, attack: 0.14, decay: 0.24, gain: 0.16 },
    ],
  },
  /** Còi ngắn cho phép phát bóng, còi dài kết thúc điểm. */
  whistle: whistle(0.2),
  whistleEnd: whistle(0.75),
} as const satisfies Record<string, Sound>;

export type SoundId = keyof typeof SOUNDS;

/** Mỗi loại chạm ra tiếng gì, và tốc độ bóng (m/s) ứng với tiếng nhẹ nhất và mạnh nhất. */
export const HIT_SOUNDS: Record<HitKind, { sound: SoundId; speed: Range }> = {
  spike: { sound: "slap", speed: [8, 28] },
  serve: { sound: "slap", speed: [8, 28] },
  tip: { sound: "tip", speed: [4, 14] },
  set: { sound: "set", speed: [4, 14] },
  receive: { sound: "pass", speed: [5, 24] },
  dive: { sound: "pass", speed: [5, 24] },
  block: { sound: "block", speed: [8, 27] },
  catch: { sound: "catch", speed: [0, 10] },
};
/** Nhân với cường độ của cú đập và phát theo lực người chơi đã nạp. */
export const HIT_POWER: Range = [0.75, 1];

/** Chậm hơn mức nhẹ nhất thì im: bóng sắp nằm yên chạm sàn liên tục. */
export const CONTACT_SOUNDS: Record<Surface, { sound: SoundId; speed: Range }> = {
  floor: { sound: "bounce", speed: [0.9, 22] },
  net: { sound: "net", speed: [1.5, 18] },
  post: { sound: "ping", speed: [1, 18] },
  antenna: { sound: "ping", speed: [1, 18] },
  barrier: { sound: "knock", speed: [1, 18] },
  stand: { sound: "knock", speed: [1, 18] },
  wall: { sound: "knock", speed: [1, 18] },
  ceiling: { sound: "knock", speed: [1, 18] },
  furniture: { sound: "knock", speed: [1, 18] },
  player: { sound: "body", speed: [1.5, 20] },
};

/** Khán giả hào hứng tới đâu khi `intensity` của khoảnh khắc bằng 1, 0–1. */
export const CROWD_EXCITEMENT: Record<FeedbackId, number> = {
  perfectReceive: 0.15, perfectServe: 0.2, powerfulSpike: 0.35, successfulBlock: 0.45, divingSave: 0.55,
  matchPoint: 0.4, pointScored: 0.7, ace: 0.85, matchVictory: 1,
};

/** Tiếng ngân nhỏ, cao dần theo lực trong lúc giữ chuột. */
export const CHARGE_HUM = {
  frequency: [150, 390], gain: [0.03, 0.09], cutoff: 900,
  /** Cao độ và độ lớn bám theo lực trong chừng này. */
  glide: 0.03, release: 0.05,
} as const satisfies Record<string, Range | number>;

export const MIX = {
  /** Nhiều tiếng hơn mức này thì tiếng cũ nhất phải tắt. */
  maxVoices: 14,
  /** Tiếng bị cắt ngang tắt dần trong chừng này để không nghe tiếng "tách". */
  fade: 0.03,
  gap: 0.03,
  /** Tới `near` mét nghe đủ, xa thêm `half` mét thì nhỏ còn một nửa. */
  distance: { near: 5, half: 16 },
  /** Đứng ở `far` mét thì tiếng chỉ còn tới tần số này, Hz. */
  dullness: { near: 18000, far: 3200, farDistance: 32 },
  /** Tiếng vọng của nhà thi đấu tắt hẳn sau chừng này. */
  hallSeconds: 1.2,
  /** Hạ mọi tiếng trước khi vào bộ nén, để tiếng lẻ đi qua nguyên vẹn và chỉ các tiếng chồng lên nhau mới bị nén. */
  headroom: 0.35,
  limiter: { threshold: -8, knee: 6, ratio: 14, attack: 0.002, release: 0.14 },
  primeSeconds: 0.6,
};
