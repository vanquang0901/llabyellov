import { useSyncExternalStore } from "react";
import type { VfxQuality } from "@/features/vfx/vfx-config";

const STORAGE_KEY = "llabyellov:graphics:v1";

export const GRAPHICS_QUALITIES = ["auto", "low", "medium", "high"] as const;
export type GraphicsQuality = (typeof GRAPHICS_QUALITIES)[number];

/** Số khung hình vẽ nhiều nhất mỗi giây; `display` là theo tần số quét của màn hình. */
export const FRAME_RATES = [30, 60, "display"] as const;
export type FrameRate = (typeof FRAME_RATES)[number];

/** Những gì người chơi chọn, được nhớ lại ở lần chơi sau. */
export type GraphicsChoice = {
  quality: GraphicsQuality;
  /** Càng ít khung hình thì máy càng mát và đỡ tốn pin. Mặc định là 60: màn hình 120 Hz chỉ phải vẽ một nửa. */
  frameRate: FrameRate;
};
export const DEFAULT_GRAPHICS: GraphicsChoice = { quality: "auto", frameRate: 60 };
/** Trần khung hình mỗi giây ứng với lựa chọn, null là không giới hạn. */
export const getFrameCap = (frameRate: FrameRate) => (frameRate === "display" ? null : frameRate);
/** Cảnh chỉ làm nền sau một bảng chọn (trận máy đấu ở màn hình xếp đội) vẽ nhiều nhất từng này khung hình mỗi giây. */
export const BACKDROP_FPS = 30;

export type AthleteDetail = "near" | "far";

/** Bộ thông số cảnh 3D đang phải theo. */
export type GraphicsProfile = {
  /** Trần của `devicePixelRatio`. */
  pixelRatio: number;
  /** Nhân thêm vào độ phân giải, 0–1. Chỉ chế độ tự động hạ xuống dưới 1. */
  resolutionScale: number;
  /**
   * Khung vẽ không quá từng này điểm ảnh: cửa sổ to hơn thì hạ độ phân giải cho vừa, nhưng không xuống
   * dưới một điểm ảnh cho mỗi điểm CSS. `Infinity` là không giới hạn.
   */
  maxPixels: number;
  /** Cạnh dài của shadow map, điểm ảnh. 0 là tắt bóng đổ, dưới chân người và bóng có bóng tròn thay thế. */
  shadowMapSize: number;
  /** Mức lọc bất đẳng hướng của bề mặt sân và khán đài. */
  anisotropy: number;
  /** Mức hiệu ứng cao nhất được dùng, kể cả khi người chơi chọn mức cao hơn. */
  effects: VfxQuality;
  /** Khử răng cưa. Chỉ đọc lúc dựng cảnh, nên đổi qua lại mức thấp thì có tác dụng từ lần tải trang sau. */
  antialias: boolean;
  /** Vận động viên có đổ bóng thật không. */
  athleteShadows: boolean;
  /** `byDistance`: ở gần thì đủ chi tiết, ở xa thì dùng lưới ít tam giác, xem `getAthleteDetail`. */
  athleteDetail: AthleteDetail | "byDistance";
};

const HIGH: GraphicsProfile = {
  pixelRatio: 2, resolutionScale: 1, maxPixels: Infinity, shadowMapSize: 2048, anisotropy: 8, effects: "ultra", antialias: true,
  athleteShadows: true, athleteDetail: "near",
};

export const GRAPHICS_LEVELS: Record<Exclude<GraphicsQuality, "auto">, GraphicsProfile> = {
  high: HIGH,
  medium: { ...HIGH, pixelRatio: 1.5, shadowMapSize: 1024, anisotropy: 4, effects: "medium", athleteDetail: "byDistance" },
  low: {
    pixelRatio: 1, resolutionScale: 1, maxPixels: Infinity, shadowMapSize: 0, anisotropy: 1, effects: "low", antialias: false,
    athleteShadows: false, athleteDetail: "far",
  },
};

/**
 * Trần điểm ảnh của chế độ tự động, bằng một cửa sổ kín màn hình laptop 14 inch vẽ ở mật độ 1,5. Thời gian
 * GPU gần như tỉ lệ với số điểm ảnh: cửa sổ kín màn hình Retina vẽ đủ mật độ 2 là gần 6 triệu điểm ảnh,
 * GPU chạy hết công suất và máy nóng, trong khi mắt gần như không phân biệt được với mật độ 1,5.
 */
export const AUTO_MAX_PIXELS = 3_400_000;
const AUTO_TOP: GraphicsProfile = { ...HIGH, maxPixels: AUTO_MAX_PIXELS };
const SOFT: GraphicsProfile = { ...AUTO_TOP, resolutionScale: 0.7 };
/**
 * Các bậc của chế độ tự động, từ đẹp nhất tới nhẹ nhất. Hạ độ phân giải trước vì ít thấy nhất và đỡ
 * tải cho GPU nhiều nhất, rồi tới bóng đổ, cuối cùng mới tới hiệu ứng.
 */
export const AUTO_STEPS: readonly GraphicsProfile[] = [
  AUTO_TOP,
  { ...AUTO_TOP, resolutionScale: 0.85 },
  SOFT,
  { ...SOFT, shadowMapSize: 1024, athleteDetail: "byDistance" },
  { ...SOFT, shadowMapSize: 0, athleteShadows: false, athleteDetail: "byDistance" },
  { ...SOFT, shadowMapSize: 0, athleteShadows: false, athleteDetail: "far", anisotropy: 2, effects: "low" },
];

