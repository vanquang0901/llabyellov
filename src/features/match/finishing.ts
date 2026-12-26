import { MathUtils, type Vector3 } from "three";
import { FIXED_STEP } from "@/features/ball/ball-simulation";
import type { Spot } from "./formation";

const { clamp } = MathUtils;

/**
 * Chọn hướng đập như một tay đập chuyên nghiệp: không tìm chỗ sân đang trống, mà xem ở hướng nào bóng xuống tới tầm
 * đỡ trước khi có người kịp vung tay, và không đi qua tay chắn. Mọi toạ độ theo hệ trục của đội đập: sân đối phương
 * là x âm.
 */

/** Một hướng đập đã chạy thử, đúng như đường ngắm người chơi nhìn thấy khi giữ chuột. */
export type Lane = {
  aim: Spot;
  /** Đường bóng tới lúc chạm sàn, mỗi phần tử cách nhau một bước vật lý. */
  path: readonly Vector3[];
  /** Phần vòng sai số còn rơi trong sân đối phương, 0–1. */
  chance: number;
};

/**
 * Hai hàng chỗ ngắm phủ mọi hướng đập: giữa sân cho đường bóng cắm, cuối sân cho đường bóng dài vòng qua tay chắn.
 * Không có cú bỏ nhỏ nào: bóng bỏ nhỏ bay lâu gấp mấy lần cú đập, nên gặp hàng thủ biết lao người thì không bao giờ rơi.
 */
export const FINISH_AIMS: readonly Spot[] = [-5, -8].flatMap((x) => [-4.2, -3.15, -2.1, -1.05, 0, 1.05, 2.1, 3.15, 4.2].map((z) => ({ x, z })));

/** Người đỡ chỉ chạm được bóng khi nó đã rơi xuống khoảng này: cao hơn thì tay đỡ không với tới, thấp hơn là sát sàn. */
const DIG_BAND = { top: 1.4, bottom: 0.8 };
/**
 * Đo trên vài nghìn cú đập giữa hai đội Hell: kể từ lúc tay đập chạm bóng, người đỡ mất chừng `READ_SECONDS` để nhận
 * ra hướng bóng rồi vung tay. Trong quãng đó cú lao người với được bóng trong vòng `DIVE_RANGE` mét; xa hơn thì phải
 * chạy thêm, với tốc độ chạy nước rút.
 */
const READ_SECONDS = 0.3;
const DIVE_RANGE = 2.5;
const CHASE_SPEED = 6;
/**
 * Người đứng đúng đường bóng thì khỏi cần đọc hướng: bóng đi ngang họ trong vòng `reach` mét, từ sát sàn tới ngang đầu,
 * là họ đưa tay ra đỡ bằng phản xạ, miễn bóng tới sau `seconds` giây kể từ lúc đập.
 */
const REFLEX = { top: 2, bottom: 0.25, reach: 0.8, seconds: 0.18 };
/** Người đỡ dư `at` giây thì năm ăn năm thua; cứ lệch thêm `width` giây là cán cân nghiêng hẳn về một bên. */
const EDGE = { at: -0.004, width: 0.02 };
/** Bóng qua lưới cách tay chắn dưới `sure` mét thì chắc chắn chạm tay, xa hơn `clear` mét thì lọt hẳn. */
const BLOCK_REACH = { sure: 0.55, clear: 0.8 };
/** Xét đường bóng cách nhau chừng này bước vật lý là đủ mịn. */
const STRIDE = 2;

/**
 * Người đỡ kịp nhất còn dư bao nhiêu giây khi bóng xuống tới tầm đỡ; âm là không ai kịp. Bóng không sang được sân
 * đối phương thì coi như ai cũng kịp.
 */
export function getDigMargin(path: readonly Vector3[], defenders: readonly Spot[]): number {
  let [margin, hasCrossed] = [-Infinity, false];
  for (let i = 0; i < path.length; i += STRIDE) {
    const { x, y, z } = path[i];
    if (x >= 0 || y > REFLEX.top) continue;
    if (y < REFLEX.bottom) break;
    const seconds = (i + 1) * FIXED_STEP;
    const isInBand = y <= DIG_BAND.top && y >= DIG_BAND.bottom;
    if (isInBand) hasCrossed = true;
    for (const defender of defenders) {
      const gap = Math.hypot(defender.x - x, defender.z - z);
      if (gap <= REFLEX.reach) margin = Math.max(margin, seconds - REFLEX.seconds);
      if (isInBand) margin = Math.max(margin, seconds - READ_SECONDS - Math.max(0, gap - DIVE_RANGE) / CHASE_SPEED);
    }
  }
  return hasCrossed ? margin : Infinity;
}

/** Xác suất không người đỡ nào chạm được bóng, 0–1. */
export function getOpenChance(path: readonly Vector3[], defenders: readonly Spot[]) {
  return 1 / (1 + Math.exp((getDigMargin(path, defenders) - EDGE.at) / EDGE.width));
}

/** Xác suất bóng lọt qua hàng chắn, 0–1. `hands` là chỗ những người đang nhảy chắn đứng dọc theo lưới. */
export function getPassChance(path: readonly Vector3[], hands: readonly number[]) {
  const crossing = path.find(({ x }) => x <= 0);
  if (!crossing || hands.length === 0) return 1;
  const gap = Math.min(...hands.map((z) => Math.abs(z - crossing.z)));
  const { sure, clear } = BLOCK_REACH;
  return clamp((gap - sure) / (clear - sure), 0, 1);
}

/** Cơ hội ăn điểm của một hướng đập: bóng phải rơi trong sân, lọt qua tay chắn và tới đích trước người đỡ. */
export function rateLane({ path, chance }: Lane, defenders: readonly Spot[], hands: readonly number[]) {
  return chance * getPassChance(path, hands) * getOpenChance(path, defenders);
}

/**
 * Hướng đập có cơ hội ăn điểm cao nhất; null khi chưa chạy thử hướng nào. Tay chắn che kín mọi hướng thì đành chọn
 * hướng bóng nhanh nhất mà vẫn trong sân: bóng bật tay chắn thì đồng đội đứng bọc còn cứu được.
 */
export function pickLane(lanes: readonly Lane[], defenders: readonly Spot[], hands: readonly number[]): Lane | null {
  const pick = (rate: (lane: Lane) => number) => lanes.reduce<[Lane | null, number]>((best, lane) => (rate(lane) > best[1] ? [lane, rate(lane)] : best), [null, -Infinity]);
  const [best, rate] = pick((lane) => rateLane(lane, defenders, hands));
  return rate > 0 ? best : pick(({ path, chance }) => chance * getOpenChance(path, defenders))[0];
}
