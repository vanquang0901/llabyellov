import { Color, MathUtils } from "three";
import type { ClearanceOptions } from "./ball-clearance";
import type { ShakeLimits } from "./camera-shake";
import type { DetailLimits } from "./detail-meter";
import type { FeedbackId, FeedbackTier, Grade, HitKind } from "./events";
import type { FlashLimits } from "./impact-flash";
import { SLIDE_STEP, type BodyPart } from "./motion-sensor";
import type { ParticleStyle } from "./particles";
import type { PulseStyle } from "./pulse-pool";
import type { Strand } from "./ribbon";

/**
 * Hai đầu của một khoảng: giá trị ở mức nhẹ nhất và mạnh nhất. Khoảng tốc độ hoặc
 * lực đầu vào đổi ra cường độ 0–1, các khoảng còn lại được nội suy theo cường độ đó.
 */
export type Range = readonly [weak: number, strong: number];

/** Đổi tốc độ hoặc lực thành cường độ 0–1. */
export const getIntensity = ([weak, strong]: Range, value: number) => MathUtils.clamp(MathUtils.inverseLerp(weak, strong, value), 0, 1);
export const pick = ([weak, strong]: Range, intensity: number) => MathUtils.lerp(weak, strong, intensity);

/** Mức ăn mừng, khi `intensity` của khoảnh khắc bằng 1. */
export type FeedbackLevel = {
  /** Số vòng lan nối tiếp nhau trên sàn. */
  rings: number;
  /** Nhân với kích thước vòng, chùm tia và dải sáng. */
  scale: number;
  /** Độ đậm của dải sáng lướt sàn, 0–1; 0 là không có. */
  sweep: number;
  /** Số mảnh giấy thả mỗi giây, và thả trong bao nhiêu giây. */
  paperPerSecond: number;
  paperSeconds: number;
  /** Độ đậm của chùm tia ngắn tại chính điểm chạm, 0–1; 0 là không có. */
  burst: number;
  /** Độ đậm của vòng mảnh loang ra sau khi chùm tia tắt, 0–1; 0 là không có. */
  halo: number;
};

/** Mỗi khoảnh khắc thuộc một bậc; ghi thêm mục nào thì mục đó thay cho giá trị của bậc. */
export type FeedbackMoment = {
  tier: FeedbackTier;
  color: Color;
  /** Màu của vòng lan và dải sáng trên sàn; bỏ trống thì dùng `color`. Cam và vàng chìm hẳn vào sàn cam. */
  floorColor?: Color;
} & Partial<FeedbackLevel>;

/** Bụi bốc lên quanh một chỗ chạm sàn. */
export type DustBurst = {
  /** Tốc độ ứng với cú nhẹ nhất và mạnh nhất, m/s. */
  speed: Range;
  /** Số hạt. */
  count: Range;
  /** Nhân với kích thước hạt và vùng rải. */
  scale: Range;
  /** Vận tốc bốc lên, m/s. */
  rise: number;
  dust: ParticleStyle;
  /** Vết phấn mờ tại chỗ chạm. */
  smudge: PulseStyle;
};

/** Dải vệt bám theo một điểm đang chuyển động. */
export type TrailStyle = {
  /** Tốc độ bắt đầu thấy vệt và tốc độ vệt rõ nhất, m/s. */
  speed: Range;
  /** Chiều dài ngắn nhất và dài nhất, mét. */
  length: Range;
  /** Quãng đường cũ hơn ngần này giây thì bỏ, kể cả khi dải chưa đủ dài. */
  lifetime: Range;
  /** Bề ngang ở đầu dải, mét. */
  width: number;
  /** Bề ngang còn lại ở đuôi so với đầu, 0–1. */
  tail: number;
  /** Nguồn chậm đột ngột thì vệt ngắn lại và mờ dần trong ngần này giây thay vì tắt phụt. */
  fade: number;
  /** Độ đậm lúc vừa thấy và lúc rõ nhất, 0–1. */
  opacity: Range;
  color: Color;
  /** Các sợi của dải, sợi quan trọng đứng trước; mức chất lượng quyết định dùng mấy sợi. Bỏ trống là một sợi. */
  strands?: readonly Strand[];
};

type HitTrail = TrailStyle & {
  /** Độ đậm của cú thường so với cú đập uy lực, 0–1. */
  normalStrength: number;
};

