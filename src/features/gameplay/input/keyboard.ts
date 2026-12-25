import type { SkillKey } from "../skills";
import { SKILL_ACTIONS, type ActionId, type Bindings } from "./bindings";
import { findKeyOwner } from "./settings-store";

/** Gõ phím rồi mới bấm chuột vẫn tính là một tổ hợp trong khoảng này. */
export const COMBO_MS = 350;

type Handlers = {
  /** Vùng sân 3D. */
  container: HTMLElement;
  getBindings(): Bindings;
  /** Có người để điều khiển, dù trận đang chạy hay tạm dừng. */
  hasPlayer(): boolean;
  /** Có người để điều khiển và trận đang chạy. Chỉ lúc này mới giành Tab và các tổ hợp Ctrl của trình duyệt. */
  isPlaying(): boolean;
  onJump(): void;
  onDive(side: "left" | "right"): void;
  onPause(): void;
  onCamera(): void;
  /** Tắt, bật tiếng. Ăn cả lúc không ai đang chơi, như tạm dừng và đổi góc nhìn. */
  onMute?(): void;
  onSwitchPlayer?(): void;
  /** Phím số 0–9, kể cả bàn phím số. */
  onDigit?(digit: string): void;
};

const SKILL_KEYS = Object.keys(SKILL_ACTIONS) as SkillKey[];
const isControl = (code: string) => code.startsWith("Control");
const isInside = (target: EventTarget | null, selector: string) => target instanceof Element && target.closest(selector) !== null;
const FIELDS = "input, select, textarea, [contenteditable]:not([contenteditable=false])";
/** Thanh trượt và ô tích không gõ chữ được, nên chỉ giữ riêng mũi tên, Home, End, Page Up, Page Down và phím cách. */
const PICKER_TYPES = ["range", "checkbox", "radio"];
const PICKER_KEYS = /^(?:Space|Arrow\w+|Home|End|Page\w+)$/;
const isFormField = ({ target, code }: KeyboardEvent) => {
  const field = target instanceof Element ? target.closest(FIELDS) : null;
  if (!field) return false;
  return !PICKER_TYPES.includes(field.getAttribute("type")?.toLowerCase() ?? "") || PICKER_KEYS.test(code);
};
/** Phím cách, Enter và mũi tên vẫn thuộc về nút bấm hoặc đường dẫn đang được chọn. */
const isButtonKey = ({ target, code }: KeyboardEvent) =>
  /^(?:Space|Enter|NumpadEnter|Arrow\w+)$/.test(code) && isInside(target, "button, summary, a");

