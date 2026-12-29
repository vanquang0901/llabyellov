"use client";

import { useState } from "react";
import Link from "next/link";
import { ROUTES } from "@/config/routes";
import type { ArenaViewer as Viewer } from "./create-viewer";
import { NET_HEIGHTS, type NetHeight } from "./dimensions";
import { ButtonGroup, SceneStatus } from "./scene-ui";
import { useScene } from "./use-scene";
import { DEFAULT_VIEW, VIEWS, type ViewId } from "./views";

const VIEW_OPTIONS = (Object.keys(VIEWS) as ViewId[]).map((id) => ({ id, label: VIEWS[id].label }));
const formatMeters = (value: number) => `${value.toFixed(2).replace(".", ",")} m`;
const NET_OPTIONS: { id: NetHeight; label: string }[] = [
  { id: "men", label: `Nam ${formatMeters(NET_HEIGHTS.men)}` },
  { id: "women", label: `Nữ ${formatMeters(NET_HEIGHTS.women)}` },
];

const loadViewer = () => import("./create-viewer").then(({ createViewer }) => createViewer);

export function ArenaViewer() {
  const [view, setView] = useState<ViewId>(DEFAULT_VIEW);
  const [netHeight, setNetHeight] = useState<NetHeight>("men");
  const { containerRef, scene, hasFailed } = useScene<Viewer>(loadViewer, (created) => {
    created.setNetHeight(netHeight);
    created.setView(view);
  });

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#3b3a3a] text-white">
      <div
        ref={containerRef}
        role="img"
        aria-label="Mô hình 3D nhà thi đấu bóng chuyền"
        className="absolute inset-0 touch-none"
      />

      {!scene && <SceneStatus hasFailed={hasFailed} loading="Đang dựng nhà thi đấu…" />}

      {scene && (
        <>
          <Link
            href={ROUTES.playground}
            className="absolute top-4 left-4 rounded-lg bg-slate-900/80 px-4 py-2 text-sm outline-offset-2 hover:bg-slate-800 focus-visible:outline-2"
          >
            Vào sân thử động tác
          </Link>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-between gap-3 p-4">
            <ButtonGroup
              label="Góc nhìn"
              options={VIEW_OPTIONS}
              selected={view}
              onSelect={(id) => {
                setView(id);
                scene.setView(id);
              }}
            />
            <ButtonGroup
              label="Chiều cao lưới"
              options={NET_OPTIONS}
              selected={netHeight}
              onSelect={(id) => {
                setNetHeight(id);
                scene.setNetHeight(id);
              }}
            />
          </div>
        </>
      )}
    </div>
  );
}