/** Chớp, vòng lan và vụn bật ra khi tay chạm bóng. */
export type ContactBurst = {
  /** Tốc độ bóng ứng với cú chạm nhẹ nhất và mạnh nhất, m/s. */
  speed: Range;
  /** Nhân với kích thước chớp và vòng. */
  scale: Range;
  /** Nhân với độ đậm chớp và vòng. */
  strength: Range;
  /** Luôn trắng: trắng là màu của tiếp xúc. Màu nhấn nằm ở vòng. */
  flash: PulseStyle;
  ring: PulseStyle;
  /** Cường độ từ mức này trở lên mới có vòng, 0–1. */
  ringIntensity: number;
  /** Số vụn. */
  count: Range;
  grain: ParticleStyle;
};

type HandBurst = ContactBurst & {
  /** Phần vận tốc bóng truyền cho vụn, 0–1. */
  carry: number;
};

/** Vụn văng dọc theo lưới sang hai bên rồi bốc nhẹ lên trước khi rơi, m/s. */
export type NetScatter = { spread: number; rise: number };

/** Chỗ bóng chạm làm bốc lên làn bụi khô. */
export type PuffSource = "arm" | "fingers" | "body" | "net" | "obstacle";

/** Việc của nhân vật mà cường độ chỉnh được riêng. */
export type CharacterEffect = "footstep" | "jump" | "landing" | "dive" | "spike";

