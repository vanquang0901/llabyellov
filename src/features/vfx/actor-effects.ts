import { MathUtils, Vector3 } from "three";
import type { Side } from "@/features/player/skeleton";
import { isPowerful } from "./contact-effects";
import type { VfxContext } from "./effect-pools";
import type { HitEvent, VfxActor, VfxFrame } from "./events";
import { createMotionSensor, type FootstepEvent, type MotionEvent, type SlideEvent } from "./motion-sensor";
import type { PulseStyle } from "./pulse-pool";
import { createTrail } from "./trail";
import { getIntensity, pick } from "./vfx-config";

/**
 * Giây quanh lúc chạm bóng còn tính là vung tay đánh. Không dựa vào tốc độ tay:
 * nhanh nhất trong clip đập bóng lại là lúc vung hai tay lấy đà.
 */
const SWING = { before: 0.2, after: 0.16 };
const FEET = { left: "leftFoot", right: "rightFoot" } as const;
/** Chân kia cao hơn chừng này mới đổi sang bám theo nó, mét. */
const STRIDE_MARGIN = 0.05;
/** Nhịp chớp luôn hiện được một khung hình, nên đời ngắn thế này là đúng một khung hình. */
const ONE_FRAME = 1e-6;

type Slot = { sensor: ReturnType<typeof createMotionSensor>; seenAt: number };

/** Giây kể từ lúc chạm bóng của clip đang chạy, âm là chưa chạm; null khi không vung tay đánh. */
const getSwingTime = ({ clip }: VfxActor) => {
  const contact = clip?.def.ball?.contact;
  if (!clip || !contact || (clip.def.group !== "attack" && clip.def.group !== "serve")) return null;
  const since = clip.time - contact.at;
  return since > -SWING.before && since < SWING.after ? since : null;
};

