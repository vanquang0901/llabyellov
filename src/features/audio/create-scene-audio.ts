import { getLoudness } from "@/features/gameplay/input/bindings";
import { controlSettings } from "@/features/gameplay/input/settings-store";
import { createAudio, type GameAudio } from "./create-audio";

/** Âm thanh gắn với một sân 3D: mở tiếng ngay lần bấm đầu tiên, theo âm lượng và nút tắt tiếng trong phần cài đặt. */
export function createSceneAudio(): GameAudio {
  const audio = createAudio();
  let loudness = getLoudness(controlSettings.getSnapshot());
  audio.setVolume(loudness);
  const unsubscribe = controlSettings.subscribe(() => {
    const wasSilent = loudness === 0;
    loudness = getLoudness(controlSettings.getSnapshot());
    audio.setVolume(loudness);
    // Bật tiếng lại là do chính một lần bấm phím hoặc chuột, nên mở tiếng luôn chứ không chờ lần bấm sau.
    if (wasSilent && loudness > 0) audio.resume();
  });
  const { resume } = audio;
  window.addEventListener("pointerdown", resume, { capture: true });
  window.addEventListener("keydown", resume, { capture: true });
  return {
    ...audio,
    dispose() {
      unsubscribe();
      window.removeEventListener("pointerdown", resume, { capture: true });
      window.removeEventListener("keydown", resume, { capture: true });
      audio.dispose();
    },
  };
}