/** Lựa chọn của người chơi kèm những gì suy ra từ nó. */
export type GraphicsState = GraphicsChoice & {
  /** Bậc của chế độ tự động đang dùng, chỉ số trong `AUTO_STEPS`. Luôn là 0 ở các mức cố định. */
  autoStep: number;
  profile: GraphicsProfile;
};

/**
 * Pixel ratio để vẽ khung rộng `width`, cao `height` điểm CSS trên màn hình có `devicePixelRatio` cho trước.
 * Không truyền kích thước thì không xét trần điểm ảnh.
 */
export function getPixelRatio({ pixelRatio, resolutionScale, maxPixels }: GraphicsProfile, devicePixelRatio: number, width = 0, height = 0) {
  const ratio = Math.min(devicePixelRatio, pixelRatio);
  const fitted = ratio * Math.sqrt(maxPixels / (width * height * ratio * ratio));
  // Trần điểm ảnh tính trước rồi mới nhân phần hạ của chế độ tự động, để bậc nào cũng nhẹ hơn bậc trước nó.
  return (fitted < ratio ? Math.max(Math.min(ratio, 1), fitted) : ratio) * resolutionScale;
}

/** Khoảng cách tới camera để đổi mức chi tiết, mét. Hai ngưỡng cách nhau để người đứng ở ranh giới không nhấp nháy. */
const DETAIL_DISTANCE = { far: 15, near: 13 };

/** Mức chi tiết của một vận động viên cách camera `distance` mét; `previous` là mức đang dùng. */
export function getAthleteDetail(mode: GraphicsProfile["athleteDetail"], distance: number, previous: AthleteDetail = "near"): AthleteDetail {
  if (mode !== "byDistance") return mode;
  return distance > (previous === "far" ? DETAIL_DISTANCE.near : DETAIL_DISTANCE.far) ? "far" : "near";
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** Dữ liệu cũ, hỏng hoặc bị sửa tay thì phần sai quay về mặc định. */
export function parseGraphics(raw: unknown): GraphicsChoice {
  if (!isRecord(raw)) return DEFAULT_GRAPHICS;
  const quality = GRAPHICS_QUALITIES.find((id) => id === raw.quality) ?? DEFAULT_GRAPHICS.quality;
  // Bản cũ lưu `isFrameCapped`, mặc định là không giới hạn; nay ai chưa chọn lại thì theo mặc định mới.
  const frameRate = FRAME_RATES.find((id) => id === raw.frameRate) ?? DEFAULT_GRAPHICS.frameRate;
  return { quality, frameRate };
}

const toState = ({ quality, frameRate }: GraphicsChoice, step: number): GraphicsState => {
  const autoStep = quality === "auto" ? step : 0;
  return { quality, frameRate, autoStep, profile: quality === "auto" ? AUTO_STEPS[autoStep] : GRAPHICS_LEVELS[quality] };
};

function load(): GraphicsChoice {
  // Trình duyệt có thể chặn hẳn bộ nhớ này, ví dụ khi tắt cookie.
  try {
    return parseGraphics(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"));
  } catch {
    return DEFAULT_GRAPHICS;
  }
}

const SERVER_STATE = toState(DEFAULT_GRAPHICS, 0);
let current: GraphicsState | null = null;
let autoBudgetMs: number | undefined;
const listeners = new Set<() => void>();
const publish = (next: GraphicsState) => {
  current = next;
  listeners.forEach((listener) => listener());
};

/**
 * Cài đặt đồ hoạ dùng chung cho cảnh 3D, hiệu ứng và giao diện. `getSnapshot().profile` là bộ thông số
 * đang có hiệu lực; nó đổi khi người chơi chọn mức khác hoặc khi chế độ tự động chuyển bậc, và mỗi lần
 * đổi thì `subscribe` báo.
 */
export const graphicsSettings = {
  getSnapshot: () => (current ??= toState(load(), 0)),
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  /**
   * Người chơi đổi lựa chọn. Chọn mức khác thì chế độ tự động bắt đầu lại từ bậc cao nhất và quên mức đã học;
   * đổi trần khung hình thì chỉ quên mức đã học, vì nhịp khung hình đo được từ nay sẽ khác.
   */
  update(change: Partial<GraphicsChoice>) {
    const previous = graphicsSettings.getSnapshot();
    const choice = parseGraphics({ ...previous, ...change });
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(choice));
    } catch {
      // Không ghi được thì cài đặt vẫn dùng được tới khi đóng trang.
    }
    if (choice.quality !== previous.quality || choice.frameRate !== previous.frameRate) autoBudgetMs = undefined;
    publish(toState(choice, choice.quality === previous.quality ? previous.autoStep : 0));
  },
  /** Cảnh 3D báo bậc mà chế độ tự động vừa chuyển tới. Không có tác dụng ở các mức cố định. */
  setAutoStep(step: number) {
    const previous = graphicsSettings.getSnapshot();
    const next = Math.min(AUTO_STEPS.length - 1, Math.max(0, Math.round(step)));
    if (previous.quality === "auto" && next !== previous.autoStep) publish(toState(previous, next));
  },
  /**
   * Nhịp khung hình (ms) mà chế độ tự động đã học được là mức của máy này, xem `createAutoQuality`;
   * undefined là chưa học được gì. Giữ cùng với bậc tới khi đóng trang, để cảnh sau không phải dò lại từ
   * đầu; người chơi chọn mức khác thì bỏ. Không báo qua `subscribe` vì không làm đổi hình ảnh.
   */
  getAutoBudget: () => autoBudgetMs,
  setAutoBudget(budgetMs: number | undefined) {
    autoBudgetMs = budgetMs;
  },
};

export const useGraphicsSettings = () => useSyncExternalStore(graphicsSettings.subscribe, graphicsSettings.getSnapshot, () => SERVER_STATE);
