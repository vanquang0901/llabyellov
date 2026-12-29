"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ButtonGroup, SceneStatus } from "@/features/arena/scene-ui";
import { useScene } from "@/features/arena/use-scene";
import { BALL_CONFIG } from "@/features/ball/ball-config";
import { ActionList } from "./action-list";
import { BallLab } from "./ball-lab";
import { DEFAULT_STYLE, PLAYER_STYLES } from "@/features/gameplay/player-styles";
import { MuteButton } from "@/features/gameplay/hud/mute-button";
import { ControlsPanel } from "@/features/gameplay/input/controls-panel";
import { CAMERA_IDS, CAMERA_MODES, DEFAULT_CAMERA } from "./camera-modes";
import type { Playground, PlaygroundView } from "./create-playground";
import { ExercisePanel } from "./exercise-panel";
import type { ExperimentId } from "./experiment-list";
import { PlayOverlay } from "./play-overlay";
import { PlayPanel } from "./play-panel";
import { PlayerPanel } from "./player-panel";
import { PlaygroundHud } from "./playground-hud";
import { SettingsPanel, type Settings } from "./settings-panel";

type Tab = "play" | "practice" | "player" | "controls" | "actions" | "ball" | "settings";
const TABS: { id: Tab; label: string }[] = [
  { id: "play", label: "Chơi" },
  { id: "practice", label: "Tập" },
  { id: "player", label: "Nhân vật" },
  { id: "controls", label: "Phím" },
  { id: "actions", label: "Động tác" },
  { id: "ball", label: "Bóng" },
  { id: "settings", label: "Cài đặt" },
];
const CAMERA_OPTIONS = CAMERA_IDS.map((id) => ({ id, label: CAMERA_MODES[id].label }));
const SPEED_OPTIONS = [1, 0.5, 0.25, 0.1].map((id) => ({ id, label: `${id.toLocaleString("vi-VN")}×` }));
const DEFAULT_SETTINGS: Settings = {
  netHeight: "men",
  quality: "high",
  toggles: { shake: true, motionTrails: true, withBall: true, repeat: false, trail: false, hitboxes: false },
  role: "free",
  attributes: PLAYER_STYLES[DEFAULT_STYLE].attributes,
};
const INITIAL_VIEW: PlaygroundView = { isPaused: false, camera: DEFAULT_CAMERA };

/** Máy đã bật giảm chuyển động thì không rung camera, trừ khi người chơi tự bật lại. */
const getInitialSettings = (): Settings => {
  const isStill = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return { ...DEFAULT_SETTINGS, toggles: { ...DEFAULT_SETTINGS.toggles, shake: !isStill } };
};

const loadPlayground = () => import("./create-playground").then(({ createPlayground }) => createPlayground);

