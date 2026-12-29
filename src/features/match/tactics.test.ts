import { describe, expect, it } from "vitest";
import type { Spot } from "./formation";
import { assignSpots, blend, getBackupSpot, getCoverSpots, getDefenceSpots } from "./tactics";

const getGap = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.z - b.z);
const isOnCourt = ({ x, z }: Spot) => x > 0.5 && x < 9 && Math.abs(z) < 4.5;
const getClosest = (spots: Spot[]) => Math.min(...spots.flatMap((a, i) => spots.slice(i + 1).map((b) => getGap(a, b))));
/** Các điểm đối phương có thể đập dọc theo lưới: hai biên, hai khe và giữa lưới. */
const ATTACKS = [-3.6, -2, 0, 1.2, 3.3];

describe("đội hình phòng thủ quanh điểm đối phương đập", () => {
  // Các cặp (số người chắn, số người đỡ) của đội 2, 3, 4 và 6 người, kể cả khi không ai kịp lên chắn.
  it.each([[1, 1], [0, 2], [1, 2], [0, 3], [2, 2], [1, 3], [0, 4], [3, 3], [2, 4], [1, 5], [0, 6]])(
    "%i người chắn, %i người đỡ: đủ chỗ cho từng người, ai cũng đứng trong sân và không ai giẫm chân ai",
    (blockers, defenders) => {
      for (const attackZ of ATTACKS) {
        const spots = getDefenceSpots(attackZ, blockers, defenders);
        expect(spots).toHaveLength(defenders);
        for (const spot of spots) expect(isOnCourt(spot)).toBe(true);
        if (defenders > 1) expect(getClosest(spots)).toBeGreaterThan(1.2);
      }
    },
  );

  it("đối phương đập ở biên nào thì cả đội hình lật theo biên đó", () => {
    for (const [blockers, defenders] of [[1, 2], [2, 4], [1, 5]]) {
      const left = getDefenceSpots(3, blockers, defenders);
      const right = getDefenceSpots(-3, blockers, defenders);
      expect(right).toEqual(left.map(({ x, z }) => ({ x, z: z === 0 ? 0 : -z })));
    }
  });

  it("hai người đầu tiên giữ hai hướng đập chính: một người đường chéo, một người dọc biên phía người đập", () => {
    for (const side of [1, -1]) {
      const [cross, line] = getDefenceSpots(3 * side, 1, 3);
      expect(cross.z * side).toBeLessThan(-2);
      expect(line.z * side).toBeGreaterThan(2);
      // Bóng đập chéo rơi gần lưới hơn bóng đập dọc biên.
      expect(cross.x).toBeLessThan(line.x);
    }
  });

  it("chắn ba thì người thứ ba bọc bóng bỏ nhỏ ngay sau tay chắn; chắn ít hơn thì người đó lùi sâu giữ cuối sân", () => {
    const [, , behindTripleBlock] = getDefenceSpots(2.8, 3, 3);
    const [, , behindSingleBlock] = getDefenceSpots(2.8, 1, 3);
    expect(behindTripleBlock.x).toBeLessThan(3.5);
    expect(Math.sign(behindTripleBlock.z)).toBe(1);
    expect(behindSingleBlock.x).toBeGreaterThan(6.5);
  });

  it("đủ người thì có cả người bọc bóng bỏ nhỏ sau tay chắn lẫn người rời lưới đón bóng chéo gắt", () => {
    const spots = getDefenceSpots(3, 1, 5);
    const short = spots.filter(({ x }) => x < 3.5);
    expect(short).toHaveLength(2);
    expect(short.map(({ z }) => Math.sign(z)).sort()).toEqual([-1, 1]);
  });

  it("chỉ còn một người đỡ sau tay chắn thì người đó đứng chéo sân, ngoài phần lưới tay chắn đã che", () => {
    expect(getDefenceSpots(3, 1, 1)[0].z).toBeLessThan(-0.5);
    expect(getDefenceSpots(-3, 1, 1)[0].z).toBeGreaterThan(0.5);
    // Không ai chắn thì đứng ngay sau đường bóng.
    expect(getDefenceSpots(3, 0, 1)[0].z).toBeGreaterThan(0);
  });
});

