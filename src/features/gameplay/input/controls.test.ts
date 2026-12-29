import { MOUSE, PerspectiveCamera, Vector3 } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Stage } from "@/features/arena/create-stage";
import type { Skill, SkillKey } from "../skills";
import { DEFAULT_BINDINGS, DEFAULT_CONTROL_SETTINGS, type Button } from "./bindings";
import type { Controllable } from "./controllable";
import { createControls } from "./create-controls";
import { smoothAim } from "./mouse";
import { controlSettings, rebind } from "./settings-store";

type Listener = (event: object) => void;

/** Đủ những gì lớp nhập liệu cần ở một phần tử: đăng ký nghe, hỏi phần tử cha, đo khung. */
class FakeElement {
  private readonly listeners: { type: string; listener: Listener; capture: boolean }[] = [];
  constructor(private readonly tag: string, readonly parent: FakeElement | null = null, private readonly type: string | null = null) {}

  addEventListener(type: string, listener: Listener, options?: { capture?: boolean }) {
    this.listeners.push({ type, listener, capture: options?.capture ?? false });
  }
  removeEventListener(type: string, listener: Listener, options?: { capture?: boolean }) {
    const index = this.listeners.findIndex((entry) => entry.type === type && entry.listener === listener && entry.capture === (options?.capture ?? false));
    if (index >= 0) this.listeners.splice(index, 1);
  }
  get listenerCount() {
    return this.listeners.length;
  }
  run(event: FakeEvent, capture: boolean) {
    for (const entry of [...this.listeners]) if (entry.type === event.type && entry.capture === capture) entry.listener(event);
  }
  contains(other: FakeElement | null): boolean {
    return other !== null && (other === this || this.contains(other.parent));
  }
  closest(selector: string): FakeElement | null {
    return selector.split(", ").some((part) => part.startsWith(this.tag)) ? this : (this.parent?.closest(selector) ?? null);
  }
  getAttribute = (name: string) => (name === "type" ? this.type : null);
  getBoundingClientRect = () => ({ left: 0, top: 0, width: 200, height: 100 });
  /** Từ phần tử này lên tới cửa sổ. */
  getPath(): FakeElement[] {
    return [this, ...(this.parent?.getPath() ?? [])];
  }
  dispatchEvent(event: FakeEvent) {
    event.target = this;
    const path = this.getPath();
    for (const node of path.toReversed()) if (!event.isStopped) node.run(event, true);
    for (const node of path) if (!event.isStopped) node.run(event, false);
    return !event.defaultPrevented;
  }
}

class FakeEvent {
  target: FakeElement | null = null;
  isStopped = false;
  defaultPrevented = false;
  [key: string]: unknown;
  constructor(readonly type: string, init: object = {}) {
    Object.assign(this, init);
  }
  stopPropagation() {
    this.isStopped = true;
  }
  preventDefault() {
    this.defaultPrevented = true;
  }
}

class FakeControl implements Controllable {
  aim = { x: 0, z: 0 };
  key: SkillKey | null = null;
  charge: { power: number } | null = null;
  isHolding = false;
  isAirborne = false;
  readonly calls: string[] = [];

  /** Nút phụ chỉ có đòn khi đang nhảy hoặc khi giữ thêm phím, như bảng kỹ năng thật. */
  getSkill(button: Button) {
    return button === "primary" || this.isAirborne || this.key ? ({} as Skill) : null;
  }
  press(button: Button) {
    this.calls.push(`press ${button}${this.key ? ` ${this.key}` : ""}`);
    this.charge ??= { power: 0 };
  }
  release(button: Button) {
    this.calls.push(`release ${button}${this.key ? ` ${this.key}` : ""}`);
    this.charge = null;
  }
  startJump() {
    this.calls.push("jump");
    if (!this.isHolding) this.isAirborne = true;
  }
  dive({ x, z }: { x: number; z: number }) {
    this.calls.push(`dive ${x + 0},${z + 0}`);
  }
  adjustSpin(step: number) {
    this.calls.push(`spin ${step.toFixed(1)}`);
  }
  cancelCharge() {
    this.calls.push("cancel");
    this.charge = null;
  }
}

const BITS = [1, 4, 2];

