import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { projectTag } from "./name-tags";

/** Camera đứng sau cuối sân nhà, cao 6 m, nhìn về tâm sân; khung hình 1200 × 600. */
function createCamera() {
  const camera = new PerspectiveCamera(50, 2, 0.4, 160);
  camera.position.set(16, 6, 0);
  camera.lookAt(0, 1, 0);
  camera.updateMatrixWorld();
  return camera;
}
const [WIDTH, HEIGHT] = [1200, 600];
const place = (head: Vector3, camera = createCamera()) => {
  const spot = { x: -1, y: -1 };
  return projectTag(head, camera, WIDTH, HEIGHT, spot) ? spot : null;
};

describe("nhãn tên trên đầu đồng đội", () => {
  it("người đứng giữa hướng nhìn thì nhãn nằm giữa bề ngang, phía trên khớp đầu", () => {
    const head = new Vector3(4, 1.7, 0);
    const spot = place(head)!;
    expect(spot.x).toBeCloseTo(WIDTH / 2, 3);
    const joint = head.clone().project(createCamera());
    expect(spot.y).toBeLessThan((1 - joint.y) * 0.5 * HEIGHT - 4);
    expect(spot.y).toBeGreaterThan(0);
  });

  it("trên màn hình, người đứng bên phải camera thì nhãn ở nửa phải, người nhảy lên thì nhãn lên theo", () => {
    // Camera nhìn về -X nên bên phải của nó là -Z.
    expect(place(new Vector3(4, 1.7, -3))!.x).toBeGreaterThan(WIDTH / 2 + 50);
    expect(place(new Vector3(4, 1.7, 3))!.x).toBeLessThan(WIDTH / 2 - 50);
    expect(place(new Vector3(4, 2.6, 0))!.y).toBeLessThan(place(new Vector3(4, 1.7, 0))!.y - 20);
  });

  it("người ở sau lưng camera hoặc ngoài khung hình thì không có nhãn, và chỗ đặt cũ không bị ghi đè", () => {
    expect(place(new Vector3(30, 1.7, 0))).toBeNull();
    expect(place(new Vector3(4, 1.7, 40))).toBeNull();
    const spot = { x: 12, y: 34 };
    expect(projectTag(new Vector3(30, 1.7, 0), createCamera(), WIDTH, HEIGHT, spot)).toBe(false);
    expect(spot).toEqual({ x: 12, y: 34 });
  });

  it("camera dời đi thì nhãn dời theo", () => {
    const camera = createCamera();
    const before = place(new Vector3(4, 1.7, 0), camera)!.x;
    camera.position.z = 3;
    camera.updateMatrixWorld();
    expect(place(new Vector3(4, 1.7, 0), camera)!.x).not.toBeCloseTo(before, 0);
  });
});
