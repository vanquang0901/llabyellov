import { describe, expect, it } from "vitest";
import { FLOOR } from "@/features/arena/dimensions";
import { FIXED_STEP } from "@/features/ball/ball-simulation";
import { CLIPS, getClip } from "@/features/player/clips";
import type { HitEvent } from "@/features/vfx/events";
import { getTouchPoint } from "@/features/gameplay/clip-library";
import { EXPERIMENTS, type ExperimentId } from "./experiment-list";
import { getStation, toCourt } from "@/features/gameplay/placement";
import { planAction } from "./plan-action";
import { PlaygroundWorld, type TouchEvent } from "./playground-world";

function run(world: PlaygroundWorld, seconds: number, visit?: () => void) {
  for (let i = 0; i < seconds / FIXED_STEP; i++) {
    world.tick();
    visit?.();
  }
}

const DRILLS = CLIPS.filter(({ ball }) => ball?.shot);

describe.each(DRILLS.map((def) => [def.id, def.name, def] as const))("%s %s", (id, _name, def) => {
  const plan = planAction(def, getStation(def));
  const contact = plan.ball?.contact;
  const world = new PlaygroundWorld();
  const touches: (TouchEvent & { time: number })[] = [];
  world.onTouch = (touch) => touches.push({ ...touch, time: world.time });
  world.perform(id);
  run(world, plan.duration + 3);
  const hit = touches.findIndex(({ by }) => by === "hand");

  it("bóng tới đúng tay, không chạm vật nào trước đó", () => {
    expect(hit).toBe(0);
    expect(touches[0].time).toBeCloseTo(contact?.time ?? 0, 1);
    const target = plan.ball?.flights.at(-1)?.to ?? plan.ball?.floor;
    if (target) expect(touches[0].point.distanceTo(target)).toBeLessThan(0.03);
  });

  it("đường bóng ra tay rơi đúng ý đồ", () => {
    const landing = touches.slice(hit + 1).find(({ by }) => by === "floor");
    const between = touches.slice(hit + 1, landing ? touches.indexOf(landing) : undefined);
    expect(between.map(({ by }) => by)).toEqual([]);
    const [depth] = (def.ball?.shot ?? { to: [0, 0] }).to;
    if (depth < 0) {
      expect(landing?.inBounds).toBe(true);
      expect(landing?.point.x).toBeLessThan(0);
    }
  });
});

describe("đặt lại sân", () => {
  it("người đã chạy tới kiệt sức thì được hồi đầy thể lực", () => {
    const world = new PlaygroundWorld();
    let direction = 1;
    run(world, 20, () => {
      if (world.control.stamina.isExhausted) return world.steer({ x: 0, z: 0, isSprinting: false, isCrouching: false });
      if (world.player.placement.z * direction > 4) direction *= -1;
      world.steer({ x: 0, z: direction, isSprinting: true, isCrouching: false });
    });
    expect(world.control.getState().isExhausted).toBe(true);
    expect(world.control.getState().stamina).toBeLessThan(0.25);
    world.reset();
    expect(world.control.getState()).toMatchObject({ stamina: 1, isExhausted: false });
  });
});

describe("phối hợp nhiều người", () => {
  it.each([["E01", "set"], ["E03", "set"], ["E04", "set"], ["E05", "receive"]] as const)("%s: đường bóng từ tay đồng đội cũng có hiệu ứng chạm", (id, kind) => {
    const world = new PlaygroundWorld();
    const hits: HitEvent[] = [];
    world.onHit = (hit) => hits.push(hit);
    world.perform(id);
    run(world, 4);
    expect(hits).toHaveLength(2);
    expect(hits[0]).toMatchObject({ kind });
    expect(hits[0].actor).toBeGreaterThan(0);
    expect(world.isShown(world.actors[hits[0].actor])).toBe(true);
    expect(hits[0].incoming.angleTo(hits[0].outgoing)).toBeGreaterThan(1);
  });
});

