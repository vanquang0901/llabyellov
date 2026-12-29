import { MOUSE } from "three";
import type { Stage } from "@/features/arena/create-stage";
import type { Controllable, Stick } from "./controllable";
import { createKeyboard } from "./keyboard";
import { createMouse, smoothAim } from "./mouse";
import { controlSettings } from "./settings-store";

type Point = Controllable["aim"];
type Options = {
  /** Người đang được điều khiển, null khi chỉ xem. */
  getControl(): Controllable | null;
  isPaused(): boolean;
  /** Còn được ra lệnh cho người đó, ví dụ sai khi trận đã xong. Không truyền thì luôn được. */
  canPlay?(): boolean;
  /** Bọc quanh mỗi lệnh ra đòn, ví dụ để chạy tiếp khi đang tạm dừng. */
  act(run: () => void): void;
  onPause(): void;
  onCamera(): void;
  onSwitchPlayer?(): void;
  onDigit?(digit: string): void;
  /** Có gì đó vừa đổi và cần vẽ lại dù đồng hồ đang đứng. */
  onChange(): void;
};

/** Mỗi nấc lăn thêm bấy nhiêu xoáy. */
const SPIN_STEP = 0.2;

/** Nối bàn phím, chuột và camera của một sân vào người đang được điều khiển. */
export function createControls(container: HTMLElement, stage: Pick<Stage, "camera" | "controls">, options: Options) {
  const { getControl, isPaused, canPlay = () => true, act, onPause, onCamera, onSwitchPlayer, onDigit, onChange } = options;
  const { camera, controls } = stage;
  const getSettings = controlSettings.getSnapshot;

  // ───── Camera ─────

  controls.enablePan = false;
  // Vệt và bụi quay mặt về camera, nên xoay góc nhìn lúc tạm dừng cũng phải dựng lại chúng.
  controls.addEventListener("change", onChange);
  const applySettings = () => {
    const { orbitSpeed, zoomSpeed } = getSettings();
    controls.rotateSpeed = orbitSpeed;
    controls.zoomSpeed = zoomSpeed;
  };
  applySettings();
  const unsubscribe = controlSettings.subscribe(applySettings);
  const assignOrbit = ({ shiftKey, ctrlKey, metaKey }: PointerEvent) => {
    // OrbitControls đổi xoay thành kéo (và ngược lại) khi giữ Shift hay Ctrl, mà ở đây đó là phím chạy và phím hạ thấp người.
    const orbit = shiftKey || ctrlKey || metaKey ? MOUSE.PAN : MOUSE.ROTATE;
    const { isMouseSwapped } = getSettings();
    // Đang xem máy đấu thì không nút nào ra đòn, kéo nút nào cũng là xoay.
    const main = getControl() ? null : orbit;
    controls.mouseButtons = { LEFT: isMouseSwapped ? orbit : main, MIDDLE: orbit, RIGHT: isMouseSwapped ? main : orbit };
  };
  container.addEventListener("pointerdown", assignOrbit, { capture: true });

  /** Đổi hướng theo góc nhìn thành hướng trên sàn. Lưới chia đôi sân nên bám theo trục gần với hướng nhìn nhất. */
  const toCourt = (right: number, forward: number): Point => {
    const [dx, dz] = [controls.target.x - camera.position.x, controls.target.z - camera.position.z];
    const isAlongX = Math.abs(dx) >= Math.abs(dz);
    const [fx, fz] = isAlongX ? [Math.sign(dx), 0] : [0, Math.sign(dz)];
    return { x: fx * forward - fz * right, z: fz * forward + fx * right };
  };

  // ───── Người đang được điều khiển ─────

  let controlled: Controllable | null = null;
  /** Lấy người đang nhận lệnh và báo cho người đó biết ô kỹ năng đang giữ. Null khi chỉ xem hoặc hết được ra lệnh. */
  const sync = () => {
    const control = getControl();
    if (controlled && control !== controlled) {
      // Người vừa rời tay không còn nhận được lệnh nhả nút, nên phải thu tay lại ngay.
      controlled.key = null;
      controlled.cancelCharge();
    }
    controlled = control;
    if (!control) return null;
    if (!canPlay()) {
      // Hết được ra lệnh thì đòn đang lấy lực cũng bỏ, không để nó bung ra sau đó.
      control.key = null;
      if (control.charge) control.cancelCharge();
      return null;
    }
    const key = keyboard.getSkillKey(control.isHolding);
    if (key !== control.key) onChange();
    control.key = key;
    return control;
  };
  const command = (run: (control: Controllable) => void) => {
    const control = sync();
    if (control) act(() => run(control));
  };
  /** Sửa đòn đang lấy lực thì không cần chạy tiếp đồng hồ. */
  const adjust = (run: (control: Controllable) => void) => {
    const control = getControl();
    if (control) run(control);
    onChange();
  };

  const keyboard = createKeyboard({
    container,
    getBindings: () => getSettings().bindings,
    hasPlayer: () => getControl() !== null && canPlay(),
    isPlaying: () => getControl() !== null && canPlay() && !isPaused(),
    onJump() {
      command((control) => control.startJump());
      mouse.retryPress();
    },
    onDive: (side) => command((control) => control.dive(toCourt(side === "left" ? -1 : 1, 0))),
    onPause,
    onCamera,
    onMute: controlSettings.toggleMuted,
    onSwitchPlayer: onSwitchPlayer && (() => {
      onSwitchPlayer();
      sync();
    }),
    onDigit,
  });
  const mouse = createMouse(container, {
    isSwapped: () => getSettings().isMouseSwapped,
    hasSkill(button) {
      // Tạm dừng giữa lúc nhảy là để ngắm lại pha bóng, nên nút phụ vẫn phải xoay được góc nhìn.
      if (isPaused() && button === "secondary") return false;
      return (sync()?.getSkill(button) ?? null) !== null;
    },
    isCharging: () => (getControl()?.charge ?? null) !== null,
    onPress: (button) => command((control) => control.press(button)),
    onRelease(button) {
      // Phím kỹ năng vừa bấm sau khung hình gần nhất cũng phải kịp tính vào đòn này.
      const control = sync();
      // Thả nút lúc đang tạm dừng là để bấm vào bảng, nên bỏ đòn chứ không vung tay khi chạy tiếp.
      if (control && isPaused()) control.cancelCharge();
      else control?.release(button);
      onChange();
    },
    onCancel: () => adjust((control) => control.cancelCharge()),
    onSpin: (notches) => adjust((control) => control.adjustSpin(notches * SPIN_STEP)),
  });

  let aim: Point | null = null;
  return {
    /** Gọi ở mỗi khung hình, trước khi chạy các bước vật lý. */
    update(delta: number) {
      const control = sync();
      const target = mouse.getAim(camera);
      if (!control || !target || isPaused()) return;
      aim = aim ? smoothAim(aim, target, getSettings().aimSpeed, delta) : target;
      control.aim = aim;
    },
    getStick(): Stick {
      const { right, forward } = keyboard.getDirection();
      return { ...toCourt(right, forward), isSprinting: keyboard.isHeld("sprint"), isCrouching: keyboard.isHeld("crouch") };
    },
    dispose() {
      container.removeEventListener("pointerdown", assignOrbit, { capture: true });
      controls.removeEventListener("change", onChange);
      unsubscribe();
      keyboard.dispose();
      mouse.dispose();
    },
  };
}
