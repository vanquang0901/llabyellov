import { Quaternion, Vector3 } from "three";
import type { BallSimulation } from "@/features/ball/ball-simulation";
import { createBallMesh } from "@/features/ball/create-ball-mesh";
import type { ContactBy } from "@/features/player/clip-types";
import type { AthleteView } from "./athlete-view";

/** Bóng chuyển từ hai tay sang một tay thì trượt qua trong khoảng này. */
const REGRIP_SPEED = 16;
/** Độ lệch khi đường bóng được sửa lại từ xa tan đi nhanh cỡ này, 1/giây. */
const SETTLE_SPEED = 14;

/** Quả bóng đang hiển thị: nội suy giữa hai bước vật lý, hoặc dính vào tay người đang cầm. */
export function createBallView(radius: number) {
  const { mesh, dispose } = createBallMesh(radius);
  const rotation = new Quaternion();
  const heldAt = new Vector3();
  const offset = new Vector3();
  let holder: AthleteView | null = null;

  return {
    mesh,
    /** Bóng vừa bị dời chỗ do tin từ xa: hiển thị trượt dần về chỗ mới thay vì nhảy cóc. */
    slideFrom(position: Vector3, to: Vector3) {
      offset.subVectors(position, to);
    },
    /** `alpha` là phần lẻ của bước vật lý đang chờ, 0–1. */
    update(simulation: BallSimulation, alpha: number, carry: { view: AthleteView; by: ContactBy } | null, delta: number) {
      simulation.interpolate(alpha, mesh.position, rotation);
      mesh.quaternion.copy(rotation);
      mesh.position.add(offset.multiplyScalar(Math.exp(-SETTLE_SPEED * delta)));
      if (carry) {
        const { root, getTouchPoint } = carry.view;
        const target = root.worldToLocal(getTouchPoint(carry.by));
        if (holder === carry.view) heldAt.lerp(target, 1 - Math.exp(-REGRIP_SPEED * delta));
        else heldAt.copy(target);
        root.localToWorld(mesh.position.copy(heldAt));
      }
      holder = carry?.view ?? null;
    },
    dispose,
  };
}
