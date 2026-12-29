import { MathUtils, Vector3, type Color } from "three";
import type { VfxContext } from "./effect-pools";
import type { BallContactEvent, HitEvent } from "./events";
import type { ParticleStyle } from "./particles";
import { getIntensity, pick, type ContactBurst, type NetScatter, type PuffSource, type VfxConfig } from "./vfx-config";

type Surface = BallContactEvent["surface"];

/** Bóng nảy lắt nhắt hoặc lăn thì chạm sàn liên tục: hai lần chạm sát nhau hơn mức này chỉ tính một, giây. */
const REPEAT_GAP = 0.3;

const isStrike = ({ kind }: HitEvent) => kind === "spike" || kind === "serve";
const isDefence = ({ kind }: HitEvent) => kind === "receive" || kind === "dive";

export const isPowerful = (event: HitEvent, { hitFlash }: VfxConfig) =>
  isStrike(event) && event.outgoing.length() >= hitFlash.powerfulSpeed;

/** Tay chạm bóng, và bóng chạm sàn, lưới, vật cản. */
export function createContactEffects({ config, pools, shake }: VfxContext) {
  const velocity = new Vector3();
  const lastContact = new Map<Surface, number>();
  let clock = 0;

  const puffDry = (position: Vector3, speed: number, source: PuffSource) => {
    const { speed: range, count, dust, weight } = config.dryPuff;
    if (speed < range[0]) return;
    const intensity = getIntensity(range, speed);
    const amount = weight[source];
    pools.emitDust({ style: dust, count: pick(count, intensity) * amount, position, strength: pick(config.strength, intensity) * amount });
  };

  const scatterAlongNet = (style: ParticleStyle, position: Vector3, count: number, { spread, rise }: NetScatter, strength: number) => {
    for (const side of [-1, 1]) {
      velocity.set(0, rise, side * spread);
      pools.emitGrain({ style, count: count / 2, position, velocity, strength });
    }
  };

  /** `accent` thay cho màu của vòng; phần chớp ở giữa luôn trắng. */
  const flashAt = (position: Vector3, { flash, ring, scale, strength, ringIntensity }: ContactBurst, intensity: number, weight: number, accent?: Color) => {
    const spec = { position, scale: pick(scale, intensity), strength: pick(strength, intensity) * weight };
    pools.addFlash({ style: flash, ...spec });
    if (intensity >= ringIntensity) pools.addFlashRing({ style: ring, color: accent, ...spec });
  };

  const hitBlock = ({ point, incoming }: HitEvent, weight: number) => {
    const { block } = config;
    const intensity = getIntensity(block.speed, incoming.length());
    flashAt(point, block, intensity, weight);
    scatterAlongNet(block.grain, point, pick(block.count, intensity), block, weight);
    shake.addTrauma(pick(config.shake.block, intensity) * weight);
  };

  const throwGrains = ({ point, outgoing }: HitEvent, { grain, count, carry }: VfxConfig["hitFlash"] | VfxConfig["softHit"], intensity: number, weight: number, style = grain) => {
    velocity.copy(outgoing).multiplyScalar(carry);
    pools.emitGrain({ style, count: pick(count, intensity) * weight, position: point, velocity });
  };

  const strike = (event: HitEvent, weight: number) => {
    const { hitFlash } = config;
    const speed = event.outgoing.length();
    const intensity = getIntensity(hitFlash.speed, speed) * pick(hitFlash.powerStrength, event.power);
    const isHard = isPowerful(event, config);
    flashAt(event.point, hitFlash, intensity, weight, isHard ? hitFlash.powerfulColor : undefined);
    throwGrains(event, hitFlash, intensity, weight, isHard ? hitFlash.powerfulGrain : undefined);
    if (!isHard) return;
    const excess = MathUtils.inverseLerp(hitFlash.powerfulSpeed, hitFlash.speed[1], speed);
    shake.addTrauma(pick(config.shake.spike, MathUtils.clamp(excess, 0, 1)) * weight);
  };

  const touch = (event: HitEvent, weight: number) => {
    const { softHit } = config;
    const { point, incoming, outgoing } = event;
    const speed = Math.max(incoming.length(), outgoing.length());
    const intensity = getIntensity(softHit.speed, speed);
    flashAt(point, softHit, intensity, weight, isDefence(event) ? softHit.defenceColor : undefined);
    throwGrains(event, softHit, intensity, weight);
    puffDry(point, speed, isDefence(event) ? "arm" : "fingers");
  };

  const hitFloor = (point: Vector3, speed: number) => {
    const { floorHit } = config;
    if (speed < floorHit.speed[0]) return;
    const intensity = getIntensity(floorHit.speed, speed);
    pools.puff(floorHit, point, intensity);
    if (intensity >= floorHit.ringIntensity) {
      pools.addRing({ style: floorHit.ring, position: point, scale: pick(floorHit.scale, intensity), strength: pick(config.strength, intensity) });
    }
  };

  const hitNet = (point: Vector3, speed: number) => {
    const { netHit } = config;
    if (speed < netHit.speed[0]) return;
    const intensity = getIntensity(netHit.speed, speed);
    scatterAlongNet(netHit.fibre, point, pick(netHit.count, intensity), netHit, pick(netHit.strength, intensity));
    puffDry(point, speed, "net");
  };

  return {
    hit(event: HitEvent) {
      const { kindStrength, gradeStrength } = config.hitFlash;
      const weight = kindStrength[event.kind] * gradeStrength[event.grade ?? "good"] * (event.kind === "spike" ? config.character.spike : 1);
      if (weight === 0) return;
      if (event.kind === "block") hitBlock(event, weight);
      else if (isStrike(event)) strike(event, weight);
      else touch(event, weight);
    },
    ballContact({ surface, point, speed, isLanding }: BallContactEvent) {
      const gap = clock - (lastContact.get(surface) ?? -Infinity);
      lastContact.set(surface, clock);
      if (gap < REPEAT_GAP && !isLanding) return;
      if (surface === "floor") hitFloor(point, speed);
      else if (surface === "net") hitNet(point, speed);
      else puffDry(point, speed, surface === "player" ? "body" : "obstacle");
    },
    update(delta: number) {
      clock += delta;
    },
    clear() {
      lastContact.clear();
    },
  };
}