describe("bài thử bóng", () => {
  const throwBall = (id: ExperimentId, seconds = 3) => {
    const world = new PlaygroundWorld();
    const touches: TouchEvent[] = [];
    let minX = Infinity;
    world.onTouch = (touch) => touches.push(touch);
    world.runExperiment(id);
    run(world, seconds, () => (minX = Math.min(minX, world.ball.position.x)));
    return { world, touches, minX, landing: touches.find(({ by }) => by === "floor")?.point };
  };

  it.each(EXPERIMENTS.map(({ id }) => id))("%s kết thúc hợp lệ trong nhà thi đấu", (id) => {
    const { world } = throwBall(id, 12);
    const { x, y, z } = world.ball.position;
    expect(y).toBeGreaterThan(0.1);
    expect(Math.abs(x)).toBeLessThan(22);
    expect(Math.abs(z)).toBeLessThan(18);
  });

  it("topspin rơi sớm nhất, backspin bay xa nhất, sidespin cong sang bên", () => {
    const [flat, topspin, backspin, sidespin] = (["flat", "topspin", "backspin", "sidespin"] as const).map((id) => throwBall(id));
    expect(topspin.touches[0].by).toBe("floor");
    expect(topspin.landing!.x).toBeGreaterThan(flat.landing!.x + 1);
    expect(backspin.minX).toBeLessThan(flat.landing!.x - 1);
    expect(Math.abs(sidespin.landing!.z - flat.landing!.z)).toBeGreaterThan(0.8);
  });

  it.each([["net", "net"], ["post", "post"], ["antenna", "antenna"], ["tape", "net"], ["max", "net"]] as const)("%s chạm đúng %s trước tiên", (id, surface) => {
    expect(throwBall(id).touches[0].by).toBe(surface);
  });

  it.each(["net", "max"] as const)("%s không xuyên qua lưới", (id) => {
    expect(throwBall(id).minX).toBeGreaterThan(-0.6);
  });

  it("thả rơi 2 m nảy lại 0,7–0,95 m", () => {
    const world = new PlaygroundWorld();
    world.runExperiment("drop");
    run(world, 1.05);
    expect(world.bounceHeight).toBeGreaterThan(0.7);
    expect(world.bounceHeight).toBeLessThan(0.95);
  });
});

describe("sân thử", () => {
  it.each(CLIPS.map(({ id }) => id))("%s chạy trọn vẹn rồi trả quyền điều khiển", (id) => {
    const world = new PlaygroundWorld();
    world.perform(id);
    run(world, 0.5);
    expect(world.player.layers.reduce((sum, { weight }) => sum + weight, 0)).toBeCloseTo(1, 5);
    run(world, 7);
    if (!world.action?.loop) expect(world.player.isBusy).toBe(false);
    const { x, z, yaw } = world.player.placement;
    expect([x, z, yaw].every(Number.isFinite)).toBe(true);
    expect(x).toBeGreaterThan(0.2);
    expect(x).toBeLessThan(12);
    expect(Math.abs(z)).toBeLessThan(7.5);
  });

  it("điểm chạm khớp vị trí bàn tay trong clip", () => {
    const def = CLIPS.find(({ id }) => id === "O07")!;
    const plan = planAction(def, getStation(def));
    const contact = def.ball!.contact!;
    const hand = toCourt(getStation(def), getTouchPoint(def, contact.by, contact.at));
    expect(plan.ball?.flights.at(-1)?.to.distanceTo(hand)).toBeLessThan(1e-6);
    expect(hand.y).toBeGreaterThan(2.8);
  });

  it.each([["E06", 0.58], ["E11", 0.75]] as const)("%s: hai lòng bàn tay gặp nhau", (id, time) => {
    const def = getClip(id);
    const { offset: [x, z], yaw = 0 } = def.partners![0];
    // Điểm chạm cách lòng bàn tay một bán kính bóng, nên hai điểm đối nhau cách đúng một đường kính.
    const mine = getTouchPoint(def, "rightPalm", time);
    const theirs = toCourt({ x, z, yaw: (yaw * Math.PI) / 180 }, mine);
    expect(Math.abs(mine.x - theirs.x)).toBeLessThan(0.05);
    expect(Math.abs(mine.z - theirs.z)).toBeLessThan(0.28);
  });

  it("đi lại không ra khỏi nửa sân nhà", () => {
    const world = new PlaygroundWorld();
    world.steer({ x: -1, z: 1, isSprinting: false, isCrouching: false });
    run(world, 6);
    expect(world.player.placement.x).toBeGreaterThan(0.4);
    // Dừng cách hàng rào bên hông (mép sàn) ít nhất một mét.
    expect(world.player.placement.z).toBeLessThan(FLOOR.width / 2 - 1);
    expect(world.player.placement.z).toBeGreaterThan(FLOOR.width / 2 - 1.5);
  });
});
