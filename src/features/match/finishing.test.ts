import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { FIXED_STEP } from "@/features/ball/ball-simulation";
import { FINISH_AIMS, getDigMargin, getOpenChance, getPassChance, pickLane, rateLane, type Lane } from "./finishing";
import type { Spot } from "./formation";

/** Chỗ tay đập chạm bóng: cách lưới hơn một mét, cao gần ba mét, lệch về cánh. */
const CONTACT = new Vector3(1.2, 2.9, 3);

/** Đường bóng thẳng từ tay đập tới chỗ rơi `to` trên sàn sân đối phương, bay hết `seconds` giây. */
function fly(to: Spot, seconds: number, from = CONTACT) {
  const steps = Math.round(seconds / FIXED_STEP);
  return Array.from({ length: steps }, (_, i) => from.clone().lerp(new Vector3(to.x, 0, to.z), (i + 1) / steps));
}

const lane = (to: Spot, seconds: number, chance = 1): Lane => ({ aim: to, path: fly(to, seconds), chance });

const DEEP: Spot = { x: -7, z: 3 };

describe("người đỡ có kịp chạm bóng không", () => {
  it("bóng cắm xuống trong 0,25 giây thì người đứng cách đường bóng một mét rưỡi không kịp đọc hướng rồi vung tay", () => {
    expect(getDigMargin(fly(DEEP, 0.25), [{ x: -6, z: 1.5 }])).toBeLessThan(-0.05);
    expect(getOpenChance(fly(DEEP, 0.25), [{ x: -6, z: 1.5 }])).toBeGreaterThan(0.9);
  });

  it("cũng quả bóng 0,25 giây đó mà bay thẳng vào chỗ một người đang đứng thì họ đưa tay ra đỡ bằng phản xạ", () => {
    expect(getDigMargin(fly(DEEP, 0.25), [{ x: -6, z: 3 }])).toBeGreaterThan(0.02);
    expect(getOpenChance(fly(DEEP, 0.25), [{ x: -6, z: 3 }])).toBeLessThan(0.25);
  });

  it("bóng tới sớm hơn quãng phản xạ thì đứng ngay đường bóng cũng không kịp: đập vào người đứng sát lưới vẫn ăn điểm", () => {
    // Người này đứng cách lưới 2 m, bóng đi ngang đầu họ sau chưa đầy 0,1 giây.
    expect(getOpenChance(fly(DEEP, 0.25), [{ x: -2, z: 3 }])).toBeGreaterThan(0.9);
  });

  it("bóng bay nửa giây thì người đứng trong tầm lao cứu chạm kịp", () => {
    expect(getDigMargin(fly(DEEP, 0.5), [{ x: -5, z: 1.5 }])).toBeGreaterThan(0.05);
    expect(getOpenChance(fly(DEEP, 0.5), [{ x: -5, z: 1.5 }])).toBeLessThan(0.1);
  });

  it("cũng quả bóng nửa giây đó, người đỡ đứng tận góc sân bên kia thì không tới kịp", () => {
    expect(getDigMargin(fly(DEEP, 0.5), [{ x: -2, z: -4 }])).toBeLessThan(0);
  });

  it("người đỡ đứng càng gần đường bóng thì càng dư thời gian", () => {
    const margins = [8, 6, 4, 3.5].map((gap) => getDigMargin(fly(DEEP, 0.5), [{ x: -6, z: 3 - gap }]));
    for (let i = 1; i < margins.length; i++) expect(margins[i]).toBeGreaterThan(margins[i - 1]);
  });

  it("nhiều người đỡ thì tính theo người kịp nhất", () => {
    const [far, near]: Spot[] = [{ x: -2, z: -4 }, { x: -6, z: 2 }];
    expect(getDigMargin(fly(DEEP, 0.5), [far, near])).toBe(getDigMargin(fly(DEEP, 0.5), [near]));
  });

  it("bóng bay càng lâu thì càng dễ bị cứu", () => {
    const chances = [0.2, 0.28, 0.32, 0.4, 0.6].map((seconds) => getOpenChance(fly(DEEP, seconds), [{ x: -6, z: 2 }]));
    for (let i = 1; i < chances.length; i++) expect(chances[i]).toBeLessThan(chances[i - 1]);
    expect(chances[0]).toBeGreaterThan(0.95);
    expect(chances.at(-1)).toBeLessThan(0.01);
  });

  it("sân không còn ai đứng dưới đất thì hướng nào cũng trống", () => {
    expect(getOpenChance(fly(DEEP, 0.9), [])).toBe(1);
  });

  it("bóng không sang được sân đối phương thì không có cơ hội nào", () => {
    const short = fly({ x: 0.6, z: 3 }, 0.3);
    expect(getDigMargin(short, [{ x: -6, z: 3 }])).toBe(Infinity);
    expect(getOpenChance(short, [{ x: -6, z: 3 }])).toBe(0);
  });
});

