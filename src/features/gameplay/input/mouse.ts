import { Raycaster, Vector2, type Camera } from "three";
import type { Button } from "./bindings";
import { COMBO_MS } from "./keyboard";

type Point = { x: number; z: number };
type Handlers = {
  isSwapped(): boolean;
  /** Nút này đang ứng với một đòn; không thì nút phụ để xoay góc nhìn. */
  hasSkill(button: Button): boolean;
  isCharging(): boolean;
  onPress(button: Button): void;
  onRelease(button: Button): void;
  /** Bấm nút phụ trong lúc nút chính đang lấy lực, hoặc rời cửa sổ giữa lúc giữ nút. */
  onCancel(): void;
  /** Lăn chuột lúc đang lấy lực, tính theo nấc, dương là lăn lên. */
  onSpin(notches: number): void;
};

const FAR_AIM = 24;
/** Bit của từng nút trong `event.buttons`, xếp theo `event.button`. */
const BUTTON_BITS = [1, 4, 2];
/** Một nấc lăn dài chừng này điểm ảnh, và một đơn vị của mỗi `deltaMode` (điểm ảnh, dòng, trang) dài bao nhiêu. */
const NOTCH = 100;
const WHEEL_UNITS = [1, NOTCH / 3, NOTCH];
/** Hai lần lăn cách nhau quá khoảng này là hai cú lăn khác nhau. */
const SCROLL_GAP_MS = 150;
/** Vòng ngắm trễ sau con trỏ nhiều nhất bao lâu, giây. */
const MAX_AIM_LAG = 0.25;

/** Kéo điểm ngắm về phía con trỏ. Tính theo thời gian thật nên máy nhanh hay chậm đều trôi như nhau. */
export function smoothAim(from: Point, to: Point, aimSpeed: number, delta: number): Point {
  const lag = (1 - aimSpeed) * MAX_AIM_LAG;
  const step = lag > 0 ? 1 - Math.exp(-delta / lag) : 1;
  return { x: from.x + (to.x - from.x) * step, z: from.z + (to.z - from.z) * step };
}