/** Bàn phím khi chơi, chạy hoàn toàn theo bảng phím. Dùng `code` nên không phụ thuộc bộ gõ tiếng Việt. */
export function createKeyboard({ container, getBindings, hasPlayer, isPlaying, onJump, onDive, onPause, onCamera, onMute, onSwitchPlayer, onDigit }: Handlers) {
  /** Các phím đang giữ, phím bấm sau cùng đứng cuối. */
  const held = new Set<string>();
  let tapped: { key: SkillKey; at: number } | null = null;

  const isHeld = (action: ActionId) => getBindings()[action].some((code) => held.has(code));
  const findSkillKey = (code: string) => SKILL_KEYS.find((key) => getBindings()[SKILL_ACTIONS[key]].includes(code));
  const releaseAll = () => {
    held.clear();
    tapped = null;
  };
  /** Windows không báo khi nhả một trong hai phím Shift, còn hộp thoại có thể nuốt mất lúc nhả Ctrl. */
  const dropLostModifiers = ({ shiftKey, ctrlKey }: KeyboardEvent) => {
    for (const code of held) {
      if ((code.startsWith("Shift") && !shiftKey) || (isControl(code) && !ctrlKey)) held.delete(code);
    }
  };
  const isOnCourt = (target: EventTarget | null) => target instanceof Element && container.contains(target);
  /** Ở bảng điều khiển, Tab vẫn phải chuyển được qua từng nút. */
  const canTakeTab = (target: EventTarget | null, action: ActionId | undefined) =>
    isPlaying() && (action !== "switchPlayer" || onSwitchPlayer !== undefined) && (target === document.body || isOnCourt(target));
  /** Không ai đang chơi thì mũi tên, phím cách… ở ngoài sân là để cuộn bảng đang mở; chỉ tạm dừng, đổi góc nhìn và tắt tiếng vẫn ăn. */
  const isLeftToPage = (target: EventTarget | null, action: ActionId) =>
    !isPlaying() && action !== "pause" && action !== "camera" && action !== "mute" && !isOnCourt(target) && (target !== document.body || !hasPlayer());

  const handleDown = (event: KeyboardEvent) => {
    const { code, target, repeat } = event;
    // Giữ Command thì macOS không báo lúc nhả các phím khác, nên coi như đã nhả hết.
    if (event.metaKey) return releaseAll();
    dropLostModifiers(event);
    if (event.altKey || isFormField(event) || isButtonKey(event)) return;
    if (event.ctrlKey && !isControl(code)) {
      // Ctrl đang là một phím chơi (mặc định là hạ thấp người) thì Ctrl + S, D, R, F… là lệnh chơi, không phải lệnh của trình duyệt.
      const control = Object.values(getBindings()).flat().find(isControl);
      if (!control || !isPlaying()) return;
      // Ctrl có thể đã được nhấn từ trước, lúc trang chưa nhận phím.
      if (![...held].some(isControl)) held.add(control);
    }

    const action = findKeyOwner(getBindings(), code);
    if (code === "Tab" && !canTakeTab(target, action)) return;
    if (!action) {
      const digit = /^(?:Digit|Numpad)(\d)$/.exec(code)?.[1];
      if (!digit || !onDigit) return;
      event.preventDefault();
      if (!repeat) onDigit(digit);
      return;
    }
    if (isLeftToPage(target, action)) return;
    event.preventDefault();
    if (repeat) {
      // Phím vẫn đang giữ sau khi rời cửa sổ rồi quay lại thì được tính tiếp, nhưng không phải là một lần bấm mới.
      held.add(code);
      return;
    }
    const wasCrouching = isHeld("crouch");
    held.delete(code);
    held.add(code);
    if (action === "jump") onJump();
    else if (action === "pause") onPause();
    else if (action === "camera") onCamera();
    else if (action === "mute") onMute?.();
    else if (action === "switchPlayer") onSwitchPlayer?.();
    else if (action === "left" || action === "right") {
      if (wasCrouching) onDive(action);
    } else if (action === "crouch" && !wasCrouching && isHeld("left") !== isHeld("right")) {
      onDive(isHeld("left") ? "left" : "right");
    }
  };
  const handleUp = (event: KeyboardEvent) => {
    const key = held.delete(event.code) && findSkillKey(event.code);
    if (key) tapped = { key, at: performance.now() };
    dropLostModifiers(event);
  };
  const releaseWhenHidden = () => {
    if (document.hidden) releaseAll();
  };

  window.addEventListener("keydown", handleDown);
  window.addEventListener("keyup", handleUp);
  window.addEventListener("blur", releaseAll);
  document.addEventListener("visibilitychange", releaseWhenHidden);

  return {
    isHeld,
    /** Hướng đi theo góc nhìn, mỗi trục là -1, 0 hoặc 1. */
    getDirection: () => ({
      right: Number(isHeld("right")) - Number(isHeld("left")),
      forward: Number(isHeld("forward")) - Number(isHeld("back")),
    }),
    /** Ô kỹ năng đang giữ, hoặc vừa nhả. Phím nhảy chỉ là tổ hợp khi cầm bóng. */
    getSkillKey(isSpaceSkill: boolean): SkillKey | null {
      const isCombo = (key: SkillKey | undefined) => key !== undefined && (isSpaceSkill || key !== "Space");
      const active = [...held].map(findSkillKey).filter(isCombo).at(-1);
      if (active) return active;
      return tapped && isCombo(tapped.key) && performance.now() - tapped.at < COMBO_MS ? tapped.key : null;
    },
    dispose() {
      window.removeEventListener("keydown", handleDown);
      window.removeEventListener("keyup", handleUp);
      window.removeEventListener("blur", releaseAll);
      document.removeEventListener("visibilitychange", releaseWhenHidden);
    },
  };
}