function createRig() {
  const window = new FakeElement("window");
  const document = new FakeElement("document", window);
  const body = new FakeElement("body", document);
  const court = new FakeElement("div", body);
  const canvas = new FakeElement("canvas", court);
  const panel = new FakeElement("aside", body);
  const elements = {
    window, body, court, canvas, button: new FakeElement("button", panel), field: new FakeElement("input", panel),
    /** Một đoạn chữ trong bảng, không bấm được, chỉ để cuộn. */
    text: new FakeElement("p", panel),
    slider: new FakeElement("input", panel, "range"), checkbox: new FakeElement("input", panel, "checkbox"),
  };
  const page = Object.assign(document, { body, hidden: false });
  vi.stubGlobal("window", window);
  vi.stubGlobal("document", page);
  vi.stubGlobal("Element", FakeElement);
  vi.stubGlobal("Node", FakeElement);
  vi.stubGlobal("PointerEvent", FakeEvent);

  // Camera đứng sau cuối sân, nhìn về phía x âm: tiến lên là -x, sang phải là -z.
  const camera = new PerspectiveCamera(50, 2, 0.1, 100);
  camera.position.set(14, 6, 0);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const orbit = new FakeElement("orbit");
  const controls = Object.assign(orbit, { target: new Vector3(), mouseButtons: {}, enablePan: true, rotateSpeed: 0, zoomSpeed: 0 });
  /** Những lần bấm mà camera nhận được. */
  const cameraEvents: string[] = [];
  for (const type of ["pointerdown", "pointerup", "wheel"]) canvas.addEventListener(type, () => cameraEvents.push(type));

  const state = { control: new FakeControl() as FakeControl | null, isPaused: false, canPlay: true };
  const owner = { onPause: vi.fn(), onCamera: vi.fn(), onSwitchPlayer: vi.fn(), onDigit: vi.fn(), onChange: vi.fn() };
  const input = createControls(court as unknown as HTMLElement, { camera, controls } as unknown as Stage, {
    ...owner,
    getControl: () => state.control,
    isPaused: () => state.isPaused,
    canPlay: () => state.canPlay,
    act: (run) => run(),
  });

  const modifiers = { shiftKey: false, ctrlKey: false, metaKey: false, altKey: false };
  let buttons = 0;
  const emit = (target: FakeElement, type: string, init: object = {}) => {
    const event = new FakeEvent(type, { ...modifiers, ...init });
    target.dispatchEvent(event);
    return event;
  };
  const setModifier = (code: string, isDown: boolean) => {
    if (code.startsWith("Shift")) modifiers.shiftKey = isDown;
    if (code.startsWith("Control")) modifiers.ctrlKey = isDown;
    if (code.startsWith("Meta")) modifiers.metaKey = isDown;
    if (code.startsWith("Alt")) modifiers.altKey = isDown;
  };
  return {
    ...elements, page, state, owner, input, controls, camera, cameraEvents, emit,
    get calls() {
      return state.control?.calls ?? [];
    },
    down(code: string, { target = court, repeat = false } = {}) {
      setModifier(code, true);
      return emit(target, "keydown", { code, repeat });
    },
    up(code: string, target = court) {
      setModifier(code, false);
      return emit(target, "keyup", { code });
    },
    /** Chỉ nút đầu tiên mới sinh ra pointerdown, đúng như trình duyệt. */
    press(button: number, init: object = {}) {
      const position = { button, clientX: 100, clientY: 50, ...init };
      if (buttons === 0) emit(canvas, "pointerdown", { pointerType: "mouse", pointerId: 1, ...position });
      buttons |= BITS[button];
      return emit(canvas, "mousedown", { ...position, buttons });
    },
    release(button: number) {
      buttons &= ~BITS[button];
      emit(canvas, "mouseup", { button, buttons });
    },
    /** Nhả nút ở chỗ trang web không nhận được sự kiện. */
    loseRelease(button: number) {
      buttons &= ~BITS[button];
    },
    move: (clientX: number, clientY: number, target = canvas) => emit(target, "mousemove", { clientX, clientY, buttons }),
    wheel: (deltaY: number, init: object = {}) => emit(canvas, "wheel", { deltaY, deltaX: 0, deltaMode: 0, ...init }),
  };
}

