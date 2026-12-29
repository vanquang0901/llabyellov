import { Vector3 } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { HitEvent } from "@/features/vfx/events";
import { createAudio, type AudioCue } from "./create-audio";
import { MIX, type Sound } from "./sound-config";
import { createSynth } from "./synth";

type ParamEvent = { type: "set" | "ramp" | "target"; value: number; time: number };

class FakeParam {
  value = 1;
  readonly events: ParamEvent[] = [];
  private add(type: ParamEvent["type"], value: number, time: number) {
    this.events.push({ type, value, time });
    return this;
  }
  setValueAtTime = (value: number, time: number) => this.add("set", value, time);
  linearRampToValueAtTime = (value: number, time: number) => this.add("ramp", value, time);
  exponentialRampToValueAtTime = (value: number, time: number) => this.add("ramp", value, time);
  setTargetAtTime = (value: number, time: number) => this.add("target", value, time);
  cancelScheduledValues = () => this;
  get peak() {
    return Math.max(...this.events.map(({ value }) => value));
  }
}

class FakeNode {
  readonly targets: unknown[] = [];
  readonly gain = new FakeParam();
  readonly frequency = new FakeParam();
  readonly Q = new FakeParam();
  readonly offset = new FakeParam();
  readonly threshold = new FakeParam();
  readonly knee = new FakeParam();
  readonly ratio = new FakeParam();
  readonly attack = new FakeParam();
  readonly release = new FakeParam();
  type = "sine";
  stopAt = Infinity;
  hasEnded = false;
  onended: (() => void) | null = null;
  constructor(readonly kind: string) {}
  connect(target: unknown) {
    this.targets.push(target);
    return target;
  }
  disconnect() {
    this.targets.length = 0;
  }
  start() {}
  stop(time: number) {
    this.stopAt = time;
  }
}

/** Đủ phần của Web Audio mà bộ tạo tiếng dùng tới; thời gian do bài kiểm tra tự cho chạy. */
class FakeContext {
  static created: FakeContext[] = [];
  static isAllowed = true;
  state = "suspended";
  currentTime = 0;
  readonly sampleRate = 4000;
  readonly nodes: FakeNode[] = [];
  readonly destination = new FakeNode("destination");
  constructor() {
    FakeContext.created.push(this);
  }
  private make(kind: string) {
    const node = new FakeNode(kind);
    this.nodes.push(node);
    return node;
  }
  createGain = () => this.make("gain");
  createBiquadFilter = () => this.make("filter");
  createDynamicsCompressor = () => this.make("compressor");
  createConvolver = () => this.make("convolver");
  createConstantSource = () => this.make("constant");
  createOscillator = () => this.make("oscillator");
  createBufferSource = () => this.make("noise");
  createBuffer = (_: number, length: number) => ({ getChannelData: () => new Float32Array(length) });
  resume = async () => {
    if (FakeContext.isAllowed) this.state = "running";
  };
  suspend = async () => {
    this.state = "suspended";
  };
  close = async () => {
    this.state = "closed";
  };
  /** Các nguồn đang phát, không kể tín hiệu mồi cho bộ nén. */
  get sources() {
    return this.nodes.filter(({ kind, hasEnded }) => (kind === "oscillator" || kind === "noise") && !hasEnded);
  }
  run(seconds: number) {
    this.currentTime += seconds;
    for (const node of this.nodes) {
      if (node.hasEnded || node.stopAt > this.currentTime) continue;
      node.hasEnded = true;
      node.onended?.();
    }
  }
}

const createFakeDocument = () => Object.assign(new EventTarget(), { hidden: false });
let fakeDocument = createFakeDocument();
const setHidden = (hidden: boolean) => {
  fakeDocument.hidden = hidden;
  fakeDocument.dispatchEvent(new Event("visibilitychange"));
};

beforeEach(() => {
  FakeContext.created = [];
  FakeContext.isAllowed = true;
  fakeDocument = createFakeDocument();
  vi.stubGlobal("AudioContext", FakeContext);
  vi.stubGlobal("document", fakeDocument);
});
afterEach(() => vi.unstubAllGlobals());

const createHit = (over: Partial<HitEvent> = {}): HitEvent => ({
  kind: "spike", actor: 0, point: new Vector3(), incoming: new Vector3(3, 0, 0), outgoing: new Vector3(-20, 0, 0), power: 0.5, ...over,
});
const floorHit = (speed: number) => ({ surface: "floor" as const, point: new Vector3(), speed });

