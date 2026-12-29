import type { NetHeight } from "@/features/arena/dimensions";
import type { Attributes } from "@/features/gameplay/attributes";
import { DEFAULT_STYLE, PLAYER_STYLES } from "@/features/gameplay/player-styles";
import { LEVEL_LABELS, type BotLevel } from "./bot-levels";
import { getRoles, ROLE_LABELS, TEAM_SIZES, type CourtRole, type TeamSize } from "./lineup";
import type { FormatId } from "./match-rules";
import type { PointReason } from "./rally-rules";

export type MatchMode = "solo" | "online" | "watch";

export type MatchSettings = {
  mode: MatchMode;
  size: TeamSize;
  format: FormatId;
  /** Trình độ của đội đối phương, và của đồng đội máy. */
  level: BotLevel;
  /** Trình độ của đội nhà khi chỉ xem máy đấu. */
  homeLevel: BotLevel;
  role: CourtRole | "auto";
  /** Chỉ số của người chơi. */
  attributes: Attributes;
  netHeight: NetHeight;
};

export const DEFAULT_SETTINGS: MatchSettings = {
  mode: "solo", size: 4, format: "single", level: "normal", homeLevel: "normal", role: "auto",
  attributes: PLAYER_STYLES[DEFAULT_STYLE].attributes, netHeight: "men",
};

export const TEAM_NAMES: Record<MatchMode, readonly [string, string]> = {
  solo: ["Đội mình", "Đội máy"],
  online: ["Đội mình", "Đối thủ"],
  watch: ["Đội xanh", "Đội đỏ"],
};

export const REASON_LABELS: Record<PointReason, string> = {
  kill: "Bóng chạm sàn đối phương",
  ace: "Phát bóng ăn điểm trực tiếp",
  block: "Chắn bóng ăn điểm",
  dropped: "Để bóng rơi trên sân mình",
  out: "Đánh bóng ra ngoài",
  double: "Một người chạm bóng hai lần",
  fourTouches: "Chạm bóng quá ba lần",
  underNet: "Bóng không qua khỏi lưới",
  outsideAntenna: "Bóng bay ngoài cọc giới hạn",
  serveFault: "Phát bóng hỏng",
  serveClock: "Quá giờ phát bóng",
};
/** Những lý do là lỗi của đội mất điểm, còn lại là pha ghi điểm của đội thắng. */
export const isFault = (reason: PointReason) => reason !== "kill" && reason !== "ace" && reason !== "block";

export const MODE_OPTIONS: { id: MatchMode; label: string }[] = [
  { id: "solo", label: "Đấu với máy" },
  { id: "online", label: "Đấu với bạn" },
  { id: "watch", label: "Xem máy đấu" },
];
export const SIZE_OPTIONS = TEAM_SIZES.map((id) => ({ id, label: `${id} người` }));
export const LEVEL_OPTIONS = (Object.keys(LEVEL_LABELS) as BotLevel[]).map((id) => ({ id, label: LEVEL_LABELS[id] }));
export const FORMAT_OPTIONS: { id: FormatId; label: string }[] = [
  { id: "quick", label: "7 điểm" },
  { id: "single", label: "15 điểm" },
  { id: "full", label: "25 điểm" },
  { id: "bestOf3", label: "Thắng 2 set" },
  { id: "bestOf5", label: "Thắng 3 set" },
];
export const NET_OPTIONS: { id: NetHeight; label: string }[] = [
  { id: "men", label: "Nam 2,43 m" },
  { id: "women", label: "Nữ 2,24 m" },
];
export const getRoleOptions = (size: TeamSize): { id: CourtRole | "auto"; label: string }[] => [
  { id: "auto", label: "Máy chọn" },
  ...getRoles(size).map((id) => ({ id, label: ROLE_LABELS[id] })),
];
