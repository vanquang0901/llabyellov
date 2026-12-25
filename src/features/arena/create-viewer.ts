import { createStage } from "./create-stage";
import type { NetHeight } from "./dimensions";
import { DEFAULT_VIEW, VIEWS, type ViewId } from "./views";

/** Gắn nhà thi đấu 3D vào `container` để xem quanh sân. */
export function createViewer(container: HTMLElement, { fontFamily }: { fontFamily: string }) {
  const stage = createStage(container, { fontFamily, initialShot: VIEWS[DEFAULT_VIEW] });
  return {
    setView(view: ViewId) {
      stage.moveTo(VIEWS[view]);
    },
    setNetHeight(height: NetHeight) {
      stage.arena.setNetHeight(height);
      stage.invalidate();
    },
    dispose: stage.dispose,
  };
}

export type ArenaViewer = ReturnType<typeof createViewer>;