export type VfxConfig = {
  /** Công tắc và giới hạn chung. `setQuality`, `setShakeEnabled`, `setTrailsEnabled` ghi vào đây. */
  global: {
    /** Tắt là không phát và không vẽ gì, như mức `off`. */
    isEnabled: boolean;
    quality: VfxQuality;
    hasShake: boolean;
    /** Vệt bóng, vệt tay và vệt nhoè chân. */
    hasTrails: boolean;
    /** Trần cứng cho tổng số hạt của ba kho bụi, vụn và giấy; vượt thì cả ba kho cùng thu nhỏ theo tỉ lệ. */
    maxActiveParticles: number;
    distance: DetailLimits;
  };
  /** Nhân với số hạt và độ đậm theo từng việc của nhân vật; 0 là tắt. */
  character: Record<CharacterEffect, number>;
  /** Sức chứa của từng kho, tính cho mức chất lượng cao nhất: thiếu chỗ thì giấy ăn mừng biến mất giữa chừng. */
  pools: Record<"dust" | "grain" | "paper" | "ring" | "smudge" | "skid" | "sweep" | "flash", number>;
  /** Độ đậm của cú nhẹ nhất và mạnh nhất, nhân với `opacity` của mọi hiệu ứng không có khoảng riêng. */
  strength: Range;
  /** Bụi và vệt mờ dần khi lại gần bóng (bán kính 0,105 m), để lúc nào cũng nhìn rõ bóng. */
  ballClearance: Record<"trail" | "particle", ClearanceOptions>;
  impactFlash: FlashLimits;
  /** Bước chân, theo tốc độ chạy. */
  footstep: DustBurst & {
    /** Vận tốc bụi bị đế giày hất ngược hướng chạy ở tốc độ cao nhất, m/s. */
    push: number;
    /** Đế giày miết sàn khi chạy ngang. */
    friction: {
      /** Tốc độ chạy, m/s. */
      speed: Range;
      /** Phần vận tốc hướng sang bên hông phải từ mức này trở lên, 0–1. */
      lateral: number;
      count: Range;
      grain: ParticleStyle;
      skid: PulseStyle;
      /** Chiều dài vệt miết, mét. */
      skidLength: Range;
    };
  };
  /** Phanh gấp hoặc đổi hướng đột ngột, theo tốc độ đang lao. */
  stop: DustBurst & {
    /** Vận tốc bụi văng theo hướng đang lao ở cú mạnh nhất, m/s. */
    push: number;
    skid: PulseStyle;
    /** Chiều dài vệt miết giày, mét. */
    skidLength: Range;
  };
  /** Giậm nhảy, theo tốc độ bật lên. */
  takeoff: DustBurst;
  /** Tiếp đất sau cú nhảy, theo tốc độ rơi. */
  landing: DustBurst & {
    ring: PulseStyle;
    /** Rơi nhanh từ mức này trở lên mới có vòng xung kích và rung, m/s. */
    ringSpeed: number;
  };
  /** Chân đạp sàn khi bắt đầu lao người, theo tốc độ lao. */
  diveStart: DustBurst & {
    /** Vận tốc bụi bị đạp ngược hướng lao, m/s. */
    push: number;
  };
  /** Trượt trên sàn, số hạt tính cho mỗi quãng `SLIDE_STEP`. */
  slide: {
    /** Tốc độ trượt, m/s. */
    speed: Range;
    dustCount: Range;
    grainCount: Range;
    /** Phần vận tốc trượt truyền cho bụi và vụn, 0–1. */
    carry: number;
    /** Vận tốc bụi bốc lên, m/s. */
    rise: number;
    dust: ParticleStyle;
    grain: ParticleStyle;
    skid: PulseStyle;
    /** Dài hơn `SLIDE_STEP` để các vệt nối liền nhau, mét. */
    skidLength: number;
  };
  /** Thân người chạm sàn. Ngực và chậu được tay đỡ nên chỉ hạ xuống 0,6–1,2 m/s. */
  bodyImpact: DustBurst;
  /** Bộ phận càng nhỏ thì bụi do va chạm và trượt càng ít, 0–1. */
  partWeight: Record<BodyPart | "foot", number>;
  /** Lớp bụi mỏng còn lơ lửng sau cú va chạm mạnh với sàn, chỉ có ở mức có `hasExtras`. Số hạt lấy bớt từ bụi chính. */
  haze: {
    /** Cường độ va chạm từ mức này trở lên mới có, 0–1. */
    minIntensity: number;
    count: Range;
    dust: ParticleStyle;
  };
  /** Vòng mảnh thu về bàn tay ngay trước cú đập, theo thời gian của clip. */
  windUp: {
    /** Hiện ra trước lúc chạm bóng ngần này giây. */
    lead: number;
    /** `size` là bề ngang lúc mới hiện và lúc tay sắp chạm bóng. */
    ring: Omit<PulseStyle, "life">;
  };
  /** Vệt tay đánh, theo tốc độ bàn tay. */
  armTrail: HitTrail;
  /** Vệt nhoè ở chân đang vung khi chạy nước rút, thay cho motion blur. `speed` là tốc độ chạy. */
  limbSmear: TrailStyle;
  /** Vệt bóng, theo tốc độ bóng. */
  ballTrail: HitTrail & {
    /** Màu các sợi `isAccent` sau cú đập hoặc phát uy lực. Sợi giữa giữ `color`, vì cam chìm vào sàn cam. */
    powerfulColor: Color;
    /** Độ đậm của bóng float so với cú đập uy lực, 0–1. */
    floatStrength: number;
  };
  /** Nét cong ôm mặt bóng, chạy quanh đúng trục xoáy. */
  spinLines: {
    /** Tốc độ xoáy, rad/s. */
    spin: Range;
    /** Bóng chậm thì nhìn rõ múi bóng quay, không cần nét, m/s. */
    ballSpeed: Range;
    /** Độ đậm lớn nhất, 0–1. */
    opacity: number;
    color: Color;
    /** Bóng vừa chạm sàn thì nét tan trong ngần này giây. */
    fade: number;
    /** Số nét. */
    count: number;
    /** Khoảng cách vĩ độ giữa hai nét, radian. */
    spacing: number;
    /** Khoảng cách tới tâm bóng, mét. */
    radius: number;
    /** Bề ngang ở đầu nét, mét. */
    width: number;
    /** Độ dài nét, radian. */
    arc: number;
  };
  /** Đập và phát bóng, theo tốc độ bóng bay ra. */
  hitFlash: HandBurst & {
    /** Nhân với `strength` theo loại chạm, 0–1; 0 là không có hiệu ứng. */
    kindStrength: Record<HitKind, number>;
    /** Nhân với `strength` theo độ chuẩn khi canh giờ. */
    gradeStrength: Record<Grade, number>;
    /** Nhân với cường độ theo lực người chơi đã nạp. */
    powerStrength: Range;
    /** Cú đập hoặc phát từ tốc độ này trở lên là uy lực, m/s. */
    powerfulSpeed: number;
    /** Màu vòng và vụn của cú uy lực. */
    powerfulColor: Color;
    powerfulGrain: ParticleStyle;
  };
  /**
   * Chuyền, đỡ, bỏ nhỏ, theo tốc độ lớn hơn giữa lúc bóng tới và lúc rời tay. Bóng bay chậm nên
   * che chỗ chạm lâu: chớp phải rộng và lâu hơn cú đập mới ló ra quanh bóng.
   */
  softHit: HandBurst & {
    /** Màu vòng khi đỡ hoặc lao cứu bóng. */
    defenceColor: Color;
  };
  /** Bóng chạm sàn. */
  floorHit: DustBurst & {
    ring: PulseStyle;
    /** Cường độ từ mức này trở lên mới có vòng, 0–1. */
    ringIntensity: number;
  };
  /** Bóng chạm lưới, theo tốc độ chạm (m/s): vài sợi bụi vải văng ra. */
  netHit: NetScatter & { speed: Range; strength: Range; count: Range; fibre: ParticleStyle };
  /** Làn bụi khô ở những chỗ không phải mặt sàn, theo tốc độ chạm (m/s). */
  dryPuff: {
    speed: Range;
    count: Range;
    /** Nhân với số hạt và độ đậm, 0–1. */
    weight: Record<PuffSource, number>;
    dust: ParticleStyle;
  };
  /** Bóng đập vào tay chắn, theo tốc độ bóng lao tới. */
  block: ContactBurst & NetScatter;
  /** Luồng khí của bóng float. */
  floatAir: {
    /** Tốc độ bóng, m/s. */
    speed: Range;
    /** Số sợi khí mỗi giây. */
    perSecond: number;
    /** Sinh ra sau bóng ngần này mét. */
    behind: number;
    /** Phần vận tốc bóng truyền cho sợi khí, 0–1. */
    carry: number;
    wisp: ParticleStyle;
  };
  /** Rung camera: giới hạn biên độ và chấn động 0–1 của từng loại va chạm. */
  shake: ShakeLimits & {
    /** Cú đập hoặc phát uy lực, theo tốc độ bóng. */
    spike: Range;
    /** Cú chắn, theo tốc độ bóng lao tới. */
    block: Range;
    /** Cú tiếp đất mạnh nhất của người đang được điều khiển. */
    landing: number;
  };
  /** Ăn mừng trong sân: vòng lan trên sàn, dải sáng lướt qua, giấy bay từ trên cao. */
  feedback: {
    /** Nhân với kích thước theo `intensity` của khoảnh khắc. */
    scale: Range;
    ring: PulseStyle;
    /** Khoảng cách giữa hai vòng liên tiếp, giây. */
    ringDelay: number;
    sweep: PulseStyle;
    /** Quãng đường dải sáng lướt qua, mét. */
    sweepLength: number;
    paper: ParticleStyle;
    /** Giấy hiện ra trong khoảng độ cao này, mét. Camera sau lưng chỉ nhìn thấy tới chừng 4,3 m. */
    paperHeight: Range;
    /** Nét nhấn hướng về camera. Điểm chạm sát sàn thì nâng lên `minHeight` mét cho khỏi bị sàn cắt. */
    emphasis: { burst: PulseStyle; halo: PulseStyle; minHeight: number };
    tiers: Record<FeedbackTier, FeedbackLevel>;
    moments: Record<FeedbackId, FeedbackMoment>;
  };
};