let rig: ReturnType<typeof createRig>;
beforeEach(() => {
  vi.useFakeTimers();
  controlSettings.update(DEFAULT_CONTROL_SETTINGS);
  rig = createRig();
});
afterEach(() => {
  rig.input.dispose();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("bàn phím: di chuyển và tư thế", () => {
  it("hướng đi bám theo góc nhìn, hai phím ngược nhau thì đứng yên", () => {
    rig.down("KeyW");
    expect(rig.input.getStick()).toMatchObject({ x: -1, isSprinting: false });
    rig.down("KeyD");
    rig.down("ShiftLeft");
    expect(rig.input.getStick()).toMatchObject({ x: -1, z: -1, isSprinting: true });
    rig.down("KeyS");
    expect(Math.abs(rig.input.getStick().x)).toBe(0);
  });

  it("hành động có hai phím chỉ thôi khi nhả cả hai", () => {
    rig.down("KeyW");
    rig.down("ArrowUp");
    rig.up("KeyW");
    expect(rig.input.getStick().x).toBe(-1);
    rig.up("ArrowUp");
    expect(Math.abs(rig.input.getStick().x)).toBe(0);
  });

  it("chạy theo bảng phím người chơi đã đổi, có hiệu lực ngay", () => {
    controlSettings.update({ bindings: { ...DEFAULT_BINDINGS, jump: ["KeyZ"] } });
    rig.down("Space");
    expect(rig.calls).toEqual([]);
    rig.down("KeyZ");
    rig.down("KeyZ", { repeat: true });
    expect(rig.calls).toEqual(["jump"]);
  });
});

describe("bàn phím: lao người", () => {
  it("đang hạ thấp mà bấm trái phải thì lao đúng một lần, giữ phím không lao tiếp", () => {
    rig.down("ControlLeft");
    rig.down("KeyA");
    rig.down("KeyA", { repeat: true });
    rig.up("KeyA");
    rig.down("KeyD");
    expect(rig.calls).toEqual(["dive 0,1", "dive 0,-1"]);
  });

  it("đang chạy ngang mà hạ thấp thì cũng lao một lần", () => {
    rig.down("KeyA");
    rig.down("KeyX");
    rig.down("KeyX", { repeat: true });
    rig.down("ControlLeft");
    expect(rig.calls).toEqual(["dive 0,1"]);
  });

  it("Ctrl được giữ từ lúc trang chưa nhận phím vẫn tính là đang hạ thấp, nhả ra là thôi", () => {
    rig.emit(rig.court, "keydown", { code: "KeyD", ctrlKey: true });
    expect(rig.calls).toEqual(["dive 0,-1"]);
    expect(rig.input.getStick().isCrouching).toBe(true);
    rig.up("ControlLeft");
    expect(rig.input.getStick().isCrouching).toBe(false);
  });

  it("giữ cả hai phía rồi hạ thấp thì không biết lao hướng nào nên đứng yên", () => {
    rig.down("KeyA");
    rig.down("KeyD");
    rig.down("KeyX");
    expect(rig.calls).toEqual([]);
  });
});

describe("bàn phím: ô kỹ năng", () => {
  const getKey = () => {
    rig.input.update(0);
    return rig.state.control?.key;
  };

  it("phím bấm sau cùng thắng, nhả ra thì quay về phím còn giữ", () => {
    rig.down("KeyQ");
    rig.down("KeyF");
    expect(getKey()).toBe("F");
    rig.up("KeyF");
    expect(getKey()).toBe("Q");
  });

  it("gõ nhanh rồi mới bấm chuột vẫn thành tổ hợp trong 350 ms", () => {
    rig.down("KeyE");
    vi.advanceTimersByTime(500);
    rig.up("KeyE");
    vi.advanceTimersByTime(300);
    rig.press(0);
    expect(rig.calls).toEqual(["press primary E"]);
    vi.advanceTimersByTime(100);
    expect(getKey()).toBeNull();
  });

  it("phím nhảy chỉ là tổ hợp khi cầm bóng, và vẫn gọi lệnh nhảy", () => {
    rig.down("Space");
    expect(getKey()).toBeNull();
    if (rig.state.control) rig.state.control.isHolding = true;
    expect(getKey()).toBe("Space");
    expect(rig.calls).toEqual(["jump"]);
  });
});

describe("bàn phím: không giành phím của trình duyệt", () => {
  it("giữ Ctrl để hạ thấp thì các phím chơi vẫn ăn và không mở lệnh của trình duyệt", () => {
    rig.down("ControlLeft");
    for (const code of ["KeyA", "KeyD", "KeyS", "KeyQ", "KeyE", "KeyR", "KeyF", "KeyG", "Space", "Digit1"]) {
      expect(rig.down(code).defaultPrevented, code).toBe(true);
    }
    expect(rig.down("KeyD", { repeat: true }).defaultPrevented).toBe(true);
    expect(rig.owner.onDigit).toHaveBeenCalledWith("1");
    expect(rig.calls).toContain("jump");
    // Phím không dùng trong trò chơi thì vẫn là lệnh của trình duyệt.
    expect(rig.down("KeyL").defaultPrevented).toBe(false);
  });

  it("Ctrl gán cho hành động khác, ví dụ chạy nước rút, thì giữ Ctrl vẫn bấm được các phím chơi", () => {
    controlSettings.update({ bindings: rebind(DEFAULT_BINDINGS, "sprint", 0, "ControlLeft") });
    rig.down("ControlLeft");
    expect(rig.down("KeyA").defaultPrevented).toBe(true);
    expect(rig.input.getStick()).toMatchObject({ z: 1, isSprinting: true, isCrouching: false });
    expect(rig.down("Space").defaultPrevented).toBe(true);
    expect(rig.calls).toEqual(["jump"]);
    rig.up("ControlLeft");
    // Ctrl được giữ từ lúc trang chưa nhận phím cũng tính cho đúng hành động đang dùng nó.
    rig.emit(rig.court, "keydown", { code: "KeyW", ctrlKey: true });
    expect(rig.input.getStick()).toMatchObject({ isSprinting: true, isCrouching: false });
  });

  it("trả Ctrl + phím cho trình duyệt khi không hành động nào dùng Ctrl, khi tạm dừng và khi chỉ xem", () => {
    rig.down("ControlLeft");
    expect(rig.down("KeyS").defaultPrevented).toBe(true);
    rig.state.isPaused = true;
    expect(rig.down("KeyR").defaultPrevented).toBe(false);
    rig.state.isPaused = false;
    rig.state.control = null;
    expect(rig.down("KeyF").defaultPrevented).toBe(false);
    rig.state.control = new FakeControl();
    controlSettings.update({ bindings: { ...DEFAULT_BINDINGS, crouch: ["KeyX"] } });
    expect(rig.down("KeyS").defaultPrevented).toBe(false);
  });

  it("không đụng vào tổ hợp với Command và Alt", () => {
    rig.down("MetaLeft");
    expect(rig.down("KeyS").defaultPrevented).toBe(false);
    rig.up("MetaLeft");
    rig.down("AltLeft");
    expect(rig.down("KeyD").defaultPrevented).toBe(false);
    rig.up("AltLeft");
    expect(rig.input.getStick()).toMatchObject({ isCrouching: false });
    expect(Math.abs(rig.input.getStick().z)).toBe(0);
  });

  it("Tab chỉ đổi người khi đang ở trên sân và trận đang chạy", () => {
    expect(rig.down("Tab", { target: rig.button }).defaultPrevented).toBe(false);
    rig.state.isPaused = true;
    expect(rig.down("Tab", { target: rig.body }).defaultPrevented).toBe(false);
    rig.state.isPaused = false;
    expect(rig.owner.onSwitchPlayer).not.toHaveBeenCalled();
    expect(rig.down("Tab", { target: rig.body }).defaultPrevented).toBe(true);
    expect(rig.down("Tab").defaultPrevented).toBe(true);
    expect(rig.owner.onSwitchPlayer).toHaveBeenCalledTimes(2);
  });
});

describe("bàn phím: tắt, bật tiếng", () => {
  const isMuted = () => controlSettings.getSnapshot().isMuted;

  it("bấm một lần là đổi một lần, giữ phím không bật tắt liên tục, và không ra lệnh gì cho nhân vật", () => {
    expect(isMuted()).toBe(false);
    expect(rig.down("KeyM").defaultPrevented).toBe(true);
    expect(isMuted()).toBe(true);
    rig.down("KeyM", { repeat: true });
    rig.down("KeyM", { repeat: true });
    expect(isMuted()).toBe(true);
    rig.up("KeyM");
    rig.down("KeyM");
    expect(isMuted()).toBe(false);
    expect(rig.calls).toEqual([]);
    expect(rig.owner.onPause).not.toHaveBeenCalled();
  });

  it("ăn cả lúc tạm dừng và khi đang ở bảng điều khiển, nhưng không ăn khi đang gõ vào ô chữ", () => {
    rig.state.isPaused = true;
    expect(rig.down("KeyM", { target: rig.text }).defaultPrevented).toBe(true);
    expect(isMuted()).toBe(true);
    rig.up("KeyM", rig.text);
    expect(rig.down("KeyM", { target: rig.field }).defaultPrevented).toBe(false);
    expect(isMuted()).toBe(true);
    // Không còn ai để điều khiển (xem máy đấu) thì vẫn tắt tiếng được.
    rig.state.control = null;
    rig.down("KeyM", { target: rig.body });
    expect(isMuted()).toBe(false);
  });

  it("đổi sang phím khác thì phím mới ăn, phím cũ thôi", () => {
    controlSettings.update({ bindings: rebind(DEFAULT_BINDINGS, "mute", 0, "KeyN") });
    rig.down("KeyM");
    expect(isMuted()).toBe(false);
    rig.down("KeyN");
    expect(isMuted()).toBe(true);
  });
});

describe("bàn phím: lúc không ai chơi", () => {
  it("mũi tên và phím cách ở ngoài sân là để cuộn bảng, chỉ tạm dừng và đổi góc nhìn vẫn ăn", () => {
    rig.state.isPaused = true;
    for (const code of ["ArrowDown", "ArrowUp", "Space", "KeyX"]) expect(rig.down(code, { target: rig.text }).defaultPrevented, code).toBe(false);
    expect(rig.calls).toEqual([]);
    expect(rig.input.getStick()).toMatchObject({ isCrouching: false });
    expect(rig.down("KeyC", { target: rig.text }).defaultPrevented).toBe(true);
    expect(rig.down("Escape", { target: rig.text }).defaultPrevented).toBe(true);
    expect(rig.owner.onCamera).toHaveBeenCalledTimes(1);
    expect(rig.owner.onPause).toHaveBeenCalledTimes(1);
    // Trên sân, hoặc chưa chọn gì mà vẫn có người để điều khiển, thì phím vẫn là của trò chơi.
    expect(rig.down("ArrowDown").defaultPrevented).toBe(true);
    expect(rig.down("ArrowUp", { target: rig.body }).defaultPrevented).toBe(true);
  });

  it("chỉ xem máy đấu thì phím bấm khi chưa chọn gì cũng trả cho trang, còn đang chơi thì ở đâu cũng ăn", () => {
    rig.state.control = null;
    expect(rig.down("ArrowDown", { target: rig.body }).defaultPrevented).toBe(false);
    expect(rig.down("Space", { target: rig.text }).defaultPrevented).toBe(false);
    expect(rig.down("ArrowDown").defaultPrevented).toBe(true);
    rig.state.control = new FakeControl();
    expect(rig.down("ArrowLeft", { target: rig.text }).defaultPrevented).toBe(true);
    expect(rig.down("Space", { target: rig.body }).defaultPrevented).toBe(true);
    expect(rig.calls).toEqual(["jump"]);
  });

  it("hết được ra lệnh thì trả Tab và tổ hợp Ctrl cho trình duyệt, không lệnh nào tới nhân vật", () => {
    rig.state.canPlay = false;
    expect(rig.down("Tab").defaultPrevented).toBe(false);
    expect(rig.down("Tab", { target: rig.body }).defaultPrevented).toBe(false);
    expect(rig.down("ArrowDown", { target: rig.body }).defaultPrevented).toBe(false);
    rig.down("ControlLeft");
    expect(rig.down("KeyR").defaultPrevented).toBe(false);
    rig.down("KeyA");
    rig.up("ControlLeft");
    rig.down("Space");
    rig.press(0);
    rig.release(0);
    expect(rig.calls).toEqual([]);
    expect(rig.owner.onSwitchPlayer).not.toHaveBeenCalled();
    // Chuột trái không ra đòn nên lần bấm được để lọt xuống camera như lúc chỉ xem.
    expect(rig.cameraEvents).toEqual(["pointerdown"]);

    rig.state.canPlay = true;
    rig.press(0);
    expect(rig.down("Tab").defaultPrevented).toBe(true);
    expect(rig.calls).toEqual(["press primary"]);
  });

  it("hết được ra lệnh giữa lúc lấy lực thì bỏ đòn, thả nút sau đó không vung tay", () => {
    rig.down("KeyQ");
    rig.press(0);
    rig.state.canPlay = false;
    rig.release(0);
    expect(rig.state.control).toMatchObject({ key: null, charge: null, calls: ["press primary Q", "cancel"] });

    rig.state.canPlay = true;
    rig.press(0);
    rig.state.canPlay = false;
    rig.input.update(0.016);
    expect(rig.calls.slice(2)).toEqual(["press primary Q", "cancel"]);
    rig.release(0);
    expect(rig.calls).toHaveLength(4);
  });
});

describe("bàn phím: nút bấm và ô nhập", () => {
  it("phím cách và mũi tên thuộc về nút đang chọn, còn W A S D vẫn để chạy", () => {
    expect(rig.down("Space", { target: rig.button }).defaultPrevented).toBe(false);
    expect(rig.down("ArrowUp", { target: rig.button }).defaultPrevented).toBe(false);
    expect(rig.calls).toEqual([]);
    rig.down("KeyW", { target: rig.button });
    expect(rig.input.getStick().x).toBe(-1);
  });

  it("không nuốt phím đang gõ trong ô nhập, kể cả lúc giữ Ctrl", () => {
    expect(rig.down("KeyA", { target: rig.field }).defaultPrevented).toBe(false);
    rig.down("ControlLeft", { target: rig.field });
    expect(rig.down("KeyA", { target: rig.field }).defaultPrevented).toBe(false);
    expect(rig.down("Escape", { target: rig.field }).defaultPrevented).toBe(false);
    expect(rig.owner.onPause).not.toHaveBeenCalled();
    expect(rig.calls).toEqual([]);
  });

  it("thanh trượt và ô tích chỉ giữ mũi tên với phím cách, còn Esc và các phím chơi khác vẫn ăn", () => {
    for (const field of [rig.slider, rig.checkbox]) {
      for (const code of ["ArrowLeft", "ArrowUp", "Space"]) expect(rig.down(code, { target: field }).defaultPrevented, code).toBe(false);
    }
    expect(rig.calls).toEqual([]);
    expect(Math.abs(rig.input.getStick().x) + Math.abs(rig.input.getStick().z)).toBe(0);
    expect(rig.down("KeyW", { target: rig.slider }).defaultPrevented).toBe(true);
    expect(rig.input.getStick().x).toBe(-1);
    expect(rig.down("Escape", { target: rig.slider }).defaultPrevented).toBe(true);
    rig.state.isPaused = true;
    expect(rig.down("KeyP", { target: rig.checkbox }).defaultPrevented).toBe(true);
    expect(rig.owner.onPause).toHaveBeenCalledTimes(2);
  });
});

describe("bàn phím: không để phím bị kẹt", () => {
  const isStill = () => {
    const { x, z, isSprinting, isCrouching } = rig.input.getStick();
    return x + 0 === 0 && z + 0 === 0 && !isSprinting && !isCrouching;
  };

  it("rời cửa sổ, chuyển tab hay bấm Command đều nhả hết", () => {
    const leave = [
      () => rig.emit(rig.window, "blur"),
      () => {
        rig.page.hidden = true;
        rig.emit(rig.page, "visibilitychange");
      },
      () => rig.down("MetaLeft"),
    ];
    for (const go of leave) {
      for (const code of ["KeyW", "ShiftLeft", "ControlLeft"]) rig.down(code);
      expect(isStill()).toBe(false);
      go();
      expect(isStill()).toBe(true);
    }
  });

  it("vẫn giữ phím khi quay lại thì đi tiếp, nhưng không tự nhảy lần nữa", () => {
    rig.down("KeyW");
    rig.down("Space");
    rig.emit(rig.window, "blur");
    rig.down("KeyW", { repeat: true });
    rig.down("Space", { repeat: true });
    expect(rig.input.getStick().x).toBe(-1);
    expect(rig.calls).toEqual(["jump"]);
  });

  it("mất sự kiện nhả Shift hoặc Ctrl thì phím sau đó sửa lại", () => {
    rig.down("ShiftLeft");
    rig.down("ControlLeft");
    rig.emit(rig.court, "keydown", { code: "KeyL", shiftKey: false, ctrlKey: false });
    expect(isStill()).toBe(true);
  });
});

describe("chuột: đòn đánh và góc nhìn", () => {
  it("nút chính lấy lực rồi thả ra, camera không nhận được lần bấm", () => {
    rig.press(0);
    rig.release(0);
    expect(rig.calls).toEqual(["press primary", "release primary"]);
    expect(rig.cameraEvents).toEqual([]);
  });

  it("nút phụ xoay góc nhìn khi không có đòn, và ra đòn khi có phím kèm", () => {
    rig.press(2);
    rig.release(2);
    expect(rig.calls).toEqual([]);
    expect(rig.cameraEvents).toEqual(["pointerdown"]);
    rig.down("KeyQ");
    rig.press(2);
    expect(rig.calls).toEqual(["press secondary Q"]);
    expect(rig.cameraEvents).toEqual(["pointerdown"]);
  });

  it("tạm dừng thì nút phụ luôn là xoay góc nhìn", () => {
    rig.state.isPaused = true;
    rig.down("KeyQ");
    rig.press(2);
    expect(rig.calls).toEqual([]);
    expect(rig.cameraEvents).toEqual(["pointerdown"]);
  });

  it("chỉ nút phụ và nút giữa được xoay, kể cả khi đang giữ Shift hay Ctrl", () => {
    rig.press(2);
    expect(rig.controls.mouseButtons).toEqual({ LEFT: null, MIDDLE: MOUSE.ROTATE, RIGHT: MOUSE.ROTATE });
    rig.release(2);
    // OrbitControls tự đổi kéo thành xoay khi có phím này.
    rig.down("ShiftLeft");
    rig.press(2);
    expect(rig.controls.mouseButtons).toEqual({ LEFT: null, MIDDLE: MOUSE.PAN, RIGHT: MOUSE.PAN });
  });

  it("đảo nút thì vai trò của hai nút đổi cho nhau", () => {
    controlSettings.update({ isMouseSwapped: true });
    rig.press(2);
    rig.release(2);
    rig.press(0);
    expect(rig.calls).toEqual(["press primary", "release primary"]);
    expect(rig.cameraEvents).toEqual(["pointerdown"]);
    expect(rig.controls.mouseButtons).toEqual({ LEFT: MOUSE.ROTATE, MIDDLE: MOUSE.ROTATE, RIGHT: null });
  });

  it("Ctrl + chuột trái vẫn là đòn chính và không mở menu", () => {
    rig.down("ControlLeft");
    rig.press(0);
    expect(rig.emit(rig.canvas, "contextmenu").defaultPrevented).toBe(true);
    rig.release(0);
    expect(rig.calls).toEqual(["press primary", "release primary"]);
  });

  it("bấm nút phụ lúc nút chính đang lấy lực thì huỷ, thả nút nào sau đó cũng không ra đòn", () => {
    rig.down("KeyQ");
    rig.press(0);
    rig.press(2);
    rig.release(0);
    rig.release(2);
    expect(rig.calls).toEqual(["press primary Q", "cancel"]);
  });

  it("đang xoay góc nhìn mà ra đòn thì ngừng xoay", () => {
    rig.press(2);
    rig.press(0);
    expect(rig.cameraEvents).toEqual(["pointerdown", "pointerup"]);
    expect(rig.calls).toEqual(["press primary"]);
  });

  it("nút bấm ngay trước phím nhảy trở thành đòn trên không", () => {
    rig.press(2);
    vi.advanceTimersByTime(80);
    rig.down("Space");
    expect(rig.calls).toEqual(["jump", "press secondary"]);
    expect(rig.cameraEvents).toEqual(["pointerdown", "pointerup"]);
  });

  it("nút giữ từ lâu để xoay thì nhảy lên cũng không thành đòn", () => {
    rig.press(2);
    vi.advanceTimersByTime(600);
    rig.down("Space");
    expect(rig.calls).toEqual(["jump"]);
  });

  it("mất sự kiện nhả nút thì lần rê chuột sau sẽ thả", () => {
    rig.press(0);
    rig.loseRelease(0);
    rig.move(10, 10);
    expect(rig.calls).toEqual(["press primary", "release primary"]);
  });

  it("rời cửa sổ giữa lúc lấy lực thì bỏ đòn chứ không vung tay, quay lại thả nút cũng không ra đòn", () => {
    rig.press(0);
    rig.emit(rig.window, "blur");
    expect(rig.calls).toEqual(["press primary", "cancel"]);
    rig.move(10, 10);
    rig.release(0);
    // Không giữ nút nào thì rời cửa sổ không báo gì.
    rig.emit(rig.window, "blur");
    expect(rig.calls).toEqual(["press primary", "cancel"]);
  });

  it("thả nút lúc đang tạm dừng thì bỏ đòn, còn giữ nút qua lúc tạm dừng rồi mới thả thì vẫn ra đòn", () => {
    rig.press(0);
    rig.state.isPaused = true;
    rig.release(0);
    expect(rig.calls).toEqual(["press primary", "cancel"]);
    rig.state.isPaused = false;
    rig.press(0);
    rig.state.isPaused = true;
    rig.input.update(0.016);
    expect(rig.state.control?.charge).not.toBeNull();
    rig.state.isPaused = false;
    rig.release(0);
    expect(rig.calls.slice(2)).toEqual(["press primary", "release primary"]);
  });

  it("phím kỹ năng bấm ngay trước lúc thả nút vẫn kịp tính vào đòn, dù chưa tới khung hình kế", () => {
    rig.press(0);
    rig.down("KeyQ");
    rig.release(0);
    expect(rig.calls).toEqual(["press primary", "release primary Q"]);
  });

  it("chạm màn hình chỉ xoay góc nhìn", () => {
    rig.emit(rig.canvas, "pointerdown", { pointerType: "touch", button: 0 });
    rig.emit(rig.canvas, "mousedown", { button: 0, buttons: 1 });
    expect(rig.calls).toEqual([]);
    expect(rig.cameraEvents).toEqual(["pointerdown"]);
  });
});

describe("chuột: con lăn", () => {
  it("chỉ phóng góc nhìn khi không lấy lực", () => {
    expect(rig.wheel(-100).defaultPrevented).toBe(false);
    expect(rig.cameraEvents).toEqual(["wheel"]);
    expect(rig.calls).toEqual([]);
  });

  it("đang lấy lực thì mỗi nấc thêm bớt 0,2 xoáy và góc nhìn đứng yên", () => {
    rig.press(0);
    rig.wheel(-100);
    rig.wheel(-100);
    rig.wheel(100);
    // Giữ Shift thì trình duyệt báo thành lăn ngang.
    rig.wheel(0, { deltaX: -100 });
    // Firefox có thể báo theo dòng thay vì điểm ảnh.
    vi.advanceTimersByTime(400);
    rig.wheel(-3, { deltaMode: 1 });
    expect(rig.calls.slice(1)).toEqual(["spin 0.2", "spin 0.2", "spin -0.2", "spin 0.2", "spin 0.2"]);
    expect(rig.cameraEvents).toEqual([]);
  });

  it("bàn di bắn ra nhiều đoạn nhỏ thì cộng dồn, chuột lăn chậm vẫn được một nấc mỗi lần", () => {
    rig.press(0);
    for (let i = 0; i < 25; i++) {
      rig.wheel(-10);
      vi.advanceTimersByTime(16);
    }
    expect(rig.calls.slice(1)).toEqual(["spin 0.2", "spin 0.2"]);
    vi.advanceTimersByTime(300);
    rig.wheel(4);
    expect(rig.calls.at(-1)).toBe("spin -0.2");
  });

  it("đà trôi của bàn di sau khi thả nút không làm góc nhìn phóng theo", () => {
    rig.press(0);
    rig.wheel(-60);
    rig.release(0);
    vi.advanceTimersByTime(16);
    rig.wheel(-60);
    expect(rig.cameraEvents).toEqual([]);
    vi.advanceTimersByTime(300);
    rig.wheel(-60);
    expect(rig.cameraEvents).toEqual(["wheel"]);
  });
});

describe("chỗ ngắm", () => {
  it("là điểm trên sàn dưới con trỏ, và giữ nguyên khi con trỏ ghé qua bảng điều khiển", () => {
    rig.move(100, 50);
    rig.input.update(0.016);
    const { aim } = rig.state.control ?? { aim: null };
    expect(aim?.x).toBeCloseTo(0);
    expect(aim?.z).toBeCloseTo(0);
    rig.move(10, 90, rig.button);
    rig.input.update(0.016);
    expect(rig.state.control?.aim).toEqual(aim);
  });

  it("trỏ lên trời thì ngắm xa theo cùng hướng, không vọt ra vô tận", () => {
    rig.move(100, 1);
    rig.input.update(0.016);
    const { x, z } = rig.state.control?.aim ?? { x: 0, z: 0 };
    expect(x).toBeCloseTo(14 - 24);
    expect(z).toBeCloseTo(0);
  });

  it("trôi êm theo con trỏ như nhau dù máy chạy 30 hay 120 khung hình mỗi giây", () => {
    const run = (fps: number) => {
      let aim = { x: 0, z: 0 };
      for (let i = 0; i < fps / 10; i++) aim = smoothAim(aim, { x: 6, z: -3 }, 0.4, 1 / fps);
      return aim;
    };
    expect(run(120).x).toBeCloseTo(run(30).x, 6);
    expect(run(30).x).toBeGreaterThan(2);
    expect(run(30).x).toBeLessThan(5.5);
    expect(smoothAim({ x: 0, z: 0 }, { x: 6, z: -3 }, 1, 0.001)).toEqual({ x: 6, z: -3 });
  });
});

describe("nối vào sân", () => {
  it("đổi tốc độ xoay và phóng có hiệu lực ngay, tắt kéo camera", () => {
    expect(rig.controls).toMatchObject({ enablePan: false, rotateSpeed: 1, zoomSpeed: 1 });
    controlSettings.update({ orbitSpeed: 0.5, zoomSpeed: 2 });
    expect(rig.controls).toMatchObject({ rotateSpeed: 0.5, zoomSpeed: 2 });
  });

  it("đổi người lúc đang lấy lực thì người cũ thu tay lại, thả nút không ảnh hưởng người mới", () => {
    const [before, after] = [rig.state.control, new FakeControl()];
    rig.owner.onSwitchPlayer.mockImplementation(() => {
      rig.state.control = after;
    });
    rig.down("KeyQ");
    rig.press(0);
    rig.down("Tab");
    expect(before).toMatchObject({ key: null, charge: null, calls: ["press primary Q", "cancel"] });
    expect(after.key).toBe("Q");
  });

  it("gỡ hết những gì đã đăng ký", () => {
    rig.input.dispose();
    rig.press(0);
    rig.down("Space");
    expect(rig.calls).toEqual([]);
    expect([rig.window, rig.court, rig.page, rig.controls].map(({ listenerCount }) => listenerCount)).toEqual([0, 0, 0, 0]);
  });
});
