import type { SkillKey } from "../skills";

/** Nút chuột theo vai trò, không theo bên trái hay phải, vì người chơi có thể đảo nút. */
export type Button = "primary" | "secondary";

/** Mọi hành động gán được vào bàn phím, theo thứ tự hiện trong bảng cài đặt. */
export const ACTION_LABELS = {
  forward: "Tiến lên", back: "Lùi lại", left: "Sang trái", right: "Sang phải",
  sprint: "Chạy nước rút", jump: "Nhảy", crouch: "Hạ thấp người, kèm trái phải để lao",
  switchPlayer: "Đổi người", camera: "Đổi góc nhìn", pause: "Tạm dừng", mute: "Tắt, bật tiếng",
  skillQ: "Kỹ năng 1", skillE: "Kỹ năng 2", skillR: "Kỹ năng 3", skillT: "Kỹ năng 4", skillF: "Kỹ năng 5", skillG: "Kỹ năng 6",
} as const;
export type ActionId = keyof typeof ACTION_LABELS;

/** Dùng `KeyboardEvent.code` nên không phụ thuộc bộ gõ. Mỗi hành động có một phím chính và tối đa một phím phụ. */
export type Bindings = Record<ActionId, readonly string[]>;
export const DEFAULT_BINDINGS: Bindings = {
  forward: ["KeyW", "ArrowUp"], back: ["KeyS", "ArrowDown"], left: ["KeyA", "ArrowLeft"], right: ["KeyD", "ArrowRight"],
  sprint: ["ShiftLeft", "ShiftRight"], jump: ["Space"],
  // Trình duyệt giữ riêng Ctrl + Tab, và trên Windows, Linux cả Ctrl + W, Ctrl + T, nên cần thêm một phím thay thế.
  crouch: ["ControlLeft", "KeyX"],
  switchPlayer: ["Tab"], camera: ["KeyC"], pause: ["Escape", "KeyP"], mute: ["KeyM"],
  skillQ: ["KeyQ"], skillE: ["KeyE"], skillR: ["KeyR"], skillT: ["KeyT"], skillF: ["KeyF"], skillG: ["KeyG"],
};

/** Ô kỹ năng mang tên phím mặc định; người chơi đổi phím thì tên ô vẫn giữ nguyên. */
export const SKILL_ACTIONS: Record<SkillKey, ActionId> = {
  Space: "jump", Q: "skillQ", E: "skillE", R: "skillR", T: "skillT", F: "skillF", G: "skillG",
};

export type ControlSettings = {
  bindings: Bindings;
  /** Chuột phải ra đòn chính, chuột trái là đòn phụ. */
  isMouseSwapped: boolean;
  /** Vòng ngắm bám theo con trỏ nhanh tới đâu, 0,2–1; 1 là bám tức thì. */
  aimSpeed: number;
  /** Nhân với tốc độ xoay và phóng của camera, 0,25–2. */
  orbitSpeed: number;
  zoomSpeed: number;
  /** Âm lượng, 0–1. */
  volume: number;
  /** Tắt tiếng. Âm lượng vẫn được giữ, nên bật lại là về đúng mức cũ. */
  isMuted: boolean;
};
export const DEFAULT_CONTROL_SETTINGS: ControlSettings = {
  bindings: DEFAULT_BINDINGS, isMouseSwapped: false, aimSpeed: 1, orbitSpeed: 1, zoomSpeed: 1, volume: 0.6, isMuted: false,
};

/** Mức âm lượng thật sự phát ra, 0–1: đang tắt tiếng thì bằng 0. */
export const getLoudness = ({ volume, isMuted }: Pick<ControlSettings, "volume" | "isMuted">) => (isMuted ? 0 : volume);