/** Chuột trên sân: rê để chọn chỗ ngắm, giữ và thả để lấy lực rồi chạm bóng. */
export function createMouse(container: HTMLElement, { isSwapped, hasSkill, isCharging, onPress, onRelease, onCancel, onSpin }: Handlers) {
  const pointer = new Vector2();
  const raycaster = new Raycaster();
  const pressed = new Map<number, Button>();
  const scroll = { at: -Infinity, direction: 0, rest: 0, isSpin: false };
  let hasPointer = false;
  let isTouch = false;
  /** Lần bấm đã để lọt cho OrbitControls, tức là góc nhìn đang được xoay. */
  let orbit: PointerEvent | null = null;
  let hasStartedOnCourt = false;
  /** Nút vừa bấm mà chưa ứng với kỹ năng nào, có thể sắp thành tổ hợp với phím nhảy. */
  let unused: { id: number; button: Button; at: number } | null = null;

  const getButton = ({ button }: MouseEvent): Button | null => {
    if (button !== 0 && button !== 2) return null;
    return (button === 0) === isSwapped() ? "secondary" : "primary";
  };
  /** Menu chuột phải hay hộp thoại có thể nuốt mất sự kiện nhả nút. */
  const releaseLost = ({ buttons }: MouseEvent) => {
    for (const [id, button] of pressed) {
      if (buttons & BUTTON_BITS[id]) continue;
      pressed.delete(id);
      onRelease(button);
    }
  };
  const isOnCourt = ({ target }: Event) => target instanceof Node && container.contains(target);
  const track = (event: MouseEvent) => {
    // Con trỏ ghé qua bảng điều khiển thì giữ nguyên chỗ ngắm cũ trên sân.
    if (!isOnCourt(event) && pressed.size === 0) return;
    const { left, top, width, height } = container.getBoundingClientRect();
    pointer.set(((event.clientX - left) / width) * 2 - 1, 1 - ((event.clientY - top) / height) * 2);
    hasPointer = true;
  };
  // Chạy trước OrbitControls: bấm để ra đòn thì góc nhìn phải đứng yên.
  const shieldCamera = (event: PointerEvent) => {
    isTouch = event.pointerType === "touch";
    const button = getButton(event);
    const isShielded = !isTouch && button !== null && hasSkill(button);
    if (isShielded) event.stopPropagation();
    orbit = isShielded ? null : event;
  };
  /** Ra đòn khi đang xoay góc nhìn thì ngừng xoay, để rê chuột chỉ còn là ngắm. */
  const stopOrbit = () => {
    orbit?.target?.dispatchEvent(new PointerEvent("pointerup", { pointerId: orbit.pointerId, bubbles: true }));
    orbit = null;
  };
  const press = (id: number, button: Button) => {
    stopOrbit();
    pressed.set(id, button);
    onPress(button);
  };
  // Dùng mousedown vì pointerdown không báo khi bấm thêm nút thứ hai.
  const handleDown = (event: MouseEvent) => {
    const button = getButton(event);
    // Chạm màn hình cũng sinh ra mousedown giả, nhưng ngón tay chỉ để xoay góc nhìn.
    if (!button || isTouch) return;
    if (button === "secondary" && isCharging() && [...pressed.values()].includes("primary")) {
      pressed.clear();
      onCancel();
    } else if (hasSkill(button)) {
      track(event);
      press(event.button, button);
    } else unused = { id: event.button, button, at: performance.now() };
  };
  const handleUp = ({ button: id }: MouseEvent) => {
    if (unused?.id === id) unused = null;
    const button = pressed.get(id);
    pressed.delete(id);
    if (button) onRelease(button);
  };
  /** Rời cửa sổ thì nút chưa hề được thả, nên bỏ đòn đang lấy lực chứ không vung tay lúc người chơi không nhìn. */
  const cancelAll = () => {
    unused = null;
    if (pressed.size === 0) return;
    pressed.clear();
    onCancel();
  };
  const noteStart = (event: MouseEvent) => {
    hasStartedOnCourt = isOnCourt(event);
  };
  // macOS mở menu ngay khi bấm Ctrl + chuột; Windows mở lúc nhả nút, khi con trỏ có thể đã rê sang bảng điều khiển.
  const blockMenu = (event: MouseEvent) => {
    if (hasStartedOnCourt) event.preventDefault();
  };
  const handleMove = (event: MouseEvent) => {
    releaseLost(event);
    track(event);
  };

  /** Cú lăn mới luôn được tính ngay một nấc; lăn tiếp thì đủ một quãng mới thêm nấc nữa, nên bàn di không nhảy vọt. */
  const countNotches = (amount: number, isContinued: boolean) => {
    const direction = Math.sign(amount);
    const isNew = !isContinued || direction !== scroll.direction;
    const total = isNew ? Math.abs(amount) : scroll.rest + Math.abs(amount);
    const notches = Math.max(isNew ? 1 : 0, Math.floor(total / NOTCH));
    Object.assign(scroll, { direction, rest: total - notches * NOTCH });
    return -direction * notches;
  };
  const handleWheel = (event: WheelEvent) => {
    // Ctrl ở đây là phím hạ thấp người, không phải để phóng to cả trang.
    if (event.ctrlKey) event.preventDefault();
    const now = performance.now();
    const isContinued = scroll.isSpin && now - scroll.at < SCROLL_GAP_MS;
    const canSpin = isCharging();
    // Bàn di còn trôi theo đà sau khi đã thả nút; phần đà đó không được làm góc nhìn phóng theo.
    Object.assign(scroll, { at: now, isSpin: canSpin || isContinued });
    if (!scroll.isSpin) return;
    event.preventDefault();
    event.stopPropagation();
    // Giữ Shift thì trình duyệt đổi lăn dọc thành lăn ngang.
    const amount = (event.deltaY || event.deltaX) * WHEEL_UNITS[event.deltaMode];
    if (!canSpin || amount === 0) return;
    const notches = countNotches(amount, isContinued);
    if (notches !== 0) onSpin(notches);
  };

  container.addEventListener("pointerdown", shieldCamera, { capture: true });
  container.addEventListener("mousedown", handleDown);
  container.addEventListener("wheel", handleWheel, { capture: true, passive: false });
  window.addEventListener("mousedown", noteStart, { capture: true });
  window.addEventListener("contextmenu", blockMenu);
  window.addEventListener("mousemove", handleMove);
  window.addEventListener("mouseup", handleUp);
  window.addEventListener("blur", cancelAll);

  return {
    /** Vừa nhảy xong: nút bấm trước phím nhảy một nhịp giờ mới thành kỹ năng. */
    retryPress() {
      if (unused && performance.now() - unused.at < COMBO_MS && hasSkill(unused.button)) press(unused.id, unused.button);
      unused = null;
    },
    /** Điểm trên sàn dưới con trỏ. Trỏ lên trời thì lấy một điểm thật xa cùng hướng. */
    getAim(camera: Camera): Point | null {
      if (!hasPointer) return null;
      raycaster.setFromCamera(pointer, camera);
      const { origin, direction } = raycaster.ray;
      const flat = Math.hypot(direction.x, direction.z);
      if (flat < 1e-4) return { x: origin.x, z: origin.z };
      const distance = direction.y < 0 ? Math.min(FAR_AIM / flat, -origin.y / direction.y) : FAR_AIM / flat;
      return { x: origin.x + direction.x * distance, z: origin.z + direction.z * distance };
    },
    dispose() {
      container.removeEventListener("pointerdown", shieldCamera, { capture: true });
      container.removeEventListener("mousedown", handleDown);
      container.removeEventListener("wheel", handleWheel, { capture: true });
      window.removeEventListener("mousedown", noteStart, { capture: true });
      window.removeEventListener("contextmenu", blockMenu);
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("mouseup", handleUp);
      window.removeEventListener("blur", cancelAll);
    },
  };
}
