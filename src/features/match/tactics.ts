import { MathUtils } from "three";
import type { Spot } from "./formation";

const { clamp, lerp } = MathUtils;

/** Đội hình không đẩy ai ra sát vạch hay dính vào lưới: còn phải có chỗ lùi và chỗ vung tay. */
const LIMITS = { minX: 0.9, maxX: 8.3, maxZ: 4 };
const fit = ({ x, z }: Spot): Spot => ({ x: clamp(x, LIMITS.minX, LIMITS.maxX), z: clamp(z, -LIMITS.maxZ, LIMITS.maxZ) });

export const blend = (from: Spot, to: Spot, share: number): Spot => ({ x: lerp(from.x, to.x, share), z: lerp(from.z, to.z, share) });

/**
 * Chỗ đứng phòng thủ khi đã biết đối phương đập ở đâu, xếp theo thứ tự ưu tiên: ít người thì chỉ lấy những chỗ đầu.
 * `attackZ` là chỗ đập dọc theo lưới (hệ trục của đội mình), `blockers` là số người đang lên chắn.
 *
 * Hàng chắn che đường thẳng trước mặt người đập, nên người đỡ dàn ra hai bên bóng của hàng chắn: một người giữ
 * đường chéo, một người giữ đường dọc biên, một người lùi sâu ở giữa, rồi mới tới người bọc bóng bỏ nhỏ sau tay chắn
 * và người rời lưới đón bóng chéo gắt.
 */
export function getDefenceSpots(attackZ: number, blockers: number, defenders: number): Spot[] {
  const side = attackZ >= 0 ? 1 : -1;
  /** 0 là đập giữa lưới, 1 là đập sát biên. */
  const wide = clamp(Math.abs(attackZ) / 3.3, 0, 1);
  const cross = { x: lerp(5.8, 4.9, wide), z: -side * lerp(2.5, 3.3, wide) };
  const line = { x: lerp(5.8, 5.5, wide), z: side * lerp(2.5, 3.5, wide) };
  const deep = { x: blockers > 0 ? 7.5 : 6.8, z: -side * lerp(0, 0.9, wide) };
  const tip = { x: 2.7, z: attackZ * 0.6 };
  const sharp = { x: 3.1, z: -side * lerp(2.3, 3.1, wide) };
  const near = { x: 3.3, z: side * lerp(2.3, 3.4, wide) };
  if (defenders <= 1) return [fit({ x: 5.7, z: blockers > 0 ? -side * lerp(0, 1.3, wide) : attackZ * 0.2 })];
  // Hai người đỡ sau hàng chắn kín: người giữ dọc biên dâng lên một chút để với được cả bóng bỏ nhỏ.
  if (defenders === 2) return [cross, { ...line, x: blockers >= 2 ? 4.9 : line.x }].map(fit);
  // Chắn ba thì bóng mạnh khó lọt, bóng bỏ nhỏ mới là mối lo.
  const order = blockers >= 3 ? [cross, line, tip, deep, sharp, near] : [cross, line, deep, tip, sharp, near];
  return order.slice(0, defenders).map(fit);
}

/**
 * Chỗ bọc lót quanh người đập của đội mình, phòng khi bóng bị chắn bật lại: một vòng sát sau lưng người đập và một
 * lớp sâu hơn cho bóng bật xa. Xếp theo thứ tự ưu tiên như `getDefenceSpots`.
 */
export function getCoverSpots(hit: Spot, helpers: number): Spot[] {
  const inner = hit.z >= 0 ? -1 : 1;
  const behind = { x: hit.x + 2, z: hit.z + inner * 1.2 };
  const deep = { x: 5.8, z: hit.z * 0.35 + inner * 0.9 };
  const outside = { x: hit.x + 2.4, z: hit.z - inner * 1 };
  const inside = { x: hit.x + 1, z: hit.z + inner * 2.4 };
  const far = { x: 6.6, z: inner * 2.7 };
  if (helpers <= 1) return [fit({ x: hit.x + 2.6, z: hit.z * 0.6 })];
  return [behind, deep, outside, inside, far].slice(0, helpers).map(fit);
}

/** Giữa nửa sau sân: bóng bật khỏi tay người đỡ thường văng về phía này. */
const HOME: Spot = { x: 5.2, z: 0 };
/** Người bọc lót đứng cách người đỡ chừng này: đủ gần để cứu, đủ xa để không vướng tay họ. */
const BACKUP_GAP = 2.2;

/** Chỗ đứng sau lưng người đang đỡ bóng, phía giữa sân, để cứu khi bóng bật ra khỏi tay họ. */
export function getBackupSpot(contact: Spot): Spot {
  const [dx, dz] = [HOME.x - contact.x, HOME.z - contact.z];
  const distance = Math.hypot(dx, dz);
  // Người đỡ đang đứng ngay giữa sân thì lùi thẳng về phía cuối sân.
  const [ux, uz] = distance < 0.5 ? [1, 0] : [dx / distance, dz / distance];
  return fit({ x: contact.x + ux * BACKUP_GAP, z: contact.z + uz * BACKUP_GAP });
}

/**
 * Ghép người vào chỗ đứng sao cho tổng bình phương quãng chạy nhỏ nhất: không ai phải chạy chéo qua mặt người khác,
 * và lần nghĩ sau vẫn ra đúng cách ghép cũ vì ai cũng đã tới gần chỗ của mình hơn. Trả về chỉ số chỗ đứng của từng
 * người; nhiều người hơn chỗ thì người thừa nhận -1.
 */
export function assignSpots(people: readonly Spot[], spots: readonly Spot[]): number[] {
  const picks = new Array<number>(people.length).fill(-1);
  let [best, bestCost]: [number[], number] = [picks, Infinity];
  const taken = new Array<boolean>(spots.length).fill(false);
  const wanted = Math.min(people.length, spots.length);
  const search = (person: number, placed: number, cost: number) => {
    if (cost >= bestCost) return;
    if (person === people.length) {
      if (placed === wanted) [best, bestCost] = [[...picks], cost];
      return;
    }
    for (let i = 0; i < spots.length; i++) {
      if (taken[i]) continue;
      taken[i] = true;
      picks[person] = i;
      search(person + 1, placed + 1, cost + (people[person].x - spots[i].x) ** 2 + (people[person].z - spots[i].z) ** 2);
      taken[i] = false;
    }
    picks[person] = -1;
    // Còn đủ người phía sau để lấp hết chỗ thì người này mới được đứng ngoài.
    if (people.length - person - 1 >= wanted - placed) search(person + 1, placed, cost);
  };
  search(0, 0, 0);
  return best;
}
