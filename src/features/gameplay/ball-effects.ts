import { Color, Group, InstancedMesh, MathUtils, Matrix4, Mesh, MeshBasicMaterial, RingGeometry, SphereGeometry, type Vector3 } from "three";

const MAX_DOTS = 900;
/** Mỗi đường bay một màu để so các cú đánh với nhau. */
const TRAIL_COLORS = ["#ffffff", "#ffd23f", "#4de1ff", "#ff8a5c", "#b6ff6b"].map((color) => new Color(color));
const IN_COLOR = new Color("#5dff9b");
const OUT_COLOR = new Color("#ff5c5c");
const FADE_SECONDS = 0.3;

/** Vệt chấm đo đường bay và vòng báo điểm rơi. */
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

  group.add(dots, marker);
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
      dots.visible = marker.visible = true;
      dots.count = 1;
      marker.material.opacity = 0;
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
    dispose() {
      for (const mesh of [dots, marker]) {
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
      dots.dispose();
    },
  };
}