describe("bóng có lọt qua tay chắn không", () => {
  /** Đường bóng thẳng về cuối sân, qua lưới ở đúng z = 3. */
  const straight = fly(DEEP, 0.3);

  it("không ai nhảy chắn thì bóng lọt", () => {
    expect(getPassChance(straight, [])).toBe(1);
  });

  it("tay chắn ngay trên đường bóng thì chắc chắn chạm", () => {
    expect(getPassChance(straight, [3])).toBe(0);
    expect(getPassChance(straight, [3.5])).toBe(0);
  });

  it("tay chắn cách đường bóng từ 0,8 m trở lên thì bóng lọt hẳn", () => {
    expect(getPassChance(straight, [3.85])).toBe(1);
    expect(getPassChance(straight, [1.5])).toBe(1);
  });

  it("ở khoảng giữa thì bóng sượt mép tay chắn: càng xa tay càng dễ lọt", () => {
    const [near, far] = [getPassChance(straight, [3.6]), getPassChance(straight, [3.72])];
    expect(near).toBeGreaterThan(0);
    expect(far).toBeGreaterThan(near);
    expect(far).toBeLessThan(1);
  });

  it("chắn đôi thì tính theo tay gần đường bóng nhất", () => {
    expect(getPassChance(straight, [1, 3.2])).toBe(0);
    expect(getPassChance(straight, [1, 5])).toBe(1);
  });

  it("chỗ bóng qua lưới được tính trên đường bóng, không phải ở chỗ tay đập", () => {
    // Đập chéo từ z = 3 về z = -3: tới lưới thì bóng đã lệch vào trong, nên tay chắn đứng trước mặt người đập không với tới.
    const cross = fly({ x: -4, z: -3 }, 0.3);
    const crossing = cross.find(({ x }) => x <= 0)!;
    expect(crossing.z).toBeLessThan(2);
    expect(getPassChance(cross, [3])).toBe(1);
    expect(getPassChance(cross, [crossing.z])).toBe(0);
  });
});

describe("chọn hướng đập", () => {
  const defenders: Spot[] = [{ x: -6, z: 2 }, { x: -6, z: -2 }];

  it("các chỗ ngắm phủ đều hai bên sân đối phương, cả giữa sân lẫn cuối sân", () => {
    expect(FINISH_AIMS).toHaveLength(18);
    for (const { x, z } of FINISH_AIMS) {
      expect(x).toBeLessThan(-2.5);
      expect(x).toBeGreaterThan(-9);
      expect(Math.abs(z)).toBeLessThanOrEqual(4.2);
      expect(FINISH_AIMS).toContainEqual({ x, z: z === 0 ? 0 : -z });
    }
  });

  it("chưa chạy thử hướng nào thì chưa chọn được", () => {
    expect(pickLane([], defenders, [])).toBeNull();
  });

  it("không có tay chắn thì chọn hướng bóng cắm nhanh nhất", () => {
    const [fast, slow] = [lane({ x: -6, z: 3 }, 0.24), lane({ x: -8, z: -4 }, 0.36)];
    expect(pickLane([slow, fast], defenders, [])).toBe(fast);
  });

  it("hướng nhanh nhất bị tay chắn che thì chọn hướng chậm hơn một chút nhưng lọt", () => {
    const [blocked, open] = [lane({ x: -6, z: 3 }, 0.22), lane({ x: -6, z: -3 }, 0.27)];
    expect(pickLane([blocked, open], defenders, [3])).toBe(open);
    // Tay chắn lệch hẳn sang phía kia thì hướng nhanh lại là hướng tốt nhất.
    expect(pickLane([blocked, open], defenders, [-3])).toBe(blocked);
  });

  it("không chọn hướng mà vòng sai số nằm hết ngoài sân", () => {
    const [risky, safe] = [lane({ x: -6, z: 3 }, 0.22, 0), lane({ x: -6, z: 0 }, 0.3)];
    expect(rateLane(risky, defenders, [])).toBe(0);
    expect(pickLane([risky, safe], defenders, [])).toBe(safe);
  });

  it("hướng dễ ra ngoài thì bị trừ điểm theo đúng phần vòng sai số nằm ngoài sân", () => {
    const [whole, half] = [lane({ x: -6, z: 3 }, 0.24), lane({ x: -6, z: 3 }, 0.24, 0.5)];
    expect(rateLane(half, defenders, [])).toBeCloseTo(rateLane(whole, defenders, []) / 2);
  });

  it("tay chắn che kín mọi hướng thì đập hướng nhanh nhất còn trong sân, để bóng bật ra còn có người bọc", () => {
    const [slow, fast, out] = [lane({ x: -8, z: 3 }, 0.4), lane({ x: -6, z: 3 }, 0.24), lane({ x: -5, z: 3 }, 0.2, 0)];
    expect(pickLane([slow, fast, out], defenders, [3])).toBe(fast);
  });

  it("hướng nào cũng bị che thì chọn hướng còn sượt được mép tay chắn", () => {
    const [dead, edge] = [lane({ x: -6, z: 3 }, 0.22), lane({ x: -6, z: 0 }, 0.24)];
    const crossing = edge.path.find(({ x }) => x <= 0)!.z;
    const hands = [3.4, crossing - 0.7];
    expect(rateLane(dead, defenders, hands)).toBe(0);
    expect(pickLane([dead, edge], defenders, hands)).toBe(edge);
  });
});
