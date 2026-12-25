import type { ClipDef, ClipGroup, Role } from "../clip-types";
import { ATTACK_CLIPS } from "./attack";
import { BLOCKING_CLIPS } from "./blocking";
import { COMMON_CLIPS, GET_UP_FROM_SEAT, LOCOMOTION_CLIPS, SHUFFLE_RIGHT } from "./common";
import { RECEIVE_CLIPS } from "./receive";
import { SERVING_CLIPS } from "./serving";
import { SETTING_CLIPS } from "./setting";
import { ROTATION_CLIPS, SPECIAL_CLIPS } from "./special";

export const GROUP_LABELS: Record<ClipGroup, string> = {
  common: "Hành động chung",
  attack: "Tấn công",
  set: "Chuyền bóng",
  receive: "Phòng thủ",
  block: "Chắn bóng",
  serve: "Phát bóng",
  special: "Đặc biệt, tương tác",
};

export const ROLE_LABELS: Record<Role, string> = {
  setter: "Chuyền hai",
  outside: "Chủ công",
  middle: "Phụ công",
  opposite: "Đối chuyền",
  libero: "Libero",
};

/** 87 động tác theo tài liệu, giữ nguyên mã và thứ tự. */
export const CLIPS: ClipDef[] = [
  ...COMMON_CLIPS, ...ATTACK_CLIPS, ...SETTING_CLIPS, ...RECEIVE_CLIPS, ...BLOCKING_CLIPS, ...SERVING_CLIPS, ...SPECIAL_CLIPS,
];

/** Clip phụ trợ, không có trong tài liệu nên không hiện trên danh sách. */
export const HELPER_CLIPS: ClipDef[] = [GET_UP_FROM_SEAT, SHUFFLE_RIGHT, ...LOCOMOTION_CLIPS, ...ROTATION_CLIPS];

const BY_ID = new Map([...CLIPS, ...HELPER_CLIPS].map((def) => [def.id, def]));

export function getClip(id: string): ClipDef {
  const def = BY_ID.get(id);
  if (!def) throw new Error(`Không có động tác ${id}`);
  return def;
}
