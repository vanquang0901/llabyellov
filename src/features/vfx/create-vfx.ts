import { Group, type InstancedBufferGeometry, type Mesh } from "three";
import { graphicsSettings } from "@/features/gameplay/graphics-settings";
import { createActorEffects } from "./actor-effects";
import { createBallTrails } from "./ball-trails";
import { createBlobShadows } from "./blob-shadows";
import { createCameraShake } from "./camera-shake";
import { createContactEffects } from "./contact-effects";
import { createEffectPools, type VfxContext } from "./effect-pools";
import type { BallContactEvent, FeedbackEvent, HitEvent, VfxFrame } from "./events";
import { createFeedbackEffects } from "./feedback-effects";
import { limitQuality, patchConfig, QUALITY_PRESETS, VFX_CONFIG, type VfxConfig, type VfxConfigPatch, type VfxQuality } from "./vfx-config";

const AT_REST = { x: 0, y: 0, roll: 0 };

const isDrawn = ({ geometry }: Mesh) =>
  geometry.drawRange.count > 0 && (geometry as Partial<InstancedBufferGeometry>).instanceCount !== 0;

/** Toàn bộ kho và nhóm hiệu ứng của một mức chất lượng, cấp phát một lần. */
function createEffects(config: VfxConfig, quality: VfxQuality) {
  const preset = QUALITY_PRESETS[quality];
  const { maxOffset, maxRoll } = config.shake;
  const limits = { ...config.shake, maxOffset: maxOffset * preset.shakeScale, maxRoll: maxRoll * preset.shakeScale };
  const [pools, shake] = [createEffectPools(config, preset), createCameraShake(limits)];
  const context: VfxContext = { config, preset, pools, shake };
  const contacts = createContactEffects(context);
  const actors = createActorEffects(context);
  const ball = createBallTrails(context);
  const feedback = createFeedbackEffects(context);
  return {
    pools, shake, contacts, actors, ball, feedback,
    meshes: [...pools.meshes, ...actors.meshes, ...ball.meshes],
    trails: [...actors.trails, ...ball.trails],
  };
}

/**
 * Nơi duy nhất sân chơi cần gọi tới: nhận sự kiện của luật chơi, đọc xương và
 * bóng mỗi khung hình rồi điều khiển mọi hiệu ứng. Không bao giờ ghi ngược lại.
 *
 * Tự theo cài đặt đồ hoạ (`graphicsSettings`): mức hiệu ứng thật sự dùng là mức nhẹ hơn giữa lựa chọn
 * của người chơi và trần của mức đồ hoạ, và khi bóng đổ bị tắt thì vẽ bóng tròn dưới chân thay thế.
 */