/** Âm thanh đã được người chơi "mở khoá" bằng một cú bấm. */
function createPlaying() {
  const audio = createAudio();
  audio.resume();
  const [context] = FakeContext.created;
  return { audio, context };
}
const useEverything = (audio: ReturnType<typeof createAudio>) => {
  audio.charge(0.5);
  audio.hit(createHit({ grade: "perfect" }), 8);
  audio.contact(floorHit(12), 8);
  audio.feedback({ id: "ace", intensity: 1, point: new Vector3() });
  audio.cue("whistle");
  audio.charge(null);
};

describe("chỉ phát tiếng khi được phép", () => {
  it("trước cú bấm đầu tiên thì không đụng tới Web Audio", () => {
    const audio = createAudio();
    useEverything(audio);
    audio.setVolume(0.4);
    audio.dispose();
    expect(FakeContext.created).toEqual([]);
  });

  it("trình duyệt không có Web Audio thì mọi hàm vẫn gọi được", () => {
    vi.stubGlobal("AudioContext", undefined);
    const audio = createAudio();
    audio.resume();
    useEverything(audio);
    audio.dispose();
  });

  it("bấm nhiều lần vẫn dùng một bộ phát, và thử lại khi lần trước bị từ chối", async () => {
    FakeContext.isAllowed = false;
    const { audio, context } = createPlaying();
    await Promise.resolve();
    useEverything(audio);
    expect(context.sources).toEqual([]);
    FakeContext.isAllowed = true;
    audio.resume();
    audio.resume();
    audio.cue("whistle");
    expect(FakeContext.created).toHaveLength(1);
    expect(context.sources.length).toBeGreaterThan(0);
  });

  it("âm lượng 0 thì không tạo ra gì, kéo lên lại nghe được", () => {
    const audio = createAudio();
    audio.setVolume(0);
    audio.resume();
    useEverything(audio);
    expect(FakeContext.created).toEqual([]);

    audio.setVolume(0.5);
    audio.resume();
    const [context] = FakeContext.created;
    audio.charge(0.2);
    audio.cue("whistleEnd");
    audio.setVolume(0);
    const before = context.nodes.length;
    useEverything(audio);
    expect(context.nodes).toHaveLength(before);
    context.run(MIX.primeSeconds);
    expect(context.sources).toEqual([]);
  });

  it("tab bị ẩn thì im, mở lại thì tiếp tục mà không còn tiếng ngân cũ", () => {
    const { audio, context } = createPlaying();
    audio.charge(0.2);
    setHidden(true);
    expect(context.state).toBe("suspended");
    const before = context.nodes.length;
    audio.cue("whistle");
    audio.charge(null);
    expect(context.nodes).toHaveLength(before);
    setHidden(false);
    expect(context.state).toBe("running");
    context.run(1);
    expect(context.sources).toEqual([]);
  });
});

describe("lấy lực", () => {
  /** Tiếng tích là nốt có hẹn cao độ; tiếng ngân thì đặt thẳng cao độ rồi trượt theo lực. */
  const getTicks = (context: FakeContext) =>
    context.nodes.filter(({ kind }) => kind === "oscillator").flatMap(({ frequency }) => frequency.events.filter(({ type }) => type === "set").slice(0, 1).map(({ value }) => value));
  const sweep = (audio: ReturnType<typeof createAudio>, context: FakeContext) => {
    for (let power = 0; power <= 1; power += 0.01) {
      audio.charge(power);
      context.run(0.01);
    }
  };

  it("mỗi mức kêu đúng một lần, cao dần, giữ ở mức đầy thì thôi", () => {
    const { audio, context } = createPlaying();
    sweep(audio, context);
    for (let i = 0; i < 30; i++) audio.charge(1);
    const ticks = getTicks(context);
    expect(ticks).toHaveLength(3);
    expect(ticks).toEqual([...ticks].sort((a, b) => a - b));

    audio.charge(null);
    sweep(audio, context);
    expect(getTicks(context)).toHaveLength(6);
  });

  it("khung hình giật nhảy qua nhiều mức vẫn kêu đủ và đúng thứ tự", () => {
    const { audio, context } = createPlaying();
    audio.charge(0.1);
    audio.charge(0.95);
    const ticks = getTicks(context);
    expect(ticks).toHaveLength(3);
    expect(ticks[0]).toBeLessThan(ticks[1]);
    expect(ticks[1]).toBeLessThan(ticks[2]);
  });

  it("chỉ có một tiếng ngân, cao dần theo lực và tắt khi thả chuột", () => {
    const { audio, context } = createPlaying();
    for (const power of [0, 0.1, 0.2, 0.29]) audio.charge(power);
    expect(context.sources).toHaveLength(1);
    const pitches = context.sources[0].frequency.events.map(({ value }) => value);
    expect(pitches).toEqual([...pitches].sort((a, b) => a - b));
    audio.charge(null);
    context.run(1);
    expect(context.sources).toEqual([]);
  });
});

