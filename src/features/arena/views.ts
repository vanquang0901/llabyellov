import type { Point } from "./geometry";

export type ViewId = "overview" | "top" | "front" | "side" | "leftCorner" | "rightCorner";

type View = { label: string; position: Point; target: Point; fov: number };

/** Các góc nhìn theo concept. Bảng điểm nằm ở tường phía -X. */
export const VIEWS: Record<ViewId, View> = {
  overview: { label: "Tổng thể", position: [16.6, 7.3, -11.2], target: [-2.6, 0.9, 1.1], fov: 54 },
  top: { label: "Top View", position: [0, 84, -0.01], target: [0, 0, 0], fov: 25 },
  front: { label: "Front View", position: [16.6, 3.5, 0], target: [-8, 2.5, 0], fov: 52 },
  side: { label: "Side View", position: [-2.7, 4.3, 13.2], target: [-0.7, 1.9, 0], fov: 60 },
  leftCorner: { label: "Left Corner", position: [14.9, 4.7, -10.1], target: [-3, 1.7, 1.4], fov: 60 },
  rightCorner: { label: "Right Corner", position: [14.9, 4.7, 10.1], target: [-3, 1.7, -1.4], fov: 60 },
};

export const DEFAULT_VIEW: ViewId = "overview";
