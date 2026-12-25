import { Vector3 } from "three";
import { PORTAL } from "@/features/arena/assets/corner-frame";
import { BARRIER, COURT, FLOOR, NET, ROOM, STAND, STAND_DEPTH, STAND_FRONT, STAND_HEIGHT } from "@/features/arena/dimensions";

export type Surface = "floor" | "net" | "post" | "antenna" | "barrier" | "stand" | "wall" | "ceiling" | "furniture" | "player";

/** Vật cản cứng, mô tả bằng khoảng cách có dấu nên không phụ thuộc mesh hiển thị. */
export type Collider = {
  surface: Surface;
  restitution?: number;
  friction?: number;
  /** Khoảng cách từ `point` tới bề mặt (âm khi ở bên trong); ghi pháp tuyến vào `normal`. */
  distance(point: Vector3, normal: Vector3): number;
  /** Vận tốc bề mặt tại điểm chạm, chỉ có ở vật chuyển động. */
  velocityAt?(point: Vector3, out: Vector3): Vector3;
};

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function plane(surface: Surface, normal: Vector3, offset: number, material: Partial<Collider> = {}): Collider {
  return {
    surface,
    ...material,
    distance(point, out) {
      out.copy(normal);
      return point.dot(normal) - offset;
    },
  };
}

/** Khối hộp, có thể xoay quanh trục đứng. */
export function box(
  surface: Surface,
  center: Vector3,
  half: Vector3,
  { yaw = 0, ...material }: Partial<Collider> & { yaw?: number } = {},
): Collider {
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  return {
    surface,
    ...material,
    // Chạy hàng vạn lần mỗi giây khi dự đoán đường bóng, nên không tạo mảng hay đối tượng tạm.
    distance(point, out) {
      const dx = point.x - center.x;
      const dz = point.z - center.z;
      const x = dx * cos - dz * sin;
      const y = point.y - center.y;
      const z = dx * sin + dz * cos;
      let nx = x - clamp(x, -half.x, half.x);
      let ny = y - clamp(y, -half.y, half.y);
      let nz = z - clamp(z, -half.z, half.z);
      let distance = Math.hypot(nx, ny, nz);
      if (distance > 1e-9) {
        nx /= distance;
        ny /= distance;
        nz /= distance;
      } else {
        // Tâm bóng nằm trong hộp: đẩy ra theo mặt gần nhất.
        const [depthX, depthY, depthZ] = [half.x - Math.abs(x), half.y - Math.abs(y), half.z - Math.abs(z)];
        const depth = Math.min(depthX, depthY, depthZ);
        nx = depth === depthX ? Math.sign(x) || 1 : 0;
        ny = nx === 0 && depth === depthY ? Math.sign(y) || 1 : 0;
        nz = nx === 0 && ny === 0 ? Math.sign(z) || 1 : 0;
        distance = -depth;
      }
      out.set(nx * cos + nz * sin, ny, -nx * sin + nz * cos);
      return distance;
    },
  };
}

/** Đoạn thẳng có bán kính: cột, ăng-ten và các phần cơ thể. */
export function capsule(surface: Surface, from: Vector3, to: Vector3, radius: number, material: Partial<Collider> = {}): Collider {
  const axis = new Vector3();
  return {
    surface,
    ...material,
    distance(point, out) {
      axis.subVectors(to, from);
      const lengthSq = axis.lengthSq();
      const t = lengthSq === 0 ? 0 : clamp(out.subVectors(point, from).dot(axis) / lengthSq, 0, 1);
      out.copy(point).addScaledVector(axis, -t).sub(from);
      const distance = out.length();
      if (distance < 1e-9) out.set(0, 1, 0);
      else out.divideScalar(distance);
      return distance - radius;
    },
  };
}

const POST_Z = COURT.width / 2 + NET.postOffset;
const ANTENNA_Z = COURT.width / 2 + 0.01;

/** Mặt sàn tách riêng vì bóng còn lăn và nằm yên trên đó. */
export const floorCollider = plane("floor", new Vector3(0, 1, 0), 0);