/** Mỗi màu một ý nghĩa, dùng thống nhất ở mọi hiệu ứng. Chỉ giấy ăn mừng có thêm màu của bóng. */
export const PALETTE = {
  /** Bụi phấn và vết trên sàn. */
  dust: new Color("#f5f3ee"),
  dustShade: new Color("#e4e1da"),
  /** Tay hoặc bóng vừa chạm. */
  contact: new Color("#fffaf2"),
  /** Chuyển động: vệt bóng, vệt tay, vệt nhoè chân, nét xoáy, luồng khí. */
  motion: new Color("#c4ecf8"),
  /** Cú đánh uy lực. */
  power: new Color("#ff9d45"),
  perfect: new Color("#ffd447"),
  /** Đỡ, chắn, lao cứu bóng. */
  defence: new Color("#5aa2ff"),
};

/**
 * Bụi phấn bốc lên từ sàn: nở nhanh, hãm nhanh rồi tan tại chỗ. Mỗi hạt sống 0,7–1,3 lần `life`
 * và lúc sinh ra to 0,75–1,25 lần `size`, nên các số ở đây là giá trị giữa khoảng.
 */
const FLOOR_DUST: ParticleStyle = {
  colors: [PALETTE.dust, PALETTE.dustShade],
  opacity: 0.7,
  life: 0.38,
  hold: 0.3,
  size: 0.08,
  growth: 1.8,
  gravity: 0,
  drag: 5,
  spin: 1.2,
  radius: 0.07,
  outward: 0.5,
  jitter: 0.12,
};

/** Hạt li ti bật ra khỏi chỗ chạm rồi rơi xuống. */
const GRAIN: ParticleStyle = {
  colors: [PALETTE.dust, PALETTE.contact],
  opacity: 0.8,
  life: 0.26,
  hold: 0.4,
  size: 0.02,
  growth: 0,
  gravity: 0.7,
  drag: 2.2,
  spin: 9,
  radius: 0.05,
  outward: 0.9,
  jitter: 1.3,
};

const CONTACT_SMUDGE: PulseStyle = { color: PALETTE.dust, opacity: 0.16, life: 0.4, size: [0.22, 0.34] };
const CONTACT_FLASH: PulseStyle = { color: PALETTE.contact, opacity: 1, life: 0.09, size: [0.38, 0.7] };
const CONTACT_RING: PulseStyle = { color: PALETTE.contact, opacity: 0.55, life: 0.14, size: [0.26, 0.8] };

