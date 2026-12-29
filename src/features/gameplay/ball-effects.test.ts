import { Vector3, type Mesh, type MeshBasicMaterial } from "three";
import { describe, expect, it } from "vitest";
import { COURT } from "@/features/arena/dimensions";
import { BALL_MARK_RADIUS } from "@/features/ball/ball-simulation";
import { createBallEffects } from "./ball-effects";
import { readBallMark } from "./ball-mark";

describe("vệt bóng trên sàn", () => {
  const setUp = () => {
    const effects = createBallEffects();
    const find = (name: string) => effects.group.getObjectByName(name) as Mesh<Mesh["geometry"], MeshBasicMaterial>;
    return { effects, spot: find("Ball_Mark"), halo: find("Ball_Mark_Halo") };
  };
  const getRadius = ({ geometry, scale }: Mesh) => {
    geometry.computeBoundingSphere();
    return geometry.boundingSphere!.radius * scale.x;
  };

  it("chưa có bóng nào rơi thì không vẽ gì", () => {
    const { effects, spot, halo } = setUp();
    expect([spot.visible, halo.visible]).toEqual([false, false]);
    effects.showMark(null);
    expect([spot.visible, halo.visible]).toEqual([false, false]);
  });

  it("chấm sẫm nằm đúng chỗ bóng chạm sàn và to đúng bằng vệt dùng để xét trong hay ngoài", () => {
    const { effects, spot } = setUp();
    effects.showMark(readBallMark({ x: -8.95, z: 3.2 }, 10), 11);
    expect(spot.visible).toBe(true);
    expect(spot.position.x).toBeCloseTo(-8.95, 6);
    expect(spot.position.z).toBeCloseTo(3.2, 6);
    // Nằm trên mặt sàn, cao hơn vạch sân một chút để không bị vạch che.
    expect(spot.position.y).toBeGreaterThan(0.008);
    expect(spot.position.y).toBeLessThan(0.02);
    expect(getRadius(spot)).toBeCloseTo(BALL_MARK_RADIUS, 4);
    expect(spot.material.opacity).toBeGreaterThan(0.7);
  });

  it("vòng quanh vệt xanh là trong sân, đỏ là ngoài sân, và to hơn hẳn vệt để nhìn từ xa vẫn thấy", () => {
    const { effects, halo } = setUp();
    const edge = COURT.length / 2;
    effects.showMark(readBallMark({ x: edge + 0.05, z: 0 }, 0), 1);
    const inColor = halo.material.color.clone();
    expect(inColor.g).toBeGreaterThan(inColor.r);
    expect(halo.position.x).toBeCloseTo(edge + 0.05, 6);
    expect(getRadius(halo)).toBeGreaterThan(BALL_MARK_RADIUS * 2.5);
    effects.showMark(readBallMark({ x: edge + 0.09, z: 0 }, 0), 1);
    expect(halo.material.color.r).toBeGreaterThan(halo.material.color.g);
    expect(halo.material.color.equals(inColor)).toBe(false);
  });

  it("camera càng xa thì vòng quanh vệt càng to, còn chấm sẫm vẫn giữ đúng cỡ vệt thật", () => {
    const { effects, spot, halo } = setUp();
    const mark = readBallMark({ x: -8, z: 0 }, 0);
    // Xem ở đúng lúc vòng không co giãn (trọn một nhịp).
    const show = (eye?: Vector3) => {
      effects.showMark(mark, 1.1, eye);
      return [getRadius(spot), getRadius(halo)];
    };
    const [, plain] = show();
    const [, near] = show(new Vector3(-6, 3, 0));
    const [dot, far] = show(new Vector3(14, 8, 0));
    const [, farthest] = show(new Vector3(60, 20, 0));
    expect(near).toBeCloseTo(plain, 4);
    expect(far).toBeGreaterThan(near * 1.8);
    expect(farthest).toBeLessThan(plain * 2.5);
    expect(dot).toBeCloseTo(BALL_MARK_RADIUS, 4);
  });

  it("vệt hiện dần ngay khi bóng chạm sàn rồi ở yên đó; pha sau bắt đầu thì xoá", () => {
    const { effects, spot, halo } = setUp();
    const mark = readBallMark(new Vector3(2, 0, 1), 5);
    effects.showMark(mark, 5);
    expect(spot.material.opacity).toBe(0);
    effects.showMark(mark, 5.06);
    const rising = spot.material.opacity;
    expect(rising).toBeGreaterThan(0);
    effects.showMark(mark, 9);
    expect(spot.material.opacity).toBeGreaterThan(rising);
    expect(halo.material.opacity).toBeGreaterThan(0.9);
    expect(spot.position.x).toBe(2);
    effects.showMark(null, 10);
    expect([spot.visible, halo.visible]).toEqual([false, false]);
  });
});
