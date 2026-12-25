import { MathUtils, Matrix4, Vector3, type Bone } from "three";
import { HAIR_REST, type HairBoneName } from "./skeleton";

/** Tóc lắc quanh dáng gốc với tần số riêng (rad/s) và độ tắt dần này. */
const STIFFNESS = 17;
const DAMPING = 0.42;
/** Ngọn tóc không lệch khỏi dáng gốc quá góc này, nên không bao giờ lật ngược hay xuyên qua đầu. */
const MAX_ANGLE = MathUtils.degToRad(40);
/** Đầu nghiêng thì tóc rủ theo trọng lực chừng này. */
const DROOP = 0.45;
/** Phần quán tính mà tóc giữ lại khi đầu đổi vận tốc; 1 là sợi dây thả lỏng, 0 là tóc cứng. */
const INERTIA = 0.3;
/** Đổi vận tốc quá mức này (m/s) trong một khung hình là giật do sửa vị trí, không phải gia tốc thật. */
const MAX_KICK = 6;
/** Khung hình dài hơn mức này, hoặc gốc tóc đi nhanh hơn mức này (m/s), là nhân vật bị dời chỗ: tóc về ngay dáng gốc. */
const MAX_STEP = 0.1;
const MAX_SPEED = 25;

const DOWN = new Vector3(0, -1, 0);
const [anchor, moved, rest, goal, offset, direction, sideways, headDown] = Array.from({ length: 8 }, () => new Vector3());
const inverse = new Matrix4();

/**
 * Chuyển động phụ của tóc: mỗi xương tóc là một con lắc lò xo tắt dần gắn vào
 * gốc tóc. Ngọn tóc đi cùng gốc, chỉ khi gốc đổi vận tốc (xuất phát, hãm, bật
 * nhảy) hoặc đầu xoay thì nó mới trễ lại; chạy đều thì tóc nằm yên ở dáng gốc.
 * Bước tích phân dùng nghiệm chính xác của dao động tắt dần nên ổn định ở mọi
 * tốc độ khung hình.
 */
export function createHairSpring(bones: Record<HairBoneName, Bone>, names: HairBoneName[]) {
  // Xương cha luôn đứng trước xương con, nên ma trận của cha đã mới khi tới lượt con.
  const strands = names.map((name) => {
    const tip = new Vector3(...HAIR_REST[name][2]);
    return { bone: bones[name], length: tip.length(), rest: tip.clone().normalize(), anchor: new Vector3(), speed: new Vector3(), tip: new Vector3(), velocity: new Vector3(), isSettled: false };
  });
  const head = bones.hairFringe.parent!;

  return {
    update(delta: number) {
      if (strands.length === 0) return;
      head.updateWorldMatrix(true, false);
      headDown.copy(DOWN).transformDirection(head.matrixWorld);
      const canSwing = delta > 0 && delta < MAX_STEP;

      const damped = Math.sqrt(1 - DAMPING ** 2) * STIFFNESS;
      const decay = Math.exp(-DAMPING * STIFFNESS * delta);
      const cos = Math.cos(damped * delta);
      const sin = Math.sin(damped * delta) / damped;
      const keep = decay * (cos + DAMPING * STIFFNESS * sin);
      const carry = decay * sin;
      const pull = -decay * STIFFNESS ** 2 * sin;
      const slow = decay * (cos - DAMPING * STIFFNESS * sin);

      // Vòng lặp theo chỉ số: hàm này chạy mỗi khung hình cho từng người nên không tạo bộ lặp hay mảng tạm.
      for (let i = 0; i < strands.length; i++) {
        const strand = strands[i];
        const { bone, tip, velocity } = strand;
        const parent = bone.parent!;
        anchor.copy(bone.position).applyMatrix4(parent.matrixWorld);
        rest.copy(strand.rest).transformDirection(parent.matrixWorld);
        // Dáng gốc đã tính sẵn trọng lực lúc đứng thẳng; chỉ phần đầu nghiêng đi mới kéo tóc rủ thêm.
        goal.copy(rest).addScaledVector(DOWN, DROOP).addScaledVector(headDown, -DROOP).normalize().multiplyScalar(strand.length).add(anchor);

        moved.subVectors(anchor, strand.anchor);
        strand.anchor.copy(anchor);
        // Dời chỗ đo bằng quãng đường của gốc tóc, không bằng độ lệch của ngọn: tóc đang lệch nhiều vẫn là tóc đang đung đưa.
        if (!strand.isSettled || !canSwing || moved.length() > MAX_SPEED * delta) {
          strand.isSettled = true;
          tip.copy(goal);
          velocity.set(0, 0, 0);
        } else {
          // Ngọn đi cùng gốc; phần vận tốc gốc vừa đổi đẩy ngọn về phía ngược lại.
          moved.divideScalar(delta);
          velocity.addScaledVector(offset.subVectors(strand.speed, moved).clampLength(0, MAX_KICK), INERTIA);
          strand.speed.copy(moved);
          offset.subVectors(tip, goal).addScaledVector(moved, delta);
          tip.copy(goal).addScaledVector(offset, keep).addScaledVector(velocity, carry);
          velocity.multiplyScalar(slow).addScaledVector(offset, pull);
        }

        direction.subVectors(tip, anchor).normalize();
        const angle = rest.angleTo(direction);
        if (angle > MAX_ANGLE) {
          sideways.copy(direction).addScaledVector(rest, -direction.dot(rest)).normalize();
          direction.copy(rest).multiplyScalar(Math.cos(MAX_ANGLE)).addScaledVector(sideways, Math.sin(MAX_ANGLE));
        }
        tip.copy(anchor).addScaledVector(direction, strand.length);

        direction.transformDirection(inverse.copy(parent.matrixWorld).invert());
        bone.quaternion.setFromUnitVectors(strand.rest, direction);
        bone.updateMatrix();
        bone.matrixWorld.multiplyMatrices(parent.matrixWorld, bone.matrix);
      }
    },
  };
}