/** Dáng thuôn và nhịp tan chung của mọi dải vệt. */
const TAPER = { tail: 0.35, fade: 0.12 };
/** Từ cú nhún nhẹ tới cú bật nhảy đập bóng, m/s. */
const JUMP_SPEED: Range = [1.2, 4.2];

export const VFX_CONFIG: VfxConfig = {
  global: {
    isEnabled: true,
    quality: "high",
    hasShake: true,
    hasTrails: true,
    maxActiveParticles: 1000,
    // Camera khi chơi cách pha bóng 5–18 m, góc toàn sân tới cuối sân bên kia 28 m: trong 20 m luôn đủ hạt.
    distance: { isEnabled: true, full: 20, cull: 55, minDetail: 0.3 },
  },
  character: { footstep: 1, jump: 1, landing: 1, dive: 1, spike: 1 },
  pools: { dust: 340, grain: 180, paper: 480, ring: 16, smudge: 40, skid: 56, sweep: 3, flash: 24 },
  strength: [0.5, 1],
  ballClearance: { trail: { inner: 0.08, outer: 0.107 }, particle: { inner: 0.1, outer: 0.22 } },
  impactFlash: { setback: 0.14, maxOpacity: 0.8 },

  // Đi bộ 1,4 m/s không có bụi, chạy hết tốc độ là 5 m/s.
  footstep: {
    speed: [1.6, 5],
    count: [3, 6],
    scale: [0.65, 1.1],
    rise: 0.5,
    push: 1.5,
    // Hạt chỉ vài điểm ảnh ở camera sau lưng nên phải đậm hơn bụi tiếp đất mới đọc được.
    dust: { ...FLOOR_DUST, opacity: 0.95, life: 0.3, size: 0.095, growth: 2, outward: 0.6 },
    smudge: { ...CONTACT_SMUDGE, opacity: 0.2, life: 0.3, size: [0.18, 0.24] },
    // Chạy tới lệch hông nhiều nhất 0,16; chạy ngang là 0,47 và lướt ngang là 1.
    friction: {
      speed: [2, 4.5],
      lateral: 0.35,
      count: [1, 3],
      grain: { ...GRAIN, outward: 0.5, jitter: 0.6 },
      skid: { color: PALETTE.dust, opacity: 0.2, life: 0.4, size: [0.08, 0.09] },
      skidLength: [0.12, 0.26],
    },
  },
  stop: {
    speed: [0, 5],
    count: [4, 9],
    scale: [0.8, 1.1],
    rise: 0.5,
    push: 1.3,
    dust: FLOOR_DUST,
    smudge: { ...CONTACT_SMUDGE, opacity: 0.2 },
    skid: { color: PALETTE.dust, opacity: 0.26, life: 0.7, size: [0.09, 0.1] },
    skidLength: [0.18, 0.45],
  },
  takeoff: {
    speed: JUMP_SPEED,
    count: [5, 9],
    scale: [0.8, 1.15],
    rise: 0.55,
    // Rải rộng hơn hai bàn chân, không thì chính đôi giày che mất bụi.
    dust: { ...FLOOR_DUST, life: 0.34, radius: 0.12, outward: 1.4 },
    smudge: { ...CONTACT_SMUDGE, opacity: 0.2 },
  },
  landing: {
    speed: JUMP_SPEED,
    count: [8, 15],
    scale: [0.8, 1.3],
    rise: 0.5,
    dust: { ...FLOOR_DUST, radius: 0.16, outward: 2.1 },
    smudge: { ...CONTACT_SMUDGE, opacity: 0.22, size: [0.3, 0.46] },
    ring: { color: PALETTE.dust, opacity: 0.4, life: 0.28, size: [0.35, 1.3] },
    ringSpeed: 3.6,
  },
  diveStart: {
    speed: [1.5, 4],
    count: [4, 8],
    scale: [0.8, 1.1],
    rise: 0.5,
    push: 1.2,
    dust: { ...FLOOR_DUST, life: 0.32 },
    smudge: { ...CONTACT_SMUDGE, opacity: 0.2 },
  },
  slide: {
    speed: [0.6, 4],
    dustCount: [1.5, 5],
    grainCount: [0.6, 2.4],
    carry: 0.35,
    rise: 0.7,
    // Rải rộng hơn thân người, không thì cả làn bụi bị chính người đang trượt che mất.
    dust: { ...FLOOR_DUST, life: 0.5, size: 0.11, radius: 0.28, outward: 0.7 },
    grain: { ...GRAIN, life: 0.32, radius: 0.22, outward: 0.6, jitter: 0.8 },
    skid: { color: PALETTE.dust, opacity: 0.42, life: 1.2, size: [0.2, 0.24] },
    skidLength: SLIDE_STEP * 1.7,
  },
  bodyImpact: {
    speed: [0.3, 1.5],
    count: [9, 18],
    scale: [1, 1.4],
    rise: 0.8,
    dust: { ...FLOOR_DUST, life: 0.52, size: 0.11, radius: 0.3, outward: 2 },
    smudge: { ...CONTACT_SMUDGE, opacity: 0.36, life: 0.7, size: [0.55, 0.85] },
  },
  partWeight: { chest: 1, hip: 1, knee: 0.6, hand: 0.5, foot: 0.4 },
  haze: {
    minIntensity: 0.45,
    count: [2, 4],
    // To và nhạt: phải thấy khác mức cao mà vạch sân bên dưới vẫn đọc được.
    dust: { ...FLOOR_DUST, opacity: 0.4, life: 0.5, size: 0.45, growth: 0.9, drag: 4, radius: 0.2, outward: 0.9 },
  },

  windUp: { lead: 0.14, ring: { color: PALETTE.motion, opacity: 0.4, size: [0.6, 0.26] } },
  // Bàn tay đạt khoảng 8 m/s khi vung tới bóng và 12 m/s ngay sau khi chạm.
  armTrail: {
    ...TAPER,
    speed: [4, 12], length: [0.25, 1.1], lifetime: [0.08, 0.16], width: 0.09, opacity: [0.2, 0.55], color: PALETTE.motion, normalStrength: 0.7,
  },
  limbSmear: { ...TAPER, speed: [3, 5], length: [0.15, 0.45], lifetime: [0.04, 0.06], width: 0.11, opacity: [0.08, 0.2], color: PALETTE.motion },
  ballTrail: {
    ...TAPER,
    speed: [6, 24], length: [0.25, 1.2], lifetime: [0.08, 0.22], width: 0.045, opacity: [0.2, 0.55], color: PALETTE.motion,
    normalStrength: 0.85,
    floatStrength: 0.25,
    powerfulColor: PALETTE.power,
    // Hai sợi bên chạy sát ngoài mép bóng (bán kính 0,105): bóng bay thẳng ra xa che mất sợi giữa thì vẫn còn chúng.
    strands: [
      { offset: 0, width: 1, reach: 1, strength: 1 },
      { offset: 0.13, width: 1, reach: 0.85, strength: 1, isAccent: true },
      { offset: -0.13, width: 1, reach: 0.7, strength: 1, isAccent: true },
      { offset: 0.042, width: 0.4, reach: 0.55, strength: 0.7 },
      { offset: -0.045, width: 0.4, reach: 0.95, strength: 0.7 },
    ],
  },
  spinLines: {
    spin: [10, 50], ballSpeed: [3, 7], opacity: 0.32, color: PALETTE.motion, fade: 0.12,
    count: 3, spacing: 0.55, radius: 0.109, width: 0.012, arc: 1.7,
  },

  hitFlash: {
    speed: [6, 27],
    scale: [0.65, 1.25],
    strength: [0.4, 1],
    kindStrength: { serve: 0.8, spike: 1, tip: 0.6, set: 0.6, receive: 0.9, dive: 0.9, block: 1, catch: 0 },
    gradeStrength: { perfect: 1.15, good: 1, early: 0.7, late: 0.7 },
    powerStrength: [0.8, 1],
    flash: CONTACT_FLASH,
    ring: CONTACT_RING,
    ringIntensity: 0.5,
    // Cú hoàn hảo nhân thêm 1,15 vẫn không quá 18 vụn ở mức cao nhất.
    count: [8, 12],
    carry: 0.12,
    grain: GRAIN,
    powerfulSpeed: 20,
    powerfulColor: PALETTE.power,
    powerfulGrain: { ...GRAIN, colors: [PALETTE.contact, PALETTE.power], size: 0.024 },
  },
  softHit: {
    speed: [6, 24],
    scale: [0.9, 1.2],
    strength: [0.6, 1],
    flash: { ...CONTACT_FLASH, opacity: 0.8, life: 0.1, size: [0.46, 0.7] },
    ring: { ...CONTACT_RING, opacity: 0.42, life: 0.16, size: [0.28, 0.66] },
    ringIntensity: 0.4,
    count: [3, 8],
    carry: 0.12,
    grain: GRAIN,
    defenceColor: PALETTE.defence,
  },
  floorHit: {
    // Chậm hơn 2 m/s là bóng nảy lắt nhắt sắp nằm yên.
    speed: [2, 22],
    count: [5, 11.5],
    scale: [0.65, 1.1],
    rise: 0.45,
    // Văng đủ nhanh để thoát ra khỏi chân bóng, nơi bụi bị làm mờ cho khỏi che bóng.
    dust: { ...FLOOR_DUST, life: 0.27, size: 0.058, radius: 0.1, outward: 2.4 },
    smudge: { ...CONTACT_SMUDGE, opacity: 0.22, size: [0.16, 0.26] },
    ring: { color: PALETTE.dust, opacity: 0.85, life: 0.24, size: [0.32, 0.64] },
    ringIntensity: 0.15,
  },
  netHit: {
    // Chạm nhẹ hơn 6 m/s thì lưới phồng lên là đủ, không cần hạt.
    speed: [6, 18],
    strength: [0.6, 1],
    count: [3, 11],
    spread: 1.3,
    rise: 0.6,
    fibre: { ...GRAIN, opacity: 0.75, life: 0.5, size: 0.018, gravity: 0.35, drag: 3, radius: 0.12, outward: 0.2, jitter: 0.5 },
  },
  dryPuff: {
    speed: [2.5, 22],
    count: [3, 7],
    weight: { arm: 1, fingers: 0.7, body: 1, net: 0.6, obstacle: 1 },
    dust: { ...FLOOR_DUST, opacity: 0.3, life: 0.4, size: 0.09, growth: 1.8, drag: 4, radius: 0.08, outward: 1, jitter: 0.3 },
  },
  block: {
    speed: [8, 27],
    scale: [0.8, 1.2],
    strength: [0.55, 1],
    ringIntensity: 0,
    count: [5, 11],
    flash: { ...CONTACT_FLASH, life: 0.1, size: [0.42, 0.74] },
    ring: { ...CONTACT_RING, color: PALETTE.defence, opacity: 0.7, size: [0.28, 0.85] },
    spread: 1.8,
    rise: 0.5,
    grain: { ...GRAIN, radius: 0.1, outward: 0.5, jitter: 0.9 },
  },
  floatAir: {
    speed: [6, 18],
    perSecond: 22,
    behind: 0.4,
    carry: 0.06,
    wisp: {
      colors: [PALETTE.motion], opacity: 0.18, life: 0.34, hold: 0, size: 0.09, growth: 1.2,
      gravity: 0, drag: 3, spin: 1, radius: 0.06, outward: 0.2, jitter: 0.15,
    },
  },

  // Chấn động mất 6,5 mỗi giây: cú đập mạnh nhất (0,8) rung 0,12 giây và lệch 0,8² × 25 = 16 mm, cú chắn nhẹ nhất 0,05 giây.
  shake: { maxOffset: 0.025, maxRoll: 0.004, frequency: 12, decay: 6.5, spike: [0.5, 0.8], block: [0.35, 0.6], landing: 0.4 },

  feedback: {
    scale: [0.7, 1],
    ring: { color: PALETTE.contact, opacity: 0.6, life: 0.6, size: [0.5, 2.4] },
    ringDelay: 0.14,
    sweep: { color: PALETTE.contact, opacity: 0.3, life: 1.1, size: [3, 4] },
    sweepLength: 9,
    paper: {
      colors: ["#f4f1ea", "#1746b8", "#ffc91f", "#e4e8ee"].map((color) => new Color(color)),
      opacity: 1,
      life: 6,
      hold: 0.8,
      size: 0.06,
      growth: 0,
      gravity: 0.35,
      drag: 3.2,
      spin: 1.5,
      tumble: 7,
      radius: 4.5,
      outward: 0.3,
      jitter: 0.5,
    },
    paperHeight: [3.4, 5.4],
    emphasis: {
      burst: { color: PALETTE.contact, opacity: 1, life: 0.2, size: [1, 1.9] },
      halo: { color: PALETTE.contact, opacity: 0.8, life: 0.3, size: [0.7, 1.5] },
      minHeight: 0.4,
    },
    tiers: {
      normal: { rings: 1, scale: 0.65, sweep: 0, paperPerSecond: 0, paperSeconds: 0, burst: 0, halo: 0 },
      strong: { rings: 1, scale: 0.9, sweep: 0, paperPerSecond: 0, paperSeconds: 0, burst: 0.7, halo: 0 },
      perfect: { rings: 2, scale: 1, sweep: 0, paperPerSecond: 0, paperSeconds: 0, burst: 1, halo: 1 },
    },
    // Điểm nào cũng có người ghi nên chỉ ở bậc thường; dải sáng và giấy dành cho lúc hiếm.
    moments: {
      pointScored: { tier: "normal", color: PALETTE.contact },
      powerfulSpike: { tier: "strong", color: PALETTE.power, floorColor: PALETTE.contact },
      successfulBlock: { tier: "strong", color: PALETTE.defence },
      divingSave: { tier: "strong", color: PALETTE.defence },
      matchPoint: { tier: "strong", color: PALETTE.power, floorColor: PALETTE.contact, sweep: 0.6 },
      perfectServe: { tier: "perfect", color: PALETTE.perfect, floorColor: PALETTE.contact },
      perfectReceive: { tier: "perfect", color: PALETTE.perfect, floorColor: PALETTE.contact },
      ace: { tier: "perfect", color: PALETTE.perfect, floorColor: PALETTE.contact, sweep: 0.6, paperPerSecond: 15, paperSeconds: 0.8 },
      matchVictory: {
        tier: "perfect", color: PALETTE.perfect, floorColor: PALETTE.contact,
        rings: 3, scale: 1.6, sweep: 1, paperPerSecond: 80, paperSeconds: 4.5,
      },
    },
  },
};

