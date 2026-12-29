import { MathUtils, type Quaternion } from "three";
import { FIXED_STEP } from "@/features/ball/ball-simulation";
import type { ClipDef } from "@/features/player/clip-types";
import { SIDES, type BoneName } from "@/features/player/skeleton";
import { getSolver } from "./clip-library";
import { getSwingAmplitude } from "./power";

const { smoothstep } = MathUtils;

/**
 * Vung tay nhẹ hay mạnh theo lực. `contact` là lúc chạm bóng trong clip đang diễn; `weight` là phần
 * tay và thân bị kéo về tư thế chạm bóng, 0 là diễn đúng mẫu. Lực nhẹ thì lấy đà nông hơn và vung
 * theo ngắn hơn. Chân, chỗ đứng, thời điểm và tư thế đúng lúc chạm bóng không bao giờ đổi.
 */
export type Ease = { contact: number; weight: number };

export const TORSO_BONES = ["spine", "chest"] as const;
export const ARM_BONES = SIDES.flatMap((side) =>
  (["Shoulder", "UpperArm", "LowerArm", "Hand", "Fingers"] as const).map((part) => `${side}${part}` as BoneName),
);
export const SWING_BONES = [...TORSO_BONES, ...ARM_BONES];
export type SwingBone = (typeof SWING_BONES)[number];
/** Thân chỉ theo tay một phần, để người không cứng đờ. */
export const TORSO_SHARE = 0.7;

/**
 * Tính theo giây trong clip. Chỉ kéo trong đoạn lấy đà ngay trước lúc chạm (`windUp`: vào dần từ mốc
 * xa tới mốc gần), để mấy bước chạy đà của cú phát nhảy vẫn đánh tay như mẫu. Sát lúc chạm bóng
 * (`near`) thì trả dần về đúng mẫu. Sau khi chạm thì giữ nhẹ tay tới `hold` rồi buông dần, tới
 * `release` là hết để đoạn thu người và đứng dậy nối khớp.
 */
const EASE = { windUp: [0.6, 0.4], near: 0.05, hold: 0.12, release: 0.45 };

/** Cú vung với lực `power` đang ở `clipTime` thì tay và thân bị kéo về tư thế chạm bóng bao nhiêu. */
export function getEase(power: number, clipTime: number, contact: number): Ease {
  const after = clipTime - contact;
  // Trong vòng một bước vật lý quanh lúc chạm thì bằng 0 hẳn: tư thế chạm bóng luôn là của chính clip.
  const near = smoothstep(Math.abs(after), FIXED_STEP, EASE.near);
  const span = after > 0 ? 1 - smoothstep(after, EASE.hold, EASE.release) : 1 - smoothstep(-after, EASE.windUp[1], EASE.windUp[0]);
  return { contact, weight: (1 - getSwingAmplitude(power)) * near * span };
}

const contactPoses = new Map<ClipDef, Map<number, Record<BoneName, Quaternion>>>();

/** Giải một lần cho mỗi clip và thời điểm chạm; tra bằng chính đối tượng clip để mỗi khung hình không phải ghép chuỗi. */
function getContactPose(def: ClipDef, contact: number) {
  let byTime = contactPoses.get(def);
  if (!byTime) contactPoses.set(def, (byTime = new Map()));
  let pose = byTime.get(contact);
  if (!pose) byTime.set(contact, (pose = getSolver(def).solve(contact).locals));
  return pose;
}

/**
 * Kéo tay và thân về tư thế chạm bóng của clip `def`. `getBone` trả về góc xoay cục bộ của một khớp
 * để sửa tại chỗ, nhờ vậy phần hiển thị và bài kiểm thử dùng chung một phép tính.
 */
export function easeSwing(getBone: (name: SwingBone) => Quaternion, def: ClipDef, { contact, weight }: Ease) {
  if (weight <= 0) return;
  const pose = getContactPose(def, contact);
  for (let i = 0; i < TORSO_BONES.length; i++) getBone(TORSO_BONES[i]).slerp(pose[TORSO_BONES[i]], weight * TORSO_SHARE);
  for (let i = 0; i < ARM_BONES.length; i++) getBone(ARM_BONES[i]).slerp(pose[ARM_BONES[i]], weight);
}
