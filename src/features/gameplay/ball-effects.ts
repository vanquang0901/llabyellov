import { CircleGeometry, Color, Group, InstancedMesh, MathUtils, Matrix4, Mesh, MeshBasicMaterial, RingGeometry, SphereGeometry, type Vector3 } from "three";
import { BALL_MARK_RADIUS } from "@/features/ball/ball-simulation";
import type { BallMark } from "./ball-mark";

const MAX_DOTS = 900;
/** Mỗi đường bay một màu để so các cú đánh với nhau. */
const TRAIL_COLORS = ["#ffffff", "#ffd23f", "#4de1ff", "#ff8a5c", "#b6ff6b"].map((color) => new Color(color));
const IN_COLOR = new Color("#5dff9b");
const OUT_COLOR = new Color("#ff5c5c");
const FADE_SECONDS = 0.3;
/**
 * Vệt bóng trên sàn: một chấm sẫm to đúng bằng vệt thật, và một vòng màu quanh nó để nhìn từ xa vẫn thấy chỗ bóng rơi.
 * Vòng rộng `halo` mét, nở ra rồi co lại `pulse` phần mỗi `period` giây; cả hai hiện dần trong `appear` giây.
 */
const MARK = { color: new Color("#101a2b"), opacity: 0.85, halo: { inner: 0.24, outer: 0.31 }, pulse: 0.12, period: 1.1, appear: 0.12 };
/** Camera ở xa hơn `from` mét thì vòng quanh vệt to dần lên, tối đa `most` lần, để bóng rơi ở đầu sân bên kia vẫn thấy. Chấm sẫm thì giữ đúng cỡ thật. */
const FAR_HALO = { from: 9, most: 2.4 };
/** Cao hơn vạch sân (0,008) và bụi (0,01), thấp hơn vòng báo điểm rơi (0,012) và vòng ngắm (0,015). */
const MARK_HEIGHT = 0.0115;

/** Vệt chấm đo đường bay, vòng báo điểm rơi và vệt bóng sau khi chạm sàn. */
export function createBallEffects() {
  const group = new Group();
  group.name = "Ball_Effects";

  const dots = new InstancedMesh(new SphereGeometry(0.02, 6, 5), new MeshBasicMaterial({ toneMapped: false }), MAX_DOTS);
  dots.frustumCulled = false;
  dots.count = 0;
  let cursor = 0;
  let isTrailVisible = true;
  const matrix = new Matrix4();
  // Có sẵn một chấm vô hình đã tô màu, để `warmUp` dịch đúng bản shader dùng khi chơi.
  dots.setMatrixAt(0, matrix.makeScale(0, 0, 0));
  dots.setColorAt(0, TRAIL_COLORS[0]);

  const marker = new Mesh(
    new RingGeometry(0.2, 0.3, 40).rotateX(-Math.PI / 2),
    new MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false }),
  );
  marker.visible = false;
  marker.frustumCulled = false;

  const flat = { transparent: true, depthWrite: false, toneMapped: false };
  const spot = new Mesh(new CircleGeometry(BALL_MARK_RADIUS, 32).rotateX(-Math.PI / 2), new MeshBasicMaterial({ ...flat, color: MARK.color }));
  const halo = new Mesh(new RingGeometry(MARK.halo.inner, MARK.halo.outer, 48).rotateX(-Math.PI / 2), new MeshBasicMaterial(flat));
  spot.name = "Ball_Mark";
  halo.name = "Ball_Mark_Halo";
  for (const mesh of [spot, halo]) {
    mesh.visible = false;
    mesh.frustumCulled = false;
  }

  group.add(dots, marker, spot, halo);
  return {
    group,
    addDot(position: Vector3, flight: number) {
      dots.setMatrixAt(cursor, matrix.makeTranslation(position));
      dots.setColorAt(cursor, TRAIL_COLORS[flight % TRAIL_COLORS.length]);
      cursor = (cursor + 1) % MAX_DOTS;
      dots.count = Math.min(MAX_DOTS, dots.count + (dots.count === MAX_DOTS ? 0 : 1));
      dots.instanceMatrix.needsUpdate = true;
      if (dots.instanceColor) dots.instanceColor.needsUpdate = true;
    },
    clear() {
      dots.count = 0;
      cursor = 0;
    },
    setTrailVisible(isVisible: boolean) {
      isTrailVisible = isVisible;
      dots.visible = isVisible;
    },
    /** Khung hình đầu tiên vẽ mọi thứ ở dạng vô hình, để không khựng đúng lúc đối thủ chạm bóng. */
    warmUp() {
      dots.visible = marker.visible = spot.visible = halo.visible = true;
      dots.count = 1;
      marker.material.opacity = spot.material.opacity = halo.material.opacity = 0;
    },
    endWarmUp() {
      dots.visible = isTrailVisible;
      dots.count = cursor;
    },
    /** `remaining` là số giây còn được nhìn thấy, để vòng mờ dần thay vì tắt phụt. */
    showLanding(landing: { point: Vector3; inBounds: boolean; remaining: number } | null) {
      marker.visible = landing !== null;
      if (!landing) return;
      marker.position.set(landing.point.x, 0.012, landing.point.z);
      marker.material.color.copy(landing.inBounds ? IN_COLOR : OUT_COLOR);
      marker.material.opacity = 0.95 * MathUtils.clamp(landing.remaining / FADE_SECONDS, 0, 1);
    },
    /**
     * Vệt bóng ở lần chạm sàn gần nhất, `now` theo cùng đồng hồ với `mark.at`. Chấm sẫm to đúng bằng vệt dùng để
     * xét trong hay ngoài; vòng quanh nó xanh là trong sân, đỏ là ngoài sân. `eye` là chỗ đặt camera.
     */
    showMark(mark: BallMark | null, now = 0, eye?: Vector3) {
      spot.visible = halo.visible = mark !== null;
      if (!mark) return;
      const age = Math.max(0, now - mark.at);
      const shown = MathUtils.clamp(age / MARK.appear, 0, 1);
      spot.position.set(mark.x, MARK_HEIGHT, mark.z);
      spot.material.opacity = MARK.opacity * shown;
      halo.position.set(mark.x, MARK_HEIGHT, mark.z);
      const distance = eye ? Math.hypot(eye.x - mark.x, eye.y, eye.z - mark.z) : 0;
      const enlarge = MathUtils.clamp(distance / FAR_HALO.from, 1, FAR_HALO.most);
      halo.scale.setScalar(enlarge * (1 + MARK.pulse * Math.sin((2 * Math.PI * age) / MARK.period)));
      halo.material.color.copy(mark.inBounds ? IN_COLOR : OUT_COLOR);
      halo.material.opacity = 0.95 * shown;
    },
    dispose() {
      for (const mesh of [dots, marker, spot, halo]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      dots.dispose();
    },
  };
}
