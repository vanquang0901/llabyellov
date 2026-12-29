/** Khung hình tới sớm hơn hạn trong khoảng này vẫn được vẽ, để màn hình 60 Hz không mất khung hình vì đồng hồ lệch, ms. */
const CAP_SLACK_MS = 2;

/**
 * Trần số khung hình mỗi giây. Màn hình nhanh hơn trần thì bỏ bớt khung hình sao cho nhịp trung bình
 * đúng bằng trần; màn hình bằng hoặc chậm hơn trần thì không bỏ khung hình nào.
 */
export function createFrameCap(fps: number) {
  const interval = 1000 / fps;
  let due = -Infinity;
  return {
    /** `now` tính bằng ms. Trả về false nếu khung hình này tới quá sớm và nên bỏ qua. */
    shouldRun(now: number) {
      if (now < due - CAP_SLACK_MS) return false;
      // Giữ nhịp đều; đã trễ hơn một nhịp (đổi tab, máy khựng) thì bắt nhịp lại từ bây giờ chứ không vẽ bù.
      due = now - due > interval ? now + interval : due + interval;
      return true;
    },
  };
}

/** Chế độ tự động không đòi hơn từng này khung hình mỗi giây. */
export const TARGET_FPS = 60;
/** Nhịp một đợt đo vượt mức cho phép từng này lần thì coi là chậm. */
const SLOW_RATIO = 1.15;
/** Nhịp không quá mức cho phép từng này lần thì coi là êm. Giữa hai ngưỡng thì giữ nguyên, không đếm cho bên nào. */
const CALM_RATIO = 1.05;
const WINDOW_MS = 1000;
/** Chậm liền từng này đợt đo mới hạ bậc: một giây chậm lẻ loi, dù rơi vào giữa hai đợt đo, cũng không đủ. */
const SLOW_WINDOWS = 3;
/**
 * Khung hình dài hơn trung vị của đợt đo từng này lần là một lần khựng (tải dữ liệu, biên dịch shader, dọn bộ nhớ)
 * chứ không phải tốc độ vẽ: nó không được tính vào nhịp. Màn hình 60 Hz lỡ một nhịp quét (gấp đôi) thì vẫn tính.
 */
const HITCH_RATIO = 2.5;
/** Cảnh vừa dựng phải vẽ đều, không khựng, liền từng này lâu rồi mới bắt đầu xét nhịp. */
const STEADY_MS = 3000;
/** Khựng mãi không dứt thì sau từng này lâu cũng bắt đầu xét, để máy yếu thật không bị bỏ mặc. */
const MAX_WARMUP_MS = 15_000;
/** Sau khi đổi bậc (và lúc mới vào), bỏ qua khoảng này vì shader, bộ đệm còn đang dựng lại. */
const SETTLE_MS = 1500;
/**
 * Phải êm từng này lâu mới thử lên một bậc. Lên xong phải êm tiếp đúng bằng quãng đã chờ mới coi là lên được:
 * tải nặng cứ cách quãng mới tới thì lần thử vẫn bị tính là hỏng. Lại chậm trong lúc đó là một lần thử hỏng,
 * và mỗi lần thử hỏng thì thời gian chờ gấp đôi, tới `MAX_UPGRADE_MS`.
 */
const UPGRADE_MS = 30_000;
const MAX_UPGRADE_MS = 600_000;
/** Một khoảng dài hơn mức này đứng lẻ loi là do đổi tab hay máy khựng, không phải tốc độ vẽ. */
const PAUSE_MS = 250;
/** Hạ hết bậc mà nhịp vẫn còn từng này phần so với lúc đầu thì chỗ nghẽn không nằm ở đồ hoạ. */
const NO_GAIN_RATIO = 0.9;

const byLength = (a: number, b: number) => a - b;

type AutoQualityOptions = {
  /** Số bậc; bậc 0 đẹp nhất, bậc cuối nhẹ nhất. */
  stepCount: number;
  /** Bậc bắt đầu, mặc định là 0. */
  step?: number;
  /** Nhịp cần giữ, khung hình mỗi giây. Mặc định là 60; người chơi đặt trần thấp hơn thì truyền trần đó. */
  targetFps?: number;
  /** Mức cho phép đã học được ở cảnh trước, ms mỗi khung hình. Mặc định là đúng nhịp cần giữ. */
  budgetMs?: number;
};