/** Bụi, vết sàn và vệt tay chân của các nhân vật, suy ra từ xương đang hiển thị. */
export function createActorEffects({ config, preset, pools, shake }: VfxContext) {
  const { character } = config;
  const slots = new Map<number, Slot>();
  const drift = new Vector3();
  let frameId = 0;
  let focus = -1;

  const arm = createTrail(config.armTrail, preset, config.ballClearance.trail);
  /** Người đang có vệt tay, và người vừa đánh trúng bóng. */
  let swinger = -1;
  let striker = -1;
  let powerfulActor = -1;

  const windUpRing: PulseStyle = { ...config.windUp.ring, life: ONE_FRAME };
  const smear = preset.hasLimbSmear ? createTrail(config.limbSmear, preset, config.ballClearance.trail) : null;
  let stride: Side = "left";

  const slideAlong = ({ part, position, direction, speed }: SlideEvent) => {
    const { slide, partWeight } = config;
    const isFoot = part === "foot";
    const weight = partWeight[part] * (isFoot ? character.footstep : character.dive);
    if (weight === 0) return;
    const intensity = getIntensity(slide.speed, speed);
    const strength = pick(config.strength, intensity) * weight;
    drift.copy(direction).multiplyScalar(speed * slide.carry);
    drift.y = slide.rise;
    pools.emitDust({ style: slide.dust, count: pick(slide.dustCount, intensity) * weight, position, velocity: drift, strength, isMinor: isFoot });
    pools.emitGrain({ style: slide.grain, count: pick(slide.grainCount, intensity) * weight, position, velocity: drift, isMinor: isFoot });
    if (preset.hasSecondary && !isFoot) pools.addSkid({ style: slide.skid, position, direction, length: slide.skidLength, strength });
  };

  const step = ({ position, direction, speed, lateral }: FootstepEvent) => {
    const { footstep } = config;
    const { friction } = footstep;
    const weight = character.footstep;
    if (weight === 0 || speed <= footstep.speed[0]) return;
    const pace = getIntensity(footstep.speed, speed);
    pools.puff(footstep, position, pace, { weight, drift: drift.copy(direction).multiplyScalar(-footstep.push * pace), isMinor: true });
    if (!preset.hasSecondary || lateral < friction.lateral || speed <= friction.speed[0]) return;
    const intensity = getIntensity(friction.speed, speed);
    const strength = pick(config.strength, intensity) * weight;
    pools.emitGrain({ style: friction.grain, count: pick(friction.count, intensity) * weight, position, strength, isMinor: true });
    pools.addSkid({ style: friction.skid, position, direction, length: pick(friction.skidLength, intensity), strength, isMinor: true });
  };

  const react = (event: MotionEvent, index: number) => {
    const { stop, takeoff, landing, diveStart, bodyImpact, partWeight } = config;
    const { position, speed } = event;
    switch (event.kind) {
      case "footstep":
        return step(event);
      case "stop": {
        const { direction } = event;
        const intensity = getIntensity(stop.speed, speed);
        const weight = character.footstep;
        pools.puff(stop, position, intensity, { weight, drift: drift.copy(direction).multiplyScalar(stop.push * intensity) });
        if (!preset.hasSecondary || weight === 0) return;
        return pools.addSkid({ style: stop.skid, position, direction, length: pick(stop.skidLength, intensity), strength: pick(config.strength, intensity) * weight });
      }
      case "takeoff":
        return pools.puff(takeoff, position, getIntensity(takeoff.speed, speed), { weight: character.jump });
      case "land": {
        const intensity = getIntensity(landing.speed, speed);
        const weight = character.landing;
        pools.puff(landing, position, intensity, { weight });
        if (speed < landing.ringSpeed || weight === 0) return;
        pools.addRing({ style: landing.ring, position, scale: pick(landing.scale, intensity), strength: intensity * weight });
        // Mười hai người thay nhau nhảy: chỉ cú tiếp đất của chính người chơi mới rung màn hình.
        if (index === focus) shake.addTrauma(config.shake.landing * intensity * weight);
        return;
      }
      case "dive": {
        const intensity = getIntensity(diveStart.speed, speed);
        return pools.puff(diveStart, position, intensity, { weight: character.dive, drift: drift.copy(event.direction).multiplyScalar(-diveStart.push * intensity) });
      }
      case "bodyImpact":
        return pools.puff(bodyImpact, position, getIntensity(bodyImpact.speed, speed), { weight: partWeight[event.part] * character.dive });
      case "slide":
        return slideAlong(event);
    }
  };

  /** Người đã rời sân nhường cảm biến cho người mới vào, nên số cảm biến không tăng mãi theo số lượt thay người. */
  const claimSlot = (index: number) => {
    for (const [other, slot] of slots) {
      if (slot.seenAt >= frameId - 1) continue;
      slots.delete(other);
      slots.set(index, slot);
      return slot;
    }
    const slot: Slot = { sensor: createMotionSensor(), seenAt: frameId };
    slots.set(index, slot);
    return slot;
  };

  const sense = (actor: VfxActor, delta: number) => {
    const slot = slots.get(actor.index) ?? claimSlot(actor.index);
    // Nhân vật vừa ẩn đi rồi hiện lại thì tư thế cũ không còn ý nghĩa.
    if (slot.seenAt < frameId - 1) slot.sensor.reset();
    slot.seenAt = frameId;
    for (const event of slot.sensor.update(actor, delta)) react(event, actor.index);
    if (!slot.sensor.isRelocated) return;
    if (actor.index === swinger) arm.cut();
    if (actor.index === focus) smear?.cut();
  };

  /** Vòng mảnh thu về bàn tay sắp đánh. Suy thẳng từ thời gian của clip nên quay chậm hay tạm dừng vẫn khớp. */
  const showWindUp = (hand: Vector3, since: number, delta: number) => {
    const { lead, ring } = config.windUp;
    // Tạm dừng thì vòng của khung hình trước vẫn còn đó, thêm nữa sẽ chồng lên nhau.
    if (delta === 0 || since >= 0 || since < -lead || character.spike === 0) return;
    const progress = 1 + since / lead;
    const scale = MathUtils.lerp(1, ring.size[1] / ring.size[0], progress);
    pools.addFlashRing({ style: windUpRing, position: hand, scale, strength: MathUtils.smoothstep(progress, 0, 0.6) * character.spike });
  };

  /** Cả sân chỉ có một dải, dành cho người vừa đánh trúng bóng; còn lại thì ai đang vung dở được giữ tới khi vung xong. */
  const followArm = (frame: VfxFrame) => {
    let actor: VfxActor | null = null;
    for (const candidate of frame.actors) {
      if (getSwingTime(candidate) === null) continue;
      if (!actor || candidate.index === striker || (candidate.index === swinger && actor.index !== striker)) actor = candidate;
    }
    const slot = actor && slots.get(actor.index);
    if (!actor || !slot) {
      powerfulActor = -1;
      striker = -1;
      return arm.update(frame, null);
    }
    if (actor.index !== swinger) arm.cut();
    swinger = actor.index;
    const isLeft = actor.clip?.def.ball?.contact?.by.startsWith("left");
    const isSpike = actor.clip?.def.group === "attack";
    const { position, speed } = slot.sensor.hands[isLeft ? "left" : "right"];
    const weight = (powerfulActor === swinger ? 1 : config.armTrail.normalStrength) * (isSpike ? Math.min(1, character.spike) : 1);
    if (isSpike) showWindUp(position, getSwingTime(actor) ?? 0, frame.delta);
    arm.update(frame, position, speed, weight);
  };

  const followStride = (frame: VfxFrame) => {
    if (!smear) return;
    const actor = frame.actors.find(({ index }) => index === focus);
    const sensor = slots.get(focus)?.sensor;
    if (!actor || !sensor || sensor.isAirborne || sensor.isOnFloor) return smear.update(frame, null);
    const other = stride === "left" ? "right" : "left";
    if (actor.bones[FEET[other]].y > actor.bones[FEET[stride]].y + STRIDE_MARGIN) {
      stride = other;
      smear.cut();
    }
    smear.update(frame, actor.bones[FEET[stride]], sensor.bodySpeed);
  };

  return {
    meshes: smear ? [arm.mesh, smear.mesh] : [arm.mesh],
    trails: smear ? [arm, smear] : [arm],
    /** Số cảm biến đang giữ, chỉ để kiểm tra bộ nhớ không phình ra. */
    get sensorCount() {
      return slots.size;
    },
    hit(event: HitEvent) {
      striker = event.kind === "spike" || event.kind === "serve" || event.kind === "tip" ? event.actor : -1;
      powerfulActor = isPowerful(event, config) ? event.actor : -1;
    },
    update(frame: VfxFrame) {
      frameId++;
      if (frame.focus !== focus) smear?.cut();
      focus = frame.focus;
      for (const actor of frame.actors) sense(actor, frame.delta);
      followArm(frame);
      followStride(frame);
    },
    clear() {
      for (const { sensor } of slots.values()) sensor.reset();
      striker = -1;
      powerfulActor = -1;
      arm.clear();
      smear?.clear();
    },
    dispose() {
      arm.dispose();
      smear?.dispose();
    },
  };
}