export function createVfx() {
  const group = new Group();
  group.name = "Vfx";
  /** Giữ nguyên một object suốt đời để camera chỉ cần cầm tham chiếu một lần. */
  const shake = { ...AT_REST };
  let config = VFX_CONFIG;
  let effects: ReturnType<typeof createEffects> | null = null;
  let graphics = graphicsSettings.getSnapshot().profile;
  let blobShadows: ReturnType<typeof createBlobShadows> | null = null;
  const getQuality = () => limitQuality(config.global.quality, graphics.effects);
  /** Chưa vẽ lần nào: cứ để hiện cả kho rỗng cho shader được dịch sẵn, không khựng ở cú chạm đầu tiên. */
  let needsCompile = true;

  const showDrawnMeshes = () => {
    for (const mesh of effects?.meshes ?? []) mesh.visible = needsCompile || isDrawn(mesh);
  };

  /** Hai công tắc rung và vệt có tác dụng ngay mà không phải dựng lại kho. */
  const applySwitches = () => {
    const { hasShake, hasTrails } = config.global;
    if (effects) {
      effects.shake.isEnabled = hasShake;
      if (!hasShake) effects.shake.clear();
      for (const trail of effects.trails) {
        trail.isEnabled = hasTrails;
        if (!hasTrails) trail.clear();
      }
      showDrawnMeshes();
    }
    Object.assign(shake, effects?.shake.offset ?? AT_REST);
  };

  const release = () => {
    if (!effects) return;
    const { pools, actors, ball, meshes } = effects;
    group.remove(...meshes);
    for (const part of [pools, actors, ball]) part.dispose();
    effects = null;
  };

  /**
   * Chỉ chạy khi đổi cấu hình hoặc khi mức thật sự dùng đổi: người chơi chọn mức khác, hoặc cài đặt đồ hoạ
   * đổi trần. Giữa pha bóng chỉ có một trường hợp: chế độ tự động hạ tới bậc cuối, khi máy đã quá chậm.
   */
  const rebuild = () => {
    release();
    const quality = getQuality();
    if (config.global.isEnabled && quality !== "off") {
      effects = createEffects(config, quality);
      group.add(...effects.meshes);
    }
    needsCompile = true;
    applySwitches();
  };
  rebuild();

  /** Bóng tròn không phải hiệu ứng trang trí: tắt hiệu ứng thì nó vẫn phải có khi không còn bóng đổ thật. */
  const syncBlobShadows = () => {
    const isNeeded = graphics.shadowMapSize === 0;
    if (isNeeded && !blobShadows) {
      blobShadows = createBlobShadows();
      group.add(blobShadows.mesh);
    } else if (!isNeeded && blobShadows) {
      group.remove(blobShadows.mesh);
      blobShadows.dispose();
      blobShadows = null;
    }
  };
  syncBlobShadows();
  const unsubscribe = graphicsSettings.subscribe(() => {
    const previous = getQuality();
    graphics = graphicsSettings.getSnapshot().profile;
    if (getQuality() !== previous) rebuild();
    syncBlobShadows();
  });

  const setGlobal = (global: VfxConfigPatch["global"]) => {
    config = patchConfig<VfxConfig>(config, { global });
  };

  return {
    group,
    shake: shake as Readonly<typeof shake>,
    /**
     * Còn hiệu ứng trên màn hình hoặc sắp hiện. Khi tạm dừng, bụi đứng yên vẫn được tính nhưng chỉ
     * có rung camera là còn chạy: muốn biết còn phải vẽ tiếp không thì xét `shake`.
     */
    get isActive() {
      if (!effects) return false;
      const { pools, feedback, meshes } = effects;
      return pools.isActive || feedback.isPending || shake.x !== 0 || shake.y !== 0 || meshes.some(isDrawn);
    },
    /** Số liệu để theo dõi hiệu năng, không dùng cho luật chơi. */
    get stats() {
      return { particles: effects?.pools.particleCount ?? 0, sensors: effects?.actors.sensorCount ?? 0 };
    },
    hit(event: HitEvent) {
      if (!effects) return;
      effects.contacts.hit(event);
      effects.actors.hit(event);
      effects.ball.hit(event);
    },
    ballContact(event: BallContactEvent) {
      effects?.contacts.ballContact(event);
    },
    feedback(event: FeedbackEvent) {
      effects?.feedback.start(event);
    },
    /** Gọi một lần mỗi khung hình, ngay trước khi vẽ. */
    update(frame: VfxFrame) {
      blobShadows?.update(frame);
      if (!effects) return;
      const { delta, realDelta, camera, ball } = frame;
      effects.contacts.update(delta);
      effects.actors.update(frame);
      effects.ball.update(frame);
      effects.feedback.update(delta);
      effects.pools.update(delta, camera, ball.position);
      effects.shake.update(realDelta);
      Object.assign(shake, effects.shake.offset);
      showDrawnMeshes();
      needsCompile = false;
    },
    /** Mức người chơi chọn. Cài đặt đồ hoạ thấp hơn thì dùng mức của cài đặt đồ hoạ. */
    setQuality(quality: VfxQuality) {
      const previous = getQuality();
      setGlobal({ quality });
      if (getQuality() !== previous) rebuild();
    },
    setShakeEnabled(isEnabled: boolean) {
      setGlobal({ hasShake: isEnabled });
      applySwitches();
    },
    /** Vệt bóng, vệt tay và vệt nhoè chân. */
    setTrailsEnabled(isEnabled: boolean) {
      setGlobal({ hasTrails: isEnabled });
      applySwitches();
    },
    /** Đổi một phần cấu hình lúc đang chạy; hiệu ứng đang hiện sẽ mất. */
    configure(patch: VfxConfigPatch) {
      config = patchConfig<VfxConfig>(config, patch);
      rebuild();
    },
    /** Bắt đầu bài mới: xoá mọi thứ đang hiện. */
    clear() {
      if (!effects) return;
      for (const part of [effects.pools, effects.contacts, effects.actors, effects.ball, effects.feedback, effects.shake]) part.clear();
      showDrawnMeshes();
      Object.assign(shake, AT_REST);
    },
    dispose() {
      unsubscribe();
      release();
      blobShadows?.dispose();
      blobShadows = null;
      group.clear();
      Object.assign(shake, AT_REST);
    },
  };
}

export type Vfx = ReturnType<typeof createVfx>;
