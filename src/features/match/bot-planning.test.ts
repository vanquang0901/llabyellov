import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { FIXED_STEP } from "@/features/ball/ball-simulation";
import { AIR_SECONDS } from "@/features/gameplay/player-control";
import { aimSet, getCarry, getPeakDelay, getRunSeconds, getSpikeHeight, getSpikeSpot, planApproach, QUICK_SET, SET } from "./bot-planning";

const HEIGHT = getSpikeHeight(AIR_SECONDS);

describe("đích của đường chuyền hai", () => {
  // Chuyền hai đứng cách lưới 1,7 m, chuyền dọc lưới cho người đập ở sát lưới.
  const from = new Vector3(1.7, 1.8, -0.7);
  const hit = { x: 0.7, z: 0.6 };

  it("đường chuyền thường không nhắm sát lưới hơn 0,55 m, kẻo bóng lọt sang sân bên kia", () => {
    expect(aimSet(SET, from, hit, HEIGHT).aim.x).toBeCloseTo(0.55);
  });

  it("bài chuyền nhanh được nhắm sát lưới hơn, vì người đập gặp bóng khi nó mới đi nửa đường", () => {
    const { aim } = aimSet(QUICK_SET, from, hit, HEIGHT, 0.3);
    expect(aim.x).toBeCloseTo(0.3);
    expect(aimSet(QUICK_SET, from, hit, HEIGHT).aim.x).toBeCloseTo(0.55);
  });

  it("đường chuyền nhanh tới tay người đập sớm hơn hẳn đường chuyền thường, và chỉ vừa nhô qua tầm tay đập", () => {
    const [quick, usual] = [aimSet(QUICK_SET, from, hit, HEIGHT, 0.3), aimSet(SET, from, hit, HEIGHT)];
    expect(quick.seconds).toBeLessThan(usual.seconds - 0.2);
    expect(quick.seconds).toBeLessThan(0.85);
    expect(quick.apex).toBeGreaterThan(HEIGHT);
    expect(quick.apex).toBeLessThan(HEIGHT + 0.5);
  });
});

describe("lịch chạy đà của người đập", () => {
  // Bóng rơi thẳng xuống ở cách lưới 1 m, ngang tầm tay đập sau đúng 1 giây.
  const seconds = 1;
  const path = Array.from({ length: 360 }, (_, i) => new Vector3(1, HEIGHT + 3 * (1 - ((i + 1) * FIXED_STEP) / seconds), 0));
  const target = getSpikeSpot({ x: 1, z: 0 });
  const jumpIn = seconds - getPeakDelay(AIR_SECONDS);
  /** Đứng thẳng phía sau, xa tới mức chạy từ chỗ đứng yên thì trễ đúng `late` giây. */
  const standLate = (late: number) => {
    let [near, far] = [0, 9];
    for (let i = 0; i < 40; i++) {
      const middle = (near + far) / 2;
      if (jumpIn - getRunSeconds({ x: target.x + middle, z: 0 }, target, 1, getCarry(AIR_SECONDS)) > -late) near = middle;
      else far = middle;
    }
    return { x: target.x + near, z: 0 };
  };
  const plan = (late: number, isRolling: boolean) => planApproach(path, 0, 0, standLate(late), 1, AIR_SECONDS, false, isRolling);

  it("kịp thì trả về giờ bật nhảy sao cho tay ở đỉnh cú nhảy đúng lúc bóng tới", () => {
    const approach = plan(-0.2, false)!;
    expect(approach.jumpAt).toBeCloseTo(jumpIn, 2);
    expect(approach.target).toEqual(target);
    expect(approach.slack).toBeCloseTo(0.2, 1);
  });

  it("người đứng yên mà trễ quá 0,12 giây thì thôi, không lên đập nữa", () => {
    expect(plan(0.08, false)).not.toBeNull();
    expect(plan(0.18, false)).toBeNull();
  });

  it("người đang chạy đà sẵn (bài chuyền nhanh) không mất nhịp khởi động, nên trễ thêm một nhịp vẫn kịp", () => {
    expect(plan(0.18, true)).not.toBeNull();
    expect(plan(0.3, true)).toBeNull();
  });
});
