import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CONTROL_SETTINGS } from "@/features/gameplay/input/bindings";
import { controlSettings } from "@/features/gameplay/input/settings-store";
import { createSceneAudio } from "./create-scene-audio";

const engine = vi.hoisted(() => ({ setVolume: vi.fn(), resume: vi.fn(), dispose: vi.fn() }));
vi.mock("./create-audio", () => ({ createAudio: () => engine }));

let page: EventTarget;
beforeEach(() => {
  page = new EventTarget();
  vi.stubGlobal("window", page);
  controlSettings.update(DEFAULT_CONTROL_SETTINGS);
  vi.clearAllMocks();
});
afterEach(() => vi.unstubAllGlobals());

const getVolumes = () => engine.setVolume.mock.calls.map(([volume]) => volume);

describe("âm thanh của một sân theo phần cài đặt", () => {
  it("lúc dựng lấy âm lượng đang lưu, và mở tiếng ở lần bấm phím hoặc chuột đầu tiên", () => {
    controlSettings.update({ volume: 0.4 });
    const audio = createSceneAudio();
    expect(getVolumes()).toEqual([0.4]);
    // Chưa có lần bấm nào thì chưa được mở tiếng, kẻo trình duyệt chặn.
    expect(engine.resume).not.toHaveBeenCalled();
    page.dispatchEvent(new Event("pointerdown"));
    page.dispatchEvent(new Event("keydown"));
    expect(engine.resume).toHaveBeenCalledTimes(2);
    audio.dispose();
  });

  it("tắt tiếng thì âm lượng phát ra bằng 0; bật lại thì về đúng mức cũ và mở tiếng ngay", () => {
    controlSettings.update({ volume: 0.35 });
    const audio = createSceneAudio();
    controlSettings.toggleMuted();
    expect(getVolumes()).toEqual([0.35, 0]);
    expect(engine.resume).not.toHaveBeenCalled();

    // Kéo thanh âm lượng lúc đang tắt tiếng thì vẫn im.
    controlSettings.update({ volume: 0.8 });
    expect(getVolumes().at(-1)).toBe(0);
    expect(engine.resume).not.toHaveBeenCalled();

    controlSettings.toggleMuted();
    expect(getVolumes().at(-1)).toBe(0.8);
    expect(engine.resume).toHaveBeenCalledTimes(1);
    // Đang có tiếng mà chỉnh âm lượng thì không cần mở lại.
    controlSettings.update({ volume: 0.5 });
    expect(engine.resume).toHaveBeenCalledTimes(1);
    audio.dispose();
  });

  it("đã lưu là tắt tiếng thì sân mở ra im ngay từ đầu", () => {
    controlSettings.update({ isMuted: true });
    const audio = createSceneAudio();
    expect(getVolumes()).toEqual([0]);
    audio.dispose();
  });

  it("kéo âm lượng về 0 rồi kéo lên lại cũng mở tiếng ngay", () => {
    const audio = createSceneAudio();
    controlSettings.update({ volume: 0 });
    controlSettings.update({ volume: 0.3 });
    expect(getVolumes()).toEqual([DEFAULT_CONTROL_SETTINGS.volume, 0, 0.3]);
    expect(engine.resume).toHaveBeenCalledTimes(1);
    audio.dispose();
  });

  it("sân đã huỷ thì thôi nghe cài đặt và thôi nghe bàn phím, chuột", () => {
    const audio = createSceneAudio();
    audio.dispose();
    expect(engine.dispose).toHaveBeenCalledTimes(1);
    engine.setVolume.mockClear();
    controlSettings.toggleMuted();
    page.dispatchEvent(new Event("pointerdown"));
    page.dispatchEvent(new Event("keydown"));
    expect(engine.setVolume).not.toHaveBeenCalled();
    expect(engine.resume).not.toHaveBeenCalled();
  });
});