describe("bọc lót quanh người đập của đội mình", () => {
  it.each([1, 2, 3, 5])("%i người bọc: đủ chỗ, trong sân, không ai đứng vào chỗ người đập", (helpers) => {
    for (const z of [-3.3, -0.6, 0, 2.6, 3.3]) {
      const hit = { x: 1.2, z };
      const spots = getCoverSpots(hit, helpers);
      expect(spots).toHaveLength(helpers);
      for (const spot of spots) {
        expect(isOnCourt(spot)).toBe(true);
        expect(getGap(spot, hit)).toBeGreaterThan(1.5);
      }
      if (helpers > 1) expect(getClosest(spots)).toBeGreaterThan(1.2);
    }
  });

  it("người bọc đầu tiên luôn ở ngay sau lưng người đập, chỗ bóng bị chắn bật lại hay rơi nhất", () => {
    for (const helpers of [1, 2, 3, 5]) {
      for (const z of [-3.3, 0, 3.3]) {
        const hit = { x: 1.2, z };
        const [first] = getCoverSpots(hit, helpers);
        expect(first.x).toBeGreaterThan(hit.x + 1.5);
        expect(getGap(first, hit)).toBeLessThan(3.2);
      }
    }
  });

  it("đông người thì chia hai lớp: một vòng sát người đập và một lớp sâu cho bóng bật xa", () => {
    const hit = { x: 1.2, z: 3.3 };
    const spots = getCoverSpots(hit, 5);
    expect(spots.filter((spot) => getGap(spot, hit) < 3.2).length).toBeGreaterThanOrEqual(3);
    expect(spots.filter(({ x }) => x > 5.5).length).toBeGreaterThanOrEqual(2);
  });
});

describe("bọc lót sau lưng người đỡ bước một", () => {
  it("đứng cách người đỡ một hai bước, đủ gần để cứu bóng bật ra mà không vướng tay họ", () => {
    for (const contact of [{ x: 5.2, z: 0 }, { x: 4.5, z: 0.5 }, { x: 6, z: 3 }, { x: 7.5, z: -3.5 }, { x: 2, z: -2 }, { x: 6.3, z: 0.4 }]) {
      const spot = getBackupSpot(contact);
      expect(isOnCourt(spot)).toBe(true);
      expect(getGap(spot, contact)).toBeGreaterThan(1.1);
      expect(getGap(spot, contact)).toBeLessThan(2.7);
    }
  });

  it("người đỡ ở sát biên thì người bọc đứng phía trong sân, không chen ra ngoài biên", () => {
    expect(getBackupSpot({ x: 6, z: 3.6 }).z).toBeLessThan(2.5);
    expect(getBackupSpot({ x: 6, z: -3.6 }).z).toBeGreaterThan(-2.5);
  });
});

describe("ghép người vào chỗ đứng", () => {
  it("ai gần chỗ nào thì nhận chỗ đó", () => {
    expect(assignSpots([{ x: 1, z: 0 }, { x: 8, z: 0 }], [{ x: 8, z: 1 }, { x: 1, z: 1 }])).toEqual([1, 0]);
  });

  it("không ai phải chạy chéo qua mặt người khác", () => {
    expect(assignSpots([{ x: 5, z: -3 }, { x: 5, z: 3 }], [{ x: 6, z: 3 }, { x: 6, z: -3 }])).toEqual([1, 0]);
  });

  it("chọn cách ghép có tổng quãng chạy ngắn nhất, kể cả khi mỗi người đều gần cùng một chỗ", () => {
    // Cả hai cùng gần chỗ đầu hơn; để người thứ hai nhận chỗ đó thì người thứ nhất chỉ phải bước thêm một chút.
    expect(assignSpots([{ x: 4, z: 0 }, { x: 3, z: 0 }], [{ x: 2, z: 0 }, { x: 6, z: 0 }])).toEqual([1, 0]);
  });

  it("nhiều người hơn chỗ thì người đứng xa mọi chỗ nhất được ở yên", () => {
    expect(assignSpots([{ x: 1, z: 0 }, { x: 5, z: 4 }, { x: 9, z: 0 }], [{ x: 1, z: 1 }, { x: 9, z: 1 }])).toEqual([0, -1, 1]);
  });

  it("nhiều chỗ hơn người thì mỗi người một chỗ, bỏ trống chỗ xa", () => {
    expect(assignSpots([{ x: 1, z: 0 }], [{ x: 8, z: 0 }, { x: 1, z: 1 }])).toEqual([1]);
    expect(assignSpots([], [{ x: 8, z: 0 }])).toEqual([]);
  });

  it("mọi người đã chạy được nửa đường thì lần ghép sau vẫn y như cũ: không ai bị đổi chỗ giữa chừng", () => {
    const people = [{ x: 6.9, z: 0 }, { x: 3.6, z: -2.9 }, { x: 1.6, z: 0 }, { x: 3.6, z: 2.9 }, { x: 6.2, z: 3 }];
    for (const attackZ of ATTACKS) {
      const spots = getDefenceSpots(attackZ, 1, people.length);
      const picks = assignSpots(people, spots);
      expect([...picks].sort()).toEqual([0, 1, 2, 3, 4]);
      const halfway = people.map((person, i) => blend(person, spots[picks[i]], 0.5));
      expect(assignSpots(halfway, spots)).toEqual(picks);
    }
  });
});
