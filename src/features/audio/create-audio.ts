import { DEFAULT_CONTROL_SETTINGS } from "@/features/gameplay/input/bindings";
import { getPowerStage, POWER_STAGES } from "@/features/gameplay/power";
import type { BallContactEvent, FeedbackEvent, HitEvent } from "@/features/vfx/events";
import { getIntensity, pick } from "@/features/vfx/vfx-config";
import { CONTACT_SOUNDS, CROWD_EXCITEMENT, HIT_POWER, HIT_SOUNDS, MIX, SOUNDS, type Sound, type SoundId } from "./sound-config";
import { createSynth, type Synth } from "./synth";

export type AudioCue = "jump" | "land" | "dive" | "blocked" | "cancel" | "switch" | "exhausted" | "whistle" | "whistleEnd";

/**
 * Âm thanh của trận đấu, tạo hoàn toàn bằng Web Audio. Trình duyệt chỉ cho phát tiếng sau khi người
 * chơi bấm phím hoặc chuột, nên `resume` phải được gọi ngay trong lần bấm đó; trước đó mọi hàm đều
 * không làm gì. Tab bị ẩn thì im hẳn.
 */
export function createAudio() {
  let volume = DEFAULT_CONTROL_SETTINGS.volume;
  let engine: { context: AudioContext; synth: Synth } | null = null;
  let isDisposed = false;
  let stage = 0;
  const playedAt = new Map<SoundId, number>();

  // Đang bị trình duyệt tạm dừng thì đồng hồ đứng yên: phát lúc này sẽ dồn lại rồi vang lên cùng lúc.
  const getReady = () => (engine && volume > 0 && engine.context.state === "running" ? engine : null);

  const play = (id: SoundId, intensity = 1, distance = 0) => {
    const ready = getReady();
    if (!ready) return;
    const sound: Sound = SOUNDS[id];
    const now = ready.context.currentTime;
    if (now - (playedAt.get(id) ?? -Infinity) < (sound.gap ?? MIX.gap)) return;
    playedAt.set(id, now);
    ready.synth.play(sound, intensity, distance);
  };

  const wake = (context: AudioContext) => {
    // Bị từ chối (chưa có cú bấm, máy đang có cuộc gọi) thì lần bấm sau sẽ thử lại.
    if (context.state !== "running") context.resume().catch(() => {});
  };
  const onVisibilityChange = () => {
    if (!engine) return;
    if (document.hidden) engine.context.suspend().catch(() => {});
    else wake(engine.context);
  };

  return {
    /** Âm lượng 0–1; bằng 0 thì không tạo ra tiếng nào. */
    setVolume(next: number) {
      volume = next;
      if (!engine) return;
      engine.synth.setVolume(volume);
      if (volume === 0) engine.synth.stopAll();
    },
    /** Gọi trong mọi lần bấm phím hoặc chuột, gọi nhiều lần không sao. */
    resume() {
      if (isDisposed || volume === 0 || typeof AudioContext === "undefined") return;
      if (!engine) {
        const context = new AudioContext();
        engine = { context, synth: createSynth(context, volume) };
        document.addEventListener("visibilitychange", onVisibilityChange);
      }
      wake(engine.context);
    },
    /** Lực đang nạp, gọi mỗi khung hình; `null` khi đã đánh hoặc bỏ đòn. */
    charge(power: number | null) {
      const next = power === null ? 0 : POWER_STAGES.indexOf(getPowerStage(power));
      for (let i = stage + 1; i <= next; i++) play("tick", i / (POWER_STAGES.length - 1));
      stage = next;
      // Tắt thì phải tắt được cả khi tab đang ẩn, kẻo quay lại vẫn còn ngân.
      if (power === null) engine?.synth.setHum(null);
      else getReady()?.synth.setHum(power);
    },
    hit({ kind, outgoing, incoming, power, grade }: HitEvent, distance: number) {
      const { sound, speed } = HIT_SOUNDS[kind];
      // Đập và phát thì nghe lực đánh ra; đỡ, chắn, chuyền thì nghe cả lực bóng lao tới.
      const intensity = kind === "spike" || kind === "serve"
        ? getIntensity(speed, outgoing.length()) * pick(HIT_POWER, power)
        : getIntensity(speed, Math.max(incoming.length(), outgoing.length()));
      play(sound, intensity, distance);
      if (grade === "perfect") play("perfect");
    },
    contact({ surface, speed }: BallContactEvent, distance: number) {
      const { sound, speed: range } = CONTACT_SOUNDS[surface];
      if (speed >= range[0]) play(sound, getIntensity(range, speed), distance);
    },
    feedback({ id, intensity }: FeedbackEvent) {
      play("crowd", CROWD_EXCITEMENT[id] * intensity);
    },
    cue(cue: AudioCue) {
      play(cue);
    },
    dispose() {
      isDisposed = true;
      if (!engine) return;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      engine.synth.stopAll();
      engine.context.close().catch(() => {});
      engine = null;
    },
  };
}

export type GameAudio = ReturnType<typeof createAudio>;