export function PlaygroundViewer() {
  const [tab, setTab] = useState<Tab>("play");
  const [isPanelOpen, setIsPanelOpen] = useState(true);
  const [actionId, setActionId] = useState<string | null>(null);
  const [experimentId, setExperimentId] = useState<ExperimentId | null>(null);
  const [{ isPaused, camera }, setView] = useState(INITIAL_VIEW);
  const [speed, setSpeed] = useState(1);
  const [settings, setSettings] = useState(getInitialSettings);
  const [config, setConfig] = useState({ ...BALL_CONFIG });

  const { containerRef, scene, hasFailed } = useScene<Playground>(loadPlayground, (created) => {
    created.applySettings(settings);
    created.setCamera(camera);
    created.setSpeed(speed);
    created.setBallConfig(config);
    // Cảnh dựng lại luôn chạy và chưa diễn gì.
    setView((current) => ({ ...current, isPaused: false }));
    setActionId(null);
    setExperimentId(null);
  });
  useEffect(() => scene?.onViewChange(setView), [scene]);

  // Bấm chuột xong thì trả tiêu điểm về sân, để phím cách không bấm lại nút cũ.
  const focusCourt = ({ target }: { target: EventTarget }) => {
    if (target instanceof HTMLSelectElement) return;
    if (document.activeElement instanceof HTMLElement && !document.activeElement.matches(":focus-visible")) {
      containerRef.current?.focus({ preventScroll: true });
    }
  };

  const changeSettings = (change: Partial<Settings>) => {
    const next = { ...settings, ...change };
    setSettings(next);
    scene?.applySettings(next);
  };

  const runAction = (id: string) => {
    setActionId(id);
    setExperimentId(null);
    scene?.perform(id);
  };
  const runExperiment = (id: ExperimentId) => {
    setExperimentId(id);
    setActionId(null);
    // So sánh đường bay là mục đích của các bài thử nên phải thấy vệt chấm.
    changeSettings({ toggles: { ...settings.toggles, trail: true } });
    scene?.runExperiment(id);
  };

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#3b3a3a] text-white scheme-dark">
      <div
        ref={containerRef}
        tabIndex={-1}
        role="img"
        aria-label="Sân bóng chuyền 3D với một vận động viên và quả bóng"
        // Sân chỉ chiếm phần bảng điều khiển chừa ra, để bảng không bao giờ che nhân vật.
        className={`absolute top-0 right-0 left-0 touch-none outline-none md:bottom-0 ${isPanelOpen ? "bottom-[42dvh] md:left-86" : "bottom-0"}`}
      />
      {!scene && <SceneStatus hasFailed={hasFailed} loading="Đang dựng sân thử…" />}

      {scene && (
        <div
          onClick={focusCourt}
          className="pointer-events-none absolute inset-0 flex flex-col justify-end gap-3 p-3 md:flex-row md:justify-between"
        >
          {/* Khi chơi thì chỉ giữ ba dòng, để bảng số liệu không che bóng bổng. */}
          <div className="absolute inset-x-3 top-3 md:left-auto">
            <PlaygroundHud playground={scene} isCompact={tab !== "actions" && tab !== "ball"} />
          </div>

          <aside
            aria-label="Bảng điều khiển"
            className={`pointer-events-auto order-2 flex min-h-0 w-full flex-col rounded-lg bg-slate-900 md:order-none ${isPanelOpen ? "h-[42dvh] md:h-full md:w-80" : "self-start md:w-auto"}`}
          >
            <div className="flex items-center gap-1 p-2">
              {isPanelOpen && (
                <div role="tablist" aria-label="Nội dung thử" className="flex flex-1 flex-wrap gap-1">
                  {TABS.map(({ id, label }) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      aria-selected={tab === id}
                      onClick={() => setTab(id)}
                      className="flex-1 rounded-md px-2 py-1.5 text-sm whitespace-nowrap outline-offset-2 hover:bg-white/15 focus-visible:outline-2 aria-selected:bg-white aria-selected:text-slate-900"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                aria-expanded={isPanelOpen}
                onClick={() => setIsPanelOpen(!isPanelOpen)}
                className="rounded-md px-3 py-1.5 text-sm outline-offset-2 hover:bg-white/15 focus-visible:outline-2"
              >
                {isPanelOpen ? "Ẩn" : "Mở bảng điều khiển"}
              </button>
            </div>

            {isPanelOpen && tab === "actions" && <ActionList activeId={actionId} onSelect={runAction} />}
            {isPanelOpen && tab === "ball" && (
              <BallLab
                activeId={experimentId}
                config={config}
                onRun={runExperiment}
                onTune={(next) => {
                  setConfig(next);
                  scene.setBallConfig(next);
                }}
              />
            )}
            {isPanelOpen && tab === "play" && (
              <PlayPanel
                playground={scene}
                onStart={() => {
                  setActionId(null);
                  setExperimentId(null);
                }}
              />
            )}
            {isPanelOpen && tab === "practice" && (
              <ExercisePanel
                playground={scene}
                onDemo={runAction}
                onStart={() => {
                  setActionId(null);
                  setExperimentId(null);
                }}
              />
            )}
            {isPanelOpen && tab === "player" && <PlayerPanel settings={settings} onChange={changeSettings} />}
            {isPanelOpen && tab === "controls" && <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3"><ControlsPanel /></div>}
            {isPanelOpen && tab === "settings" && <SettingsPanel settings={settings} onChange={changeSettings} />}
          </aside>

          {/* Màn hình hẹp: gom thành một hàng vuốt ngang, nút thời gian đứng đầu. */}
          <div className="order-1 flex min-w-0 flex-col gap-3 md:relative md:order-none md:flex-1 md:items-center md:justify-end">
            <PlayOverlay playground={scene} />
            <div className="pointer-events-auto -mx-3 flex gap-2 overflow-x-auto px-3 [scrollbar-width:none] max-md:*:shrink-0 md:pointer-events-none md:mx-0 md:flex-wrap md:justify-end md:self-end md:overflow-visible md:px-0">
              <ButtonGroup
                label="Góc nhìn"
                options={CAMERA_OPTIONS}
                selected={camera}
                onSelect={scene.setCamera}
              />
              <div className="flex gap-2 max-md:order-first max-md:flex-row-reverse md:flex-wrap">
                <div className="pointer-events-auto flex rounded-lg bg-slate-900/80 p-1 text-sm">
                  <MuteButton className={PANEL_BUTTON} />
                </div>
                <ButtonGroup
                  label="Tốc độ phát"
                  options={SPEED_OPTIONS}
                  selected={speed}
                  onSelect={(id) => {
                    setSpeed(id);
                    scene.setSpeed(id);
                  }}
                />
                <div role="group" aria-label="Thời gian" className="pointer-events-auto flex gap-1 rounded-lg bg-slate-900/80 p-1 text-sm">
                  <PanelButton onClick={() => scene.setPaused(!isPaused)}>{isPaused ? "Chạy tiếp" : "Tạm dừng"}</PanelButton>
                  <PanelButton onClick={() => scene.stepFrame()}>Từng khung</PanelButton>
                  <PanelButton onClick={() => scene.clearTrail()}>Xoá vệt</PanelButton>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const PANEL_BUTTON = "rounded-md px-3 py-1.5 whitespace-nowrap outline-offset-2 hover:bg-white/15 focus-visible:outline-2";

function PanelButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={PANEL_BUTTON}
    >
      {children}
    </button>
  );
}