describe("tiếng của cú chạm", () => {
  const getLoudness = (play: (audio: ReturnType<typeof createAudio>) => void) => {
    const { audio, context } = createPlaying();
    const before = context.nodes.length;
    play(audio);
    // Độ lớn của lớp to nhất nhân với phần còn lại sau khi đi xa.
    const added = context.nodes.slice(before).filter(({ kind }) => kind === "gain");
    const peaks = added.filter(({ gain }) => gain.events.length > 0).map(({ gain }) => gain.peak);
    FakeContext.created = [];
    return peaks.length === 0 ? 0 : Math.max(...peaks) * added[0].gain.value;
  };

  it("đập càng mạnh càng to, càng xa càng nhỏ", () => {
    const spike = (speed: number, power: number, distance = 8) =>
      getLoudness((audio) => audio.hit(createHit({ outgoing: new Vector3(-speed, 0, 0), power }), distance));
    expect(spike(29, 1)).toBeGreaterThan(spike(20, 0.5) * 1.3);
    expect(spike(20, 0.5)).toBeGreaterThan(spike(12, 0.1) * 1.3);
    expect(spike(20, 1)).toBeGreaterThan(spike(20, 0));
    expect(spike(29, 1, 28)).toBeLessThan(spike(29, 1, 8) * 0.7);
  });

  it("đỡ cú đập nặng nghe nặng hơn đỡ bóng nhẹ dù bóng bật ra như nhau", () => {
    const pass = (speed: number) => getLoudness((audio) => audio.hit(createHit({ kind: "receive", incoming: new Vector3(speed, 0, 0), outgoing: new Vector3(0, 7, 0) }), 8));
    expect(pass(22)).toBeGreaterThan(pass(8) * 1.2);
  });

  it("bóng nảy lắt nhắt sắp nằm yên thì im", () => {
    expect(getLoudness((audio) => audio.contact(floorHit(0.4), 8))).toBe(0);
    expect(getLoudness((audio) => audio.contact(floorHit(15), 8))).toBeGreaterThan(getLoudness((audio) => audio.contact(floorHit(3), 8)));
  });

  it("chạm liên tục trong cùng khoảnh khắc chỉ kêu một lần", () => {
    const { audio, context } = createPlaying();
    audio.contact(floorHit(12), 8);
    const once = context.sources.length;
    audio.contact(floorHit(12), 8);
    expect(context.sources).toHaveLength(once);
    context.run(0.05);
    audio.contact(floorHit(12), 8);
    expect(context.sources.length).toBeGreaterThan(once);
  });
});

describe("dọn dẹp", () => {
  it("không bao giờ quá số tiếng cho phép, tiếng cũ nhất nhường chỗ", () => {
    const context = new FakeContext();
    const synth = createSynth(context as unknown as AudioContext, 1);
    const long: Sound = { layers: [{ source: "sine", frequency: 200, attack: 0.01, decay: 20, gain: 0.2 }] };
    for (let i = 0; i < MIX.maxVoices * 3; i++) {
      synth.play(long, 1, 0);
      context.run(0.01);
      const sounding = context.sources.filter(({ stopAt }) => stopAt > context.currentTime + MIX.fade);
      expect(sounding.length).toBeLessThanOrEqual(MIX.maxVoices);
    }
    context.run(MIX.fade);
    expect(context.sources).toHaveLength(MIX.maxVoices);
    expect(context.nodes.findIndex((node) => node === context.sources[0])).toBeGreaterThan(MIX.maxVoices * 2);
  });

  it("tiếng phát xong thì mọi node được tháo ra", () => {
    const { audio, context } = createPlaying();
    const base = context.nodes.length;
    const cues: AudioCue[] = ["jump", "land", "dive", "blocked", "cancel", "switch", "exhausted", "whistle", "whistleEnd"];
    cues.forEach((cue) => audio.cue(cue));
    useEverything(audio);
    expect(context.nodes.slice(base).every(({ targets }) => targets.length > 0)).toBe(true);
    context.run(10);
    expect(context.sources).toEqual([]);
    expect(context.nodes.slice(base).filter(({ targets }) => targets.length > 0)).toEqual([]);
  });

  it("dispose tắt hết, đóng bộ phát và không sống lại", () => {
    const { audio, context } = createPlaying();
    audio.charge(0.5);
    audio.cue("whistleEnd");
    audio.dispose();
    expect(context.state).toBe("closed");
    expect(context.sources.every(({ stopAt }) => stopAt <= context.currentTime + 0.1)).toBe(true);

    const before = context.nodes.length;
    audio.resume();
    useEverything(audio);
    setHidden(true);
    setHidden(false);
    audio.dispose();
    expect(context.nodes).toHaveLength(before);
    expect(context.state).toBe("closed");
    expect(FakeContext.created).toHaveLength(1);
  });
});