export type VfxQuality = "off" | "low" | "medium" | "high" | "ultra";

export type QualityPreset = {
  /** Nhân với số hạt phát ra. Các khoảng trong cấu hình tính cho 1, và nhân 1,3 vẫn nằm trong trần của đề bài. */
  particleScale: number;
  /** Số đốt của mỗi dải vệt; 0 là không tạo dải. */
  trailSegments: number;
  /** Nhân với chiều dài vệt, 0–1. */
  trailScale: number;
  /** Số sợi tối đa của một dải, lấy từ đầu danh sách `strands`. */
  trailStrands: number;
  /** Vạch xoáy, luồng khí bóng float và vệt trượt trên sàn. */
  hasSecondary: boolean;
  hasLimbSmear: boolean;
  /** Lớp bụi mỏng lơ lửng sau cú va chạm mạnh. */
  hasExtras: boolean;
  /** Nhân với biên độ rung camera, 0–1; 0 là không rung. */
  shakeScale: number;
};

export const QUALITY_PRESETS: Record<VfxQuality, QualityPreset> = {
  off: {
    particleScale: 0, trailSegments: 0, trailScale: 0, trailStrands: 0,
    hasSecondary: false, hasLimbSmear: false, hasExtras: false, shakeScale: 0,
  },
  low: {
    particleScale: 0.35, trailSegments: 8, trailScale: 0.6, trailStrands: 1,
    hasSecondary: false, hasLimbSmear: false, hasExtras: false, shakeScale: 0.35,
  },
  medium: {
    particleScale: 0.7, trailSegments: 14, trailScale: 1, trailStrands: 1,
    hasSecondary: true, hasLimbSmear: false, hasExtras: false, shakeScale: 0.8,
  },
  high: {
    particleScale: 1, trailSegments: 24, trailScale: 1, trailStrands: 3,
    hasSecondary: true, hasLimbSmear: true, hasExtras: false, shakeScale: 1,
  },
  ultra: {
    particleScale: 1.3, trailSegments: 40, trailScale: 1, trailStrands: 5,
    hasSecondary: true, hasLimbSmear: true, hasExtras: true, shakeScale: 1,
  },
};

/** Các mức từ nhẹ tới nặng. */
export const QUALITIES = Object.keys(QUALITY_PRESETS) as VfxQuality[];

/** Mức nhẹ hơn trong hai mức: lựa chọn của người chơi không vượt được trần mà cài đặt đồ hoạ cho phép. */
export const limitQuality = (quality: VfxQuality, limit: VfxQuality) => QUALITIES[Math.min(QUALITIES.indexOf(quality), QUALITIES.indexOf(limit))];

type DeepPartial<T> = T extends Color | readonly unknown[] ? T : T extends object ? { [K in keyof T]?: DeepPartial<T[K]> } : T;
export type VfxConfigPatch = DeepPartial<VfxConfig>;

const isGroup = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Color);

/** Bản cấu hình mới đã thay các giá trị trong `patch`; bản gốc và những nhóm không đổi được giữ nguyên. */
export function patchConfig<T>(base: T, patch: DeepPartial<T> | undefined): T {
  if (patch === undefined) return base;
  if (!isGroup(base) || !isGroup(patch)) return patch as T;
  const changes = Object.entries(patch).map(([key, change]) => [key, patchConfig<unknown>(base[key], change as DeepPartial<unknown>)]);
  return { ...base, ...Object.fromEntries(changes) } as T;
}
