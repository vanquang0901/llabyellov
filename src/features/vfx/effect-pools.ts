import { MathUtils, Vector3, type PerspectiveCamera } from "three";
import type { CameraShake } from "./camera-shake";
import { createDetailMeter } from "./detail-meter";
import { createFloorMarks } from "./floor-marks";
import { createImpactFlash } from "./impact-flash";
import { createParticles, type EmitSpec, type Particles } from "./particles";
import type { PulseSpec } from "./pulse-pool";
import { pick, type DustBurst, type QualityPreset, type VfxConfig } from "./vfx-config";

/** Những gì mọi nhóm hiệu ứng dùng chung. */
export type VfxContext = {
  config: VfxConfig;
  preset: QualityPreset;
  pools: EffectPools;
  shake: CameraShake;
};

type PuffOptions = {
  /** Nhân với số hạt và độ đậm, 0 là không có gì. */
  weight?: number;
  /** Vận tốc văng ngang của bụi, m/s. */
  drift?: Vector3;
  isMinor?: boolean;
};

/**
 * Các kho hạt và vệt cấp phát một lần, mỗi kho một lệnh vẽ. Mọi hiệu ứng đều phát qua đây
 * nên mức chất lượng và khoảng cách tới camera chỉ phải tính ở một chỗ.
 */
export function createEffectPools(
  { global: { maxActiveParticles, distance }, pools: capacity, strength: strengthRange, ballClearance, impactFlash, haze }: VfxConfig,
  { particleScale, hasExtras }: QualityPreset,
) {
  const clearance = ballClearance.particle;
  // Tổng sức chứa không vượt trần thì tổng số hạt cũng không thể vượt, khỏi phải đếm lúc đang chơi.
  const share = Math.min(1, maxActiveParticles / Math.max(1, capacity.dust + capacity.grain + capacity.paper));
  const createPool = (texture: "dust" | "grain" | "paper") =>
    createParticles({ capacity: Math.floor(capacity[texture] * share), texture, clearance });
  const [dust, grain, paper] = [createPool("dust"), createPool("grain"), createPool("paper")];
  const ring = createFloorMarks({ kind: "ring", capacity: capacity.ring });
  const smudge = createFloorMarks({ kind: "smudge", capacity: capacity.smudge });
  const skid = createFloorMarks({ kind: "skid", capacity: capacity.skid });
  const sweep = createFloorMarks({ kind: "sweep", capacity: capacity.sweep });
  const flash = createImpactFlash({ capacity: capacity.flash, ...impactFlash });
  const particles = [dust, grain, paper];
  const marks = [ring, smudge, skid, sweep];
  const all = [...particles, ...marks, flash];

  const meter = createDetailMeter(distance);
  const getShare = (position: Vector3) => particleScale * meter.at(position);
  /** Trả về số hạt vừa sinh ra. */
  const emitInto = (pool: Particles) => (spec: EmitSpec) => {
    const share = getShare(spec.position);
    return share > 0 ? pool.emit(spec, share) : 0;
  };
  const addInto = (add: (spec: PulseSpec) => void) => (spec: PulseSpec) => {
    if (meter.at(spec.position) > 0) add(spec);
  };
  const emitDust = emitInto(dust);
  const addSmudge = addInto(smudge.add);
  const velocity = new Vector3();

  return {
    emitDust,
    emitGrain: emitInto(grain),
    emitPaper: emitInto(paper),
    addRing: addInto(ring.add),
    addSkid: addInto(skid.add),
    addSweep: addInto(sweep.add),
    /** Chớp mềm, vòng mảnh và chùm tia ngắn tại điểm va chạm, luôn hướng về camera. */
    addFlash: addInto(flash.addFlash),
    addFlashRing: addInto(flash.addRing),
    addFlashBurst: addInto(flash.addBurst),
    meshes: all.map(({ mesh }) => mesh),
    /** Số hạt bụi, vụn và giấy đang sống. */
    get particleCount() {
      return dust.activeCount + grain.activeCount + paper.activeCount;
    },
    get isActive() {
      return all.some(({ activeCount }) => activeCount > 0);
    },
    /** Bụi bốc lên kèm vết phấn tại một chỗ trên sàn. */
    puff(burst: DustBurst, position: Vector3, intensity: number, { weight = 1, drift, isMinor }: PuffOptions = {}) {
      if (weight === 0) return;
      const scale = pick(burst.scale, intensity);
      const strength = pick(strengthRange, intensity) * weight;
      let count = pick(burst.count, intensity) * weight;
      if (hasExtras && !isMinor && intensity >= haze.minIntensity) {
        const hazeCount = pick(haze.count, MathUtils.inverseLerp(haze.minIntensity, 1, intensity));
        const born = emitDust({ style: haze.dust, count: hazeCount * weight, position, scale, strength, isMinor: true });
        // Bụi mỏng chiếm chỗ của bụi chính, nên cú mạnh nhất vẫn đúng số hạt đã đặt trong `count`.
        if (born > 0) count = Math.max(0, count - born / getShare(position));
      }
      velocity.set(0, burst.rise, 0);
      if (drift) velocity.add(drift);
      emitDust({ style: burst.dust, count, position, velocity, scale, strength, isMinor });
      addSmudge({ style: burst.smudge, position, scale, strength, isMinor });
    },
    update(delta: number, camera: PerspectiveCamera, ballPosition: Vector3) {
      meter.aim(camera.position);
      for (const pool of particles) pool.update(delta, camera, ballPosition);
      for (const pool of marks) pool.update(delta);
      flash.update(delta, ballPosition);
    },
    clear() {
      for (const pool of all) pool.clear();
    },
    dispose() {
      for (const pool of all) pool.dispose();
    },
  };
}

export type EffectPools = ReturnType<typeof createEffectPools>;
