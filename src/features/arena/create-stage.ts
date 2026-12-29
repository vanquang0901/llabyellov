import {
  Color,
  MathUtils,
  NeutralToneMapping,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  Vector3,
  WebGLRenderer,
  type WebGLRenderTarget,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { AUTO_STEPS, BACKDROP_FPS, getFrameCap, getPixelRatio, graphicsSettings } from "@/features/gameplay/graphics-settings";
import { getMinCameraHeight } from "./camera-bounds";
import { createArena } from "./create-arena";
import { fitFov } from "./fit-fov";
import { createAutoQuality, createFrameCap, TARGET_FPS } from "./frame-budget";
import { createPerfProbe } from "./perf-probe";

export type CameraShot = {
  position: readonly [number, number, number];
  target: readonly [number, number, number];
  fov: number;
};

/** Độ lệch nhất thời của camera khi có va chạm mạnh: mét và radian. */
export type CameraShake = { x: number; y: number; roll: number };

const TRANSITION_MS = 900;

const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

type StageOptions = {
  fontFamily: string;
  initialShot: CameraShot;
  /** Chạy trước mỗi khung hình. Trả về true nếu cảnh vừa đổi và cần vẽ lại. */
  onFrame?: (deltaSeconds: number) => boolean;
  shake?: Readonly<CameraShake>;
};

/**
 * Phần dùng chung của mọi trang 3D: renderer, nhà thi đấu, camera và vòng lặp vẽ.
 * Chỉ vẽ lại khi có thay đổi để tiết kiệm pin, và tự theo cài đặt đồ hoạ (`graphicsSettings`): độ phân
 * giải (kể cả trần điểm ảnh theo cỡ khung), bóng đổ, trần khung hình; ở chế độ tự động thì đo nhịp khung
 * hình để chọn bậc.
 */
export function createStage(container: HTMLElement, { fontFamily, initialShot, onFrame, shake }: StageOptions) {
  let graphics = graphicsSettings.getSnapshot();
  // Khử răng cưa chỉ chọn được lúc tạo renderer, nên đổi mức đồ hoạ lúc đang chạy không đổi được nó.
  const renderer = new WebGLRenderer({ antialias: graphics.profile.antialias, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.toneMapping = NeutralToneMapping;
  renderer.domElement.style.display = "block";
  container.append(renderer.domElement);

  const scene = new Scene();
  scene.background = new Color("#3b3a3a");
  scene.environmentIntensity = 0.7;
  const arena = createArena({ fontFamily });
  scene.add(arena.root);

  const camera = new PerspectiveCamera(50, 1, 0.4, 160);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = 2;
  controls.maxDistance = 90;
  controls.maxPolarAngle = MathUtils.degToRad(88);
  controls.maxTargetRadius = 14;

  // Shadow map chỉ vẽ lại khi cảnh đổi. Xoay camera quanh một cảnh đứng yên thì bóng đổ vẫn đúng.
  arena.shadow.autoUpdate = false;
  let [needsRender, needsShadows] = [true, true];
  /** Người, bóng hay lưới vừa đổi: vẽ lại cả bóng đổ. */
  const invalidate = () => {
    needsRender = needsShadows = true;
  };
  /** Chỉ camera hoặc khung hình đổi. */
  const invalidateView = () => {
    needsRender = true;
  };

  const applyResolution = () =>
    renderer.setPixelRatio(getPixelRatio(graphics.profile, window.devicePixelRatio, container.clientWidth, container.clientHeight));
  const applyGraphics = () => {
    const { shadowMapSize, anisotropy } = graphics.profile;
    applyResolution();
    arena.setShadowMapSize(shadowMapSize);
    arena.setAnisotropy(anisotropy);
    invalidate();
  };
  applyGraphics();

  // Chụp chính nhà thi đấu làm environment map: sàn bóng phản chiếu đúng dàn đèn.
  let environment: WebGLRenderTarget | null = null;
  const bakeEnvironment = () => {
    environment?.dispose();
    scene.environment = null;
    const probe = new Vector3(0, 1.5, 0);
    arena.updateCutaway(probe);
    const generator = new PMREMGenerator(renderer);
    arena.withNeutralFloor(() => {
      environment = generator.fromScene(scene, 0, 0.1, 100, { position: probe });
    });
    generator.dispose();
    scene.environment = environment?.texture ?? null;
    invalidate();
  };

  let currentFov = initialShot.fov;
  const applyFov = (fov: number) => {
    currentFov = fov;
    camera.fov = fitFov(fov, camera.aspect);
    camera.updateProjectionMatrix();
  };

  const resize = () => {
    const { clientWidth, clientHeight } = container;
    if (!clientWidth || !clientHeight) return;
    // Phóng to trang hay kéo cửa sổ sang màn hình khác thì mật độ điểm ảnh cũng đổi.
    applyResolution();
    renderer.setSize(clientWidth, clientHeight);
    camera.aspect = clientWidth / clientHeight;
    applyFov(currentFov);
    invalidateView();
  };
  // Đổi kích thước làm canvas trống, nên phải vẽ ngay chứ không chờ khung hình sau, nếu không màn hình sẽ chớp.
  const resizeObserver = new ResizeObserver(() => {
    resize();
    draw();
  });
  resizeObserver.observe(container);

  type Transition = { startedAt: number; from: { position: Vector3; target: Vector3; fov: number }; shot: CameraShot };
  let transition: Transition | null = null;
  const [toPosition, toTarget] = [new Vector3(), new Vector3()];

  const snapTo = (shot: CameraShot) => {
    transition = null;
    camera.position.set(...shot.position);
    controls.target.set(...shot.target);
    applyFov(shot.fov);
    controls.update();
    invalidateView();
  };

  const stepTransition = () => {
    if (!transition) return;
    const { startedAt, from, shot } = transition;
    const progress = Math.min(1, (performance.now() - startedAt) / TRANSITION_MS);
    if (progress === 1) return snapTo(shot);
    const t = easeInOut(progress);
    camera.position.lerpVectors(from.position, toPosition.set(...shot.position), t);
    controls.target.lerpVectors(from.target, toTarget.set(...shot.target), t);
    applyFov(MathUtils.lerp(from.fov, shot.fov, t));
    invalidateView();
  };

  const keepAboveStands = () => {
    const minHeight = getMinCameraHeight(camera.position.x, camera.position.z);
    if (camera.position.y >= minHeight) return;
    camera.position.y = minHeight;
    camera.lookAt(controls.target);
  };

  // Chỉ lệch camera trong lúc vẽ rồi trả về chỗ cũ, để góc nhìn không bị trôi.
  const [restPosition, restRotation] = [camera.position.clone(), camera.quaternion.clone()];
  const render = () => {
    if (!shake || (shake.x === 0 && shake.y === 0 && shake.roll === 0)) return renderer.render(scene, camera);
    restPosition.copy(camera.position);
    restRotation.copy(camera.quaternion);
    camera.translateX(shake.x);
    camera.translateY(shake.y);
    camera.rotateZ(shake.roll);
    renderer.render(scene, camera);
    camera.position.copy(restPosition);
    camera.quaternion.copy(restRotation);
    camera.updateMatrixWorld();
  };
  /** Vẽ một khung hình. Trả về true nếu shadow map được vẽ lại. */
  const draw = () => {
    // Lưới hay hàng rào vừa ẩn hoặc hiện lại thì bóng của chúng cũng phải đổi theo.
    const hasNewShadows = arena.updateCutaway(camera.position) || needsShadows;
    if (hasNewShadows) arena.shadow.needsUpdate = true;
    needsShadows = false;
    render();
    return hasNewShadows && graphics.profile.shadowMapSize > 0;
  };

  controls.addEventListener("change", invalidateView);
  controls.addEventListener("start", () => {
    transition = null;
  });
  renderer.domElement.addEventListener("webglcontextrestored", bakeEnvironment);

  resize();
  snapTo(initialShot);
  bakeEnvironment();

  // Mở trang kèm `?perf` rồi gõ `__perf.report()` trong console để đo, xem `perf-probe.ts`.
  const perf = createPerfProbe(renderer, () => graphics);
  let isBackdrop = false;
  /** Trần khung hình đang có hiệu lực: lựa chọn của người chơi, và thấp hơn nữa khi cảnh chỉ làm nền. */
  const createCap = () => {
    const chosen = getFrameCap(graphics.frameRate);
    const fps = isBackdrop ? Math.min(chosen ?? Infinity, BACKDROP_FPS) : chosen;
    return fps === null ? null : createFrameCap(fps);
  };
  let frameCap = createCap();
  // Bậc và mức cho phép đã học ở cảnh trước được dùng tiếp, nên mỗi lần tải trang chỉ phải dò một lần.
  const createAuto = () => (graphics.quality === "auto"
    ? createAutoQuality({
        stepCount: AUTO_STEPS.length,
        step: graphics.autoStep,
        // Người chơi tự đặt trần dưới 60 thì nhịp đó là đúng ý, không phải máy chậm.
        targetFps: Math.min(TARGET_FPS, getFrameCap(graphics.frameRate) ?? TARGET_FPS),
        budgetMs: graphicsSettings.getAutoBudget(),
      })
    : null);
  let auto = createAuto();
  const unsubscribe = graphicsSettings.subscribe(() => {
    const previous = graphics;
    graphics = graphicsSettings.getSnapshot();
    const hasNewRate = graphics.frameRate !== previous.frameRate;
    if (hasNewRate) frameCap = createCap();
    // Người chơi vừa đổi mức hoặc trần khung hình: chế độ tự động đo lại từ đầu.
    if (graphics.quality !== previous.quality || hasNewRate) auto = createAuto();
    if (graphics.profile !== previous.profile) applyGraphics();
  });

  let previousTime = performance.now();
  let hasDrawnPrevious = false;
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    if (frameCap && !frameCap.shouldRun(now)) return;
    // Khoảng cách tới khung hình vẽ ngay trước; cảnh vừa đứng yên thì không có gì để đo.
    const interval = hasDrawnPrevious ? now - previousTime : null;
    // Quay lại tab sau khi rời đi thì không tua bù thời gian đã mất.
    const delta = Math.min(0.1, (now - previousTime) / 1000);
    previousTime = now;
    if (onFrame?.(delta)) invalidate();
    stepTransition();
    controls.update();
    keepAboveStands();
    perf?.endUpdate(now);
    hasDrawnPrevious = needsRender;
    if (!needsRender) return;
    needsRender = false;
    // Đổi bậc thì `applyGraphics` chạy ngay trong lệnh này, trước khi vẽ: canvas vừa đổi cỡ không kịp hiện ra trống.
    // Cảnh làm nền bị ghìm nhịp có chủ ý, nên nhịp đo được lúc đó không nói gì về sức máy.
    if (auto && interval !== null && !isBackdrop) {
      graphicsSettings.setAutoStep(auto.sample(interval));
      graphicsSettings.setAutoBudget(auto.budgetMs);
    }
    if (perf) perf.measure(draw, interval);
    else draw();
  });

  return {
    scene,
    camera,
    controls,
    arena,
    /** Báo rằng cảnh vừa đổi ngoài `onFrame` (đổi chiều cao lưới, thêm bớt vật): khung hình tới sẽ vẽ lại, kể cả bóng đổ. */
    invalidate,
    /**
     * Cảnh đang chỉ làm nền sau một bảng chọn hay đang là thứ người chơi nhìn vào. Làm nền thì vẽ nhiều
     * nhất `BACKDROP_FPS` khung hình mỗi giây cho máy mát; thời gian trò chơi vẫn trôi đủ.
     */
    setBackdrop(next: boolean) {
      if (next === isBackdrop) return;
      isBackdrop = next;
      frameCap = createCap();
    },
    /** Đặt camera ngay vào góc máy mới, không lướt: dùng khi chỗ mới ở hẳn phía bên kia sân. */
    jumpTo: snapTo,
    moveTo(shot: CameraShot) {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return snapTo(shot);
      transition = {
        startedAt: performance.now(),
        from: { position: camera.position.clone(), target: controls.target.clone(), fov: currentFov },
        shot,
      };
    },
    /**
     * Dời camera theo nhân vật mà vẫn giữ góc người dùng đang xoay. Điểm nhìn dời cùng camera, trừ khi
     * góc máy tự xoay quanh nhân vật: lúc đó `targetX`, `targetZ` là quãng dời riêng của điểm nhìn.
     */
    follow(x: number, z: number, targetX = x, targetZ = z) {
      const shift = ([px, py, pz]: CameraShot["position"], dx: number, dz: number) => [px + dx, py, pz + dz] as const;
      for (const point of [camera.position, transition?.from.position]) point?.set(point.x + x, point.y, point.z + z);
      for (const point of [controls.target, transition?.from.target]) point?.set(point.x + targetX, point.y, point.z + targetZ);
      if (transition) {
        const { shot } = transition;
        transition.shot = { ...shot, position: shift(shot.position, x, z), target: shift(shot.target, targetX, targetZ) };
      }
      invalidateView();
    },
    dispose() {
      renderer.setAnimationLoop(null);
      unsubscribe();
      resizeObserver.disconnect();
      controls.dispose();
      arena.dispose();
      environment?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}

export type Stage = ReturnType<typeof createStage>;