/**
 * Chọn bậc đồ hoạ theo nhịp khung hình đo được. Chậm kéo dài thì hạ từng bậc; êm đủ lâu thì thử lên
 * một bậc, hỏng thì lần thử sau phải chờ lâu gấp đôi, nên không bao giờ nhấp nhô qua lại. Không đọc
 * đồng hồ: thời gian chỉ là tổng các khoảng được đưa vào `sample`, nên cùng dãy số thì luôn cho cùng kết quả.
 *
 * Nhịp của một đợt đo là trung bình các khung hình không khựng (xem `HITCH_RATIO`), nên chỉ tốc độ vẽ
 * kéo dài mới làm đổi bậc, còn vài khung hình dài lẻ loi thì không. Cảnh vừa dựng còn tải dữ liệu và
 * biên dịch shader: chỉ bắt đầu xét khi đã vẽ đều được `STEADY_MS`.
 *
 * Mức cho phép ban đầu là nhịp cần giữ (`targetFps`). Nếu hạ tới bậc cuối mà vẫn chậm thì nhịp đo được ở đó trở
 * thành mức cho phép mới: máy yếu dừng ở bậc giữ được nhịp tốt nhất của nó, còn màn hình hay trình duyệt
 * tự giới hạn dưới 60 (hạ bậc không nhanh hơn chút nào) thì được trả lại bậc ban đầu.
 */
export function createAutoQuality({ stepCount, step: initialStep = 0, targetFps = TARGET_FPS, budgetMs = 0 }: AutoQualityOptions) {
  const targetMs = 1000 / targetFps;
  const last = stepCount - 1;
  let step = Math.min(last, Math.max(0, initialStep));
  let budget = Math.max(targetMs, budgetMs);
  /** Các khung hình của đợt đo đang mở, ms. */
  const frames: number[] = [];
  let elapsed = 0;
  let settle = SETTLE_MS;
  /** Còn phải vẽ đều bao lâu nữa mới bắt đầu xét, và đã chờ bao lâu rồi. */
  let [unsteady, warmup] = [STEADY_MS, 0];
  let [slowWindows, slowTotal] = [0, 0];
  let calm = 0;
  let upgradeAfter = UPGRADE_MS;
  let probation = 0;
  /** Bậc và nhịp lúc bắt đầu chuỗi hạ bậc hiện tại. */
  let descent: { step: number; mean: number } | null = null;
  let wasPaused = false;

  const moveTo = (next: number) => {
    step = next;
    settle = SETTLE_MS;
    frames.length = 0;
    elapsed = 0;
    [slowWindows, slowTotal, calm] = [0, 0, 0];
  };

  const closeWindow = () => {
    frames.sort(byLength);
    const hitch = frames[(frames.length - 1) >> 1] * HITCH_RATIO;
    let [kept, total] = [0, 0];
    while (kept < frames.length && frames[kept] <= hitch) total += frames[kept++];
    const mean = total / kept;
    const isSteady = kept === frames.length;
    const duration = elapsed;
    frames.length = 0;
    elapsed = 0;

    if (unsteady > 0) {
      warmup += duration;
      // Một lần khựng thì đếm lại từ đầu.
      if (warmup >= MAX_WARMUP_MS) unsteady = 0;
      else unsteady = isSteady ? unsteady - duration : STEADY_MS;
      return;
    }

    if (mean > budget * SLOW_RATIO) {
      calm = 0;
      slowWindows++;
      slowTotal += mean;
      if (slowWindows < SLOW_WINDOWS) return;
      const slowMean = slowTotal / slowWindows;
      if (step < last) {
        descent ??= { step, mean: slowMean };
        if (probation > 0) upgradeAfter = Math.min(upgradeAfter * 2, MAX_UPGRADE_MS);
        probation = 0;
        moveTo(step + 1);
        return;
      }
      // Không còn gì để cắt: nhịp này là mức của máy.
      budget = slowMean;
      const from = descent;
      descent = null;
      [slowWindows, slowTotal] = [0, 0];
      if (from && slowMean >= from.mean * NO_GAIN_RATIO) moveTo(from.step);
      return;
    }

    [slowWindows, slowTotal] = [0, 0];
    if (mean > budget * CALM_RATIO) return;
    // Máy đang chạy nhanh hơn mức đã nới thì siết mức cho phép lại, nhưng không đòi hơn nhịp cần giữ.
    budget = Math.max(targetMs, Math.min(budget, mean));
    descent = null;
    calm += duration;
    if (probation > 0) {
      probation -= duration;
      if (probation <= 0) [probation, upgradeAfter] = [0, UPGRADE_MS];
    }
    if (step > 0 && calm >= upgradeAfter) {
      moveTo(step - 1);
      probation = upgradeAfter;
    }
  };

  return {
    get step() {
      return step;
    },
    /** Mức cho phép hiện tại, ms mỗi khung hình. */
    get budgetMs() {
      return budget;
    },
    /** Khoảng cách giữa hai khung hình vẽ liền nhau, ms. Trả về bậc nên dùng từ bây giờ. */
    sample(intervalMs: number) {
      const isPause = intervalMs > PAUSE_MS;
      // Nhiều khoảng dài liền nhau thì đúng là máy vẽ chậm tới mức đó, phải tính.
      if (isPause && !wasPaused) {
        wasPaused = true;
        return step;
      }
      wasPaused = isPause;
      if (settle > 0) {
        settle -= intervalMs;
        return step;
      }
      elapsed += intervalMs;
      frames.push(intervalMs);
      if (elapsed >= WINDOW_MS) closeWindow();
      return step;
    },
  };
}

export type AutoQuality = ReturnType<typeof createAutoQuality>;
