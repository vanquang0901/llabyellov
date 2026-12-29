import { useSyncExternalStore } from "react";
import { PlayHud } from "@/features/gameplay/hud/play-hud";
import { getKeyLabel, useControlSettings } from "@/features/gameplay/input/settings-store";
import type { Playground } from "./create-playground";

/** Thông tin người chơi trên sân thử, luôn hiện vì điều khiển được ở mọi tab. */
export function PlayOverlay({ playground }: { playground: Playground }) {
  const { play, feedback } = useSyncExternalStore(playground.subscribe, playground.getHud, playground.getHud);
  const { bindings, isMouseSwapped } = useControlSettings();
  return <PlayHud state={play} bindings={bindings} isMouseSwapped={isMouseSwapped} feedback={feedback} getKeyLabel={getKeyLabel} />;
}
