import { MathUtils, Vector3 } from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { stubCanvas } from "@/features/arena/test-canvas";
import { BALL_CONFIG } from "./ball-config";
import { createBallMesh } from "./create-ball-mesh";

const RADIUS = BALL_CONFIG.radius;
/** Rãnh ghép lõm 1,8 % bán kính. */
const GROOVE = RADIUS * 0.018;

beforeAll(stubCanvas);

describe("lưới của quả bóng", () => {
  it("18 múi, còn một phần tư số tam giác của lưới đều cũ (18 144)", () => {
    const { geometry } = createBallMesh(RADIUS).mesh;
    expect(geometry.getIndex()!.count / 3).toBe(18 * 8 * 16 * 2);
    expect(geometry.getIndex()!.count / 3).toBeLessThan(18_144 / 3.9);
    expect(geometry.getAttribute("position").count).toBe(18 * 9 * 17);
  });

  it("vẫn tròn: mọi đỉnh nằm trên mặt cầu hoặc lõm vào đúng độ sâu rãnh, tâm mỗi ô lệch chưa tới 0,3 mm", () => {
    const { geometry } = createBallMesh(RADIUS).mesh;
    const position = geometry.getAttribute("position");
    const index = geometry.getIndex()!;
    const points = Array.from({ length: position.count }, (_, i) => new Vector3().fromBufferAttribute(position, i));
    const depths = points.map((point) => RADIUS - point.length());
    expect(Math.min(...depths)).toBeGreaterThan(-1e-6);
    expect(Math.max(...depths)).toBeCloseTo(GROOVE, 6);

    geometry.computeBoundingSphere();
    expect(geometry.boundingSphere!.radius).toBeCloseTo(RADIUS, 4);
    expect(geometry.boundingSphere!.center.length()).toBeLessThan(1e-4);

    // Chỗ lệch nhiều nhất của một tam giác phẳng so với mặt cầu là ở tâm của nó; bỏ qua các ô có đỉnh nằm trong rãnh.
    const centre = new Vector3();
    let worst = 0;
    for (let i = 0; i < index.count; i += 3) {
      const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      if (corners.some((corner) => depths[corner] > 1e-6)) continue;
      centre.set(0, 0, 0);
      for (const corner of corners) centre.addScaledVector(points[corner], 1 / 3);
      worst = Math.max(worst, RADIUS - centre.length());
    }
    expect(worst).toBeGreaterThan(0);
    expect(worst).toBeLessThan(0.0003);
  });

  it("rãnh ghép giữ nguyên hình: đỉnh trên đường ghép lõm hết mức, đỉnh kế bên cách đúng một ô mịn như lưới cũ", () => {
    const { geometry } = createBallMesh(RADIUS).mesh;
    const position = geometry.getAttribute("position");
    const color = geometry.getAttribute("color");
    const point = new Vector3();
    // Múi đầu tiên: 9 hàng ngang, mỗi hàng 17 đỉnh dọc.
    const at = (i: number, j: number) => i * 17 + j;
    const depth = (i: number, j: number) => RADIUS - point.fromBufferAttribute(position, at(i, j)).length();
    for (let j = 0; j < 17; j++) expect(depth(0, j)).toBeCloseTo(GROOVE, 6);
    for (let i = 0; i < 9; i++) expect(depth(i, 0)).toBeCloseTo(GROOVE, 6);
    // Ô sát mép rộng 1/14 múi (30°/14) theo chiều ngang và 1/36 múi (90°/36) theo chiều dọc.
    const angle = (a: number, b: number) =>
      MathUtils.radToDeg(new Vector3().fromBufferAttribute(position, a).angleTo(new Vector3().fromBufferAttribute(position, b)));
    expect(angle(at(0, 8), at(1, 8))).toBeCloseTo(30 / 14, 1);
    expect(angle(at(1, 8), at(2, 8))).toBeCloseTo(30 / 14, 1);
    expect(angle(at(4, 0), at(4, 1))).toBeCloseTo(90 / 36, 0);
    expect(angle(at(4, 1), at(4, 2))).toBeCloseTo(90 / 36, 0);
    // Cách đường ghép một ô thì gần như đã hết lõm, giữa múi thì nằm đúng trên mặt cầu.
    expect(depth(1, 8)).toBeLessThan(GROOVE * 0.01);
    expect(depth(4, 8)).toBeCloseTo(0, 7);
    // Màu trong rãnh tối đi 55 %, ngoài rãnh giữ nguyên màu múi.
    expect(color.getX(at(0, 8)) / color.getX(at(4, 8))).toBeCloseTo(0.45, 5);
  });

  it("đổ bóng và có đủ dữ liệu cho vật liệu: màu theo đỉnh, toạ độ vân da, pháp tuyến hướng ra ngoài", () => {
    const { mesh } = createBallMesh(RADIUS);
    expect(mesh.castShadow).toBe(true);
    const { position, normal, uv, color } = mesh.geometry.attributes;
    expect([normal.count, uv.count, color.count]).toEqual([position.count, position.count, position.count]);
    const [point, direction] = [new Vector3(), new Vector3()];
    for (let i = 0; i < position.count; i++) {
      point.fromBufferAttribute(position, i).normalize();
      // Ở góc múi, nơi hai rãnh gặp nhau, pháp tuyến nghiêng nhiều nhất.
      expect(direction.fromBufferAttribute(normal, i).dot(point)).toBeGreaterThan(0.8);
    }
  });
});
