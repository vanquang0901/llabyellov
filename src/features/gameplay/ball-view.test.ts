import { Mesh, Object3D, Quaternion, Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import type { BallSimulation } from "@/features/ball/ball-simulation";
import type { ContactBy } from "@/features/player/clip-types";
import type { AthleteView } from "./athlete-view";
import { createBallView } from "./ball-view";

// Vỏ bóng thật cần canvas để vẽ da bóng; ở đây chỉ cần một vật có vị trí.
vi.mock("@/features/ball/create-ball-mesh", () => ({ createBallMesh: () => ({ mesh: new Mesh(), dispose() {} }) }));

const FLYING = new Vector3(1, 2, 3);
const simulation = {
  interpolate(_alpha: number, position: Vector3, rotation: Quaternion) {
    position.copy(FLYING);
    rotation.set(0, 1, 0, 0);
  },
} as unknown as BallSimulation;

/** Người đứng lệch gốc sân và quay ngang, mỗi tay ở một chỗ. */
function createHolder(x: number) {
  const root = new Object3D();
  root.position.set(x, 0, -2);
  root.rotation.y = Math.PI / 2;
  root.updateMatrixWorld();
  const hands: Partial<Record<ContactBy, Vector3>> = { leftPalm: new Vector3(x + 0.2, 1.1, -2), rightPalm: new Vector3(x - 0.3, 2.4, -1.8) };
  return { root, hands, view: { root, getTouchPoint: (by: ContactBy) => hands[by]!.clone() } as unknown as AthleteView };
}

describe("quả bóng đang hiển thị", () => {
  it("bóng tự do nằm đúng chỗ phép mô phỏng nội suy ra, không trượt khi chưa có tin sửa từ xa", () => {
    const ball = createBallView(0.105);
    for (const delta of [0, 1 / 60, 1 / 240]) {
      ball.update(simulation, 0.5, null, delta);
      expect(ball.mesh.position.toArray()).toEqual(FLYING.toArray());
    }
    expect(ball.mesh.quaternion.toArray()).toEqual([0, 1, 0, 0]);
  });

  it("vừa cầm thì bóng nằm ngay trong tay, đổi tay thì trượt dần sang, đổi người thì sang ngay", () => {
    const ball = createBallView(0.105);
    const [first, second] = [createHolder(4), createHolder(-3)];
    ball.update(simulation, 0, { view: first.view, by: "leftPalm" }, 1 / 60);
    expect(ball.mesh.position.distanceTo(first.hands.leftPalm!)).toBeCloseTo(0, 6);

    ball.update(simulation, 0, { view: first.view, by: "rightPalm" }, 1 / 60);
    const left = ball.mesh.position.distanceTo(first.hands.rightPalm!);
    const whole = first.hands.leftPalm!.distanceTo(first.hands.rightPalm!);
    expect(left / whole).toBeCloseTo(Math.exp(-16 / 60), 5);
    for (let i = 0; i < 60; i++) ball.update(simulation, 0, { view: first.view, by: "rightPalm" }, 1 / 60);
    expect(ball.mesh.position.distanceTo(first.hands.rightPalm!)).toBeLessThan(1e-4);

    ball.update(simulation, 0, { view: second.view, by: "leftPalm" }, 1 / 60);
    expect(ball.mesh.position.distanceTo(second.hands.leftPalm!)).toBeCloseTo(0, 6);
    // Buông ra rồi cầm lại thì không trượt từ chỗ cũ.
    ball.update(simulation, 0, null, 1 / 60);
    ball.update(simulation, 0, { view: second.view, by: "rightPalm" }, 1 / 60);
    expect(ball.mesh.position.distanceTo(second.hands.rightPalm!)).toBeCloseTo(0, 6);
  });
});