/** Bao đơn giản của nhà thi đấu hiện tại. Khán đài là các khối hộp chồng nhau. */
export function createArenaColliders(getNetHeight: () => number): Collider[] {
  const colliders: Collider[] = [
    plane("wall", new Vector3(1, 0, 0), -ROOM.halfLength, { restitution: 0.55 }),
    plane("wall", new Vector3(-1, 0, 0), -ROOM.halfLength, { restitution: 0.55 }),
    plane("wall", new Vector3(0, 0, 1), -ROOM.halfWidth, { restitution: 0.55 }),
    plane("wall", new Vector3(0, 0, -1), -ROOM.halfWidth, { restitution: 0.55 }),
    plane("ceiling", new Vector3(0, -1, 0), -ROOM.trussBottom, { restitution: 0.3 }),
    box("furniture", new Vector3(0, 0.88, POST_Z + 1.12), new Vector3(0.36, 0.88, 0.34), { restitution: 0.3 }),
    box("furniture", new Vector3(0, 2.1, POST_Z + 1.12), new Vector3(0.33, 0.4, 0.32), { restitution: 0.3 }),
    box("furniture", new Vector3(-FLOOR.length / 2 + 0.7, 0.375, 0), new Vector3(0.35, 0.375, 0.6), { restitution: 0.4 }),
  ];

  for (const side of [-1, 1]) {
    const z = side * POST_Z;
    colliders.push(
      capsule("post", new Vector3(0, 0, z), new Vector3(0, 1.85, z), 0.18, { restitution: 0.35 }),
      capsule("post", new Vector3(0, 1.85, z), new Vector3(0, NET.postHeight, z), 0.06, { restitution: 0.5 }),
      antenna(side * ANTENNA_Z, getNetHeight),
    );

    const barrier = { restitution: 0.3 };
    const halfThickness = BARRIER.thickness / 2;
    colliders.push(
      box(
        "barrier",
        new Vector3(0, BARRIER.height / 2, side * (FLOOR.width / 2 + halfThickness)),
        new Vector3(FLOOR.length / 2 + BARRIER.thickness, BARRIER.height / 2, halfThickness),
        barrier,
      ),
      box(
        "barrier",
        new Vector3(side * (FLOOR.length / 2 + halfThickness), BARRIER.height / 2, 0),
        new Vector3(halfThickness, BARRIER.height / 2, FLOOR.width / 2),
        barrier,
      ),
    );

    for (let row = 0; row < STAND.rows; row++) {
      const near = row * STAND.tread;
      const halfDepth = (STAND_DEPTH - near) / 2;
      const y = (row + 0.5) * STAND.riser;
      const center = near + halfDepth;
      const stand = { restitution: 0.55 };
      colliders.push(
        box("stand", new Vector3(0, y, side * (STAND_FRONT.z + center)), new Vector3(STAND_FRONT.x - STAND.cornerInset, STAND.riser / 2, halfDepth), stand),
        box("stand", new Vector3(side * (STAND_FRONT.x + center), y, 0), new Vector3(halfDepth, STAND.riser / 2, STAND_FRONT.z - STAND.cornerInset), stand),
      );
    }

    for (const sideZ of [-1, 1]) {
      const depth = 4;
      const reach = PORTAL.setback / 2 + depth / Math.SQRT2;
      colliders.push(
        box(
          "stand",
          new Vector3(
            side * (STAND_FRONT.x - STAND.cornerInset + reach),
            STAND_HEIGHT / 2,
            sideZ * (STAND_FRONT.z - STAND.cornerInset + reach),
          ),
          new Vector3(PORTAL.diagonal / 2, STAND_HEIGHT / 2, depth),
          { yaw: (side * sideZ * Math.PI) / 4, restitution: 0.55 },
        ),
      );
    }
  }
  return colliders;
}

function antenna(z: number, getNetHeight: () => number): Collider {
  const from = new Vector3(0.02, 0, z);
  const to = new Vector3(0.02, 0, z);
  const shape = capsule("antenna", from, to, 0.012, { restitution: 0.25 });
  return {
    ...shape,
    distance(point, out) {
      from.y = getNetHeight() - NET.depth;
      to.y = getNetHeight() + NET.antennaAbove;
      return shape.distance(point, out);
    },
  };
}
