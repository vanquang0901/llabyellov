import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { FLOOR } from "@/features/arena/dimensions";
import { FIXED_STEP, isInBounds } from "@/features/ball/ball-simulation";
import type { ControlCue } from "@/features/gameplay/player-control";
import type { TargetState } from "@/features/gameplay/play-state";
import { capsule, type Collider } from "@/features/ball/colliders";
import { getContactPoint } from "@/features/player/solve-pose";
import type { FeedbackId, HitEvent } from "@/features/vfx/events";
import { getSolver, getTouchPoint } from "@/features/gameplay/clip-library";
import { FEEDS, type FeedId } from "./feeds";
import { predictFlight } from "@/features/gameplay/flight-path";
import { BOUNDS } from "@/features/gameplay/actor-motion";
import { FACING_NET, toCourt } from "@/features/gameplay/placement";
import { LANDING_HINT_SECONDS } from "@/features/gameplay/court";
import { PlaygroundWorld, type TouchEvent } from "./playground-world";
import { findSkill, getSwing, SKILLS, type Skill, type SkillKey } from "@/features/gameplay/skills";
import { getNetCrossing, planShot } from "@/features/gameplay/shot";
import { STAMINA_CONFIG } from "@/features/gameplay/stamina";
import { aimShot, getFacing } from "@/features/gameplay/strike";

const CROUCH_AND_RISE = 0.16 + 0.39;

/** Sân thử có ghi lại mọi cú chạm. */
function createRally() {
  const world = new PlaygroundWorld();
  // Bấm đòn nào ra đúng đòn đó và rơi đúng chỗ tính ra; phần tự chọn đòn và độ lệch có bài riêng.
  world.control.isContextual = false;
  world.control.random = () => 0;
  const hits: HitEvent[] = [];
  const praise: FeedbackId[] = [];
  const touches: (TouchEvent & { time: number })[] = [];
  const cues: ControlCue[] = [];
  world.onHit = (hit) => hits.push(hit);
  world.onFeedback = ({ id }) => praise.push(id);
  world.onTouch = (touch) => touches.push({ ...touch, time: world.now });
  world.control.onCue = (cue) => cues.push(cue);
  const run = (seconds: number, visit?: () => void) => {
    for (let i = 0; i < seconds / FIXED_STEP; i++) {
      visit?.();
      world.tick();
    }
  };
  return { world, control: world.control, hits, praise, touches, cues, run };
}

const getLanding = (touches: TouchEvent[]) => touches.find(({ isLanding }) => isLanding);

type Options = { offset?: number; power?: number; aside?: number; aim?: { x: number; z: number }; isAssisted?: boolean };

/**
 * Một người chơi máy: đứng đúng chỗ rồi thả chuột lệch `offset` giây so với nhịp chuẩn.
 * `isAssisted: false` là bỏ phần trợ giúp dành cho người ngồi trước máy, để thấy luật gốc.
 */
function play(skill: Skill, feed: FeedId, { offset = 0, power = 0.5, aside = 0, aim = { x: -6, z: 0 }, isAssisted = true }: Options = {}) {
  const rally = createRally();
  const { world, control, hits, run } = rally;
  control.isAssisted = isAssisted;
  control.aim = aim;
  if (skill.situation === "low") world.steer({ x: 0, z: 0, isSprinting: false, isCrouching: true });
  world.feed(feed);
  while (hits.length === 0) world.tick();

  const { path } = predictFlight(world.ball);
  const { def, contact, seconds } = getSwing(skill, skill.clips[0]);
  const isAirborne = skill.situation === "air";
  const reach = toCourt(
    { x: 0, z: 0, yaw: FACING_NET },
    isAirborne ? getContactPoint(getSolver(def).solve(contact.at), contact.by) : getTouchPoint(def, contact.by, contact.at),
  );
  const index = path.findIndex(({ y }, i) => i > 0 && y <= reach.y && path[i - 1].y > y);
  const contactAt = world.now + index * FIXED_STEP;
  world.player.moveTo({ x: path[index].x - reach.x, z: path[index].z - reach.z + aside, yaw: FACING_NET });

  const releaseAt = contactAt - seconds + offset;
  const steps = [
    { at: isAirborne ? contactAt - CROUCH_AND_RISE : Infinity, run: () => control.startJump() },
    { at: releaseAt - 0.2, run: () => { control.key = skill.key; control.press(skill.button); } },
    { at: releaseAt, run: () => { if (control.charge) control.charge.power = power; control.release(skill.button); } },
  ];
  run(6, () => {
    for (const step of steps) {
      if (world.now < step.at) continue;
      step.at = Infinity;
      step.run();
    }
  });
  return { ...rally, hit: hits.at(1), landing: getLanding(rally.touches)?.point };
}

const getSkill = (label: string) => SKILLS.find((skill) => skill.label === label)!;
/** Tự tung bóng rồi nhảy đập là một chuỗi nhiều lệnh, có bài riêng; các bài "một lần bấm" bỏ hai đòn đó ra. */
const isTossPlay = ({ situation, isToss }: Skill) => situation === "tossed" || isToss === true;

const PASS = getSkill("Đệm bóng");
const SPIKE = getSkill("Đập bóng");

describe("điểm rơi", () => {
  const RALLIES = FEEDS.filter(({ id }) => id !== "ball");

  it.each(RALLIES.map(({ id }) => id))("%s: vòng báo trùng chỗ bóng chạm sàn lần đầu", (feed) => {
    const { world, hits, touches, run } = createRally();
    for (let i = 0; i < 5; i++) {
      hits.length = touches.length = 0;
      world.player.moveTo({ x: 6, z: 0, yaw: FACING_NET });
      world.feed(feed);
      while (hits.length === 0) world.tick();
      const predicted = world.landing!;
      // Dời người chơi đi chỗ khác để bóng không đập trúng thân.
      world.player.moveTo({ x: 11, z: -6, yaw: FACING_NET });
      run(3);
      const landing = getLanding(touches)!;
      expect(landing.point.distanceTo(predicted.point)).toBeLessThan(1e-6);
      expect(predicted.inBounds).toBe(landing.inBounds);
    }
  });

  it("chỉ hiện 1,5 giây kể từ lúc đối thủ chạm bóng", () => {
    const { world, hits, run } = createRally();
    world.feed("free");
    while (hits.length === 0) {
      expect(world.visibleLanding).toBeNull();
      world.tick();
    }
    run(LANDING_HINT_SECONDS - 0.02);
    expect(world.visibleLanding).not.toBeNull();
    run(0.04);
    expect(world.ball.hasLanded).toBe(false);
    expect(world.visibleLanding).toBeNull();
    expect(world.landing).not.toBeNull();
  });

  it("chạm mép lưới thì điểm rơi được tính lại theo hướng mới", () => {
    const { world, touches, run } = createRally();
    world.runExperiment("tape");
    let latest: Vector3 | undefined;
    run(4, () => {
      if (!world.ball.hasLanded) latest = world.landing?.point.clone();
    });
    expect(touches[0].by).toBe("net");
    expect(getLanding(touches)!.point.distanceTo(latest!)).toBeLessThan(0.02);
  });

  it("không bao giờ chạm bóng đã nảy khỏi sàn", () => {
    const { world, control, hits, touches, run } = createRally();
    world.feed("free");
    while (!getLanding(touches)) world.tick();
    const { x, z } = world.ball.position;
    world.player.moveTo({ x: x + 0.7, z, yaw: FACING_NET });
    control.key = "Q";
    control.press("primary");
    run(0.1);
    control.release("primary");
    run(2);
    expect(hits).toHaveLength(1);
    expect(control.timing).toMatchObject({ result: "miss", reason: "late" });
  });

  it("bóng đã nảy rồi đụng trúng chân thì vẫn là bóng chết, không hiện vòng báo mới", () => {
    const { world, control, hits, touches, run } = createRally();
    world.feed("free");
    while (hits.length === 0) world.tick();
    const { point } = world.landing!;
    // Một ống chân đứng ngay sau điểm rơi, trên đường bóng nảy tới.
    world.setBodies([capsule("player", new Vector3(point.x + 0.45, 0, point.z), new Vector3(point.x + 0.45, 1.6, point.z), 0.12)]);
    world.player.moveTo({ x: point.x + 0.9, z: point.z, yaw: FACING_NET });
    while (!getLanding(touches)) world.tick();
    run(0.6, () => expect(world.visibleLanding).toBeNull());
    expect(touches.some(({ by }) => by === "player")).toBe(true);
    control.press("primary");
    run(0.1);
    control.release("primary");
    run(1);
    expect(hits).toHaveLength(1);
  });

  it("bóng do chính người chơi đánh đi thì không hiện vòng báo", () => {
    const { world, hits, run } = createRally();
    const seen = new Set<number>();
    const { world: played, hits: playedHits } = play(PASS, "free");
    expect(playedHits).toHaveLength(2);
    expect(played.visibleLanding).toBeNull();
    world.feed("serve");
    run(4, () => world.visibleLanding && seen.add(hits.length));
    expect([...seen]).toEqual([1]);
  });

  it("bóng sượt người chơi sau khi vòng báo đã tắt thì vòng báo không hiện lại", () => {
    const { world, hits, touches, run } = createRally();
    world.feed("free");
    while (hits.length === 0) world.tick();
    run(LANDING_HINT_SECONDS + 0.05);
    const { path } = predictFlight(world.ball);
    const { x, y, z } = path[Math.round(0.1 / FIXED_STEP)];
    world.setBodies([capsule("player", new Vector3(x + 0.05, y - 0.4, z - 0.15), new Vector3(x + 0.05, y, z - 0.15), 0.12)]);
    run(0.6, () => expect(world.visibleLanding).toBeNull());
    expect(touches.some(({ by }) => by === "player")).toBe(true);
  });

  it.each([["Space", "D02"], ["primary", "B03"]] as const)("ngắt bài diễn bằng %s khi bóng còn chờ (%s) thì không có vòng báo", (input, id) => {
    const { world, control, hits, run } = createRally();
    world.perform(id);
    run(0.1);
    expect(world.ball.state).toBe("held");
    if (input === "Space") control.startJump();
    else control.press(input);
    run(1, () => expect(world.visibleLanding).toBeNull());
    expect(hits).toHaveLength(0);
  });

  it.each(["rival", "player", "partner"] as const)("bóng sượt người %s ở gần lưới: chỉ đối thủ mới làm vòng báo hiện lại", (who) => {
    const { world, hits, run } = createRally();
    world.feed("free");
    while (hits.length === 0) world.tick();
    run(0.2);
    const { x, y, z } = predictFlight(world.ball).path[Math.round(0.1 / FIXED_STEP)];
    expect(x).toBeLessThan(0);
    if (who === "partner") world.partnerCount = 1;
    const toucher = { rival: world.rival, player: world.player, partner: world.partners[0] }[who];
    toucher.moveTo({ x, z, yaw: FACING_NET });
    world.setBodies([capsule("player", new Vector3(x + 0.05, y - 0.4, z - 0.15), new Vector3(x + 0.05, y, z - 0.15), 0.12)]);
    const { since } = world.landing!;
    run(0.4);
    if (who === "rival") expect(world.landing!.since).toBeGreaterThan(since);
    else expect(world.landing!.since).toBe(since);
  });

  it("bóng chạm sàn thì để lại vệt ở đúng chỗ đó, tới khi có quả bóng mới", () => {
    const { world, touches, run } = createRally();
    expect(world.ballMark).toBeNull();
    world.player.moveTo({ x: 8.5, z: -4, yaw: FACING_NET });
    world.feed("serve");
    expect(world.ballMark).toBeNull();
    run(8);
    const landing = getLanding(touches)!;
    expect(world.ballMark).toMatchObject({ x: landing.point.x, z: landing.point.z, inBounds: true });
    // Bóng nảy tiếp vẫn không dời vệt: vệt là của lần chạm sàn đầu tiên.
    expect(touches.filter(({ by }) => by === "floor").length).toBeGreaterThanOrEqual(1);
    world.feed("serve");
    expect(world.ballMark).toBeNull();
  });

  it("tự thả bóng thì không có vòng báo", () => {
    const { world, control, run } = createRally();
    world.feed("ball");
    run(0.3);
    control.key = "G";
    control.press("secondary");
    run(1.5, () => expect(world.visibleLanding).toBeNull());
    expect(world.carry).toBeNull();
  });

  it("bóng dội từ cột hay khán đài vào sân vẫn là bóng hỏng, không ai được khen", () => {
    const { world, touches, praise, run } = createRally();
    world.feed("free");
    while (world.landing === null) world.tick();
    // Một tấm chắn dựng sẵn trên đường bóng, đóng vai cột lưới.
    const { x, y, z } = predictFlight(world.ball).path[Math.round(0.5 / FIXED_STEP)];
    world.setBodies([capsule("post", new Vector3(x + 0.3, y - 1.5, z), new Vector3(x + 0.3, y + 1.5, z), 0.2, { restitution: 0.4 })]);
    expect(world.landing.inBounds).toBe(true);
    while (!touches.some(({ by }) => by === "post")) world.tick();
    // Điểm rơi được tính lại ngay khi bóng vừa rời cột.
    run(0.05);
    expect(world.landing?.inBounds).toBe(false);
    run(4);
    const landing = getLanding(touches)!;
    expect(landing.point.x).toBeLessThan(0);
    expect(landing.inBounds).toBe(false);
    expect(praise).toEqual([]);

    world.setBodies([]);
    world.reset();
    world.ball.launch({ position: new Vector3(4, 1, 0), velocity: new Vector3() });
    touches.length = 0;
    run(0.6);
    expect(touches.find(({ by }) => by === "floor")?.inBounds).toBe(true);
    world.feed("spike");
    run(1.9);
    expect(world.landing?.inBounds).toBe(true);
  });

  it("gọi quả mới thì vòng báo của quả cũ tắt ngay", () => {
    const { world, hits, run } = createRally();
    world.feed("spike");
    while (hits.length === 0) world.tick();
    run(0.1);
    expect(world.visibleLanding).not.toBeNull();
    world.feed("serve");
    expect(world.visibleLanding).toBeNull();
  });
});

describe("canh giờ và lực", () => {
  const BALL_SKILLS = SKILLS.filter((skill) => skill.situation !== "holding" && skill.kind !== "block" && !isTossPlay(skill));

  it.each(BALL_SKILLS.map((skill) => [`${skill.situation} ${skill.button} ${skill.key ?? "-"}: ${skill.label}`, skill] as const))("%s", (_name, skill) => {
    const feed = skill.situation === "air" ? "set" : skill.kind === "set" ? "free" : "serve";
    const { hit, control, world } = play(skill, feed);
    expect(control.timing).toMatchObject({ label: skill.label, result: "perfect" });
    expect(hit).toMatchObject({ kind: skill.kind, actor: 0, grade: "perfect" });
    expect(world.player.isBusy).toBe(false);
  });

  // Người chơi được nới nhịp: thả sớm 0,3 giây vẫn chờ được bóng, chỉ bị chấm là sớm; sớm tới nửa giây mới hụt.
  // Mốc chấm cũng nới 1,6 lần: lệch tới 0,08 giây là hoàn hảo, tới 0,16 giây là tốt.
  it.each([[-0.5, "miss"], [-0.3, "early"], [-0.2, "early"], [-0.12, "good"], [-0.06, "perfect"], [0, "perfect"], [0.06, "perfect"], [0.12, "good"], [0.2, "miss"]] as const)(
    "đệm bóng lệch %s giây thì %s",
    (offset, result) => {
      expect(play(PASS, "serve", { offset }).control.timing?.result).toBe(result);
    },
  );

  it("thả chuột đúng lúc bóng tới tay thì muộn nhưng vẫn chạm được", () => {
    const { hit, control } = play(PASS, "serve", { offset: 0.1 });
    expect(hit?.grade).toBe(control.timing?.result);
    expect(["good", "late"]).toContain(hit?.grade);
  });

  it("báo đúng lý do hụt", () => {
    expect(play(PASS, "spike", { offset: 0.17 }).control.timing).toMatchObject({ result: "miss", reason: "late" });
    expect(play(PASS, "serve", { offset: -0.5 }).control.timing).toMatchObject({ result: "miss", reason: "early" });
    const { world, control, run } = createRally();
    world.feed("free");
    run(0.5);
    control.press("primary");
    run(0.05);
    control.release("primary");
    expect(control.timing).toMatchObject({ result: "miss", reason: "early" });
  });

  it("đã tiếp đất thì không còn chạm được bóng trên không", () => {
    for (let releaseAfter = 0.2; releaseAfter < 1; releaseAfter += 0.02) {
      const { world, control, hits, run } = createRally();
      world.feed("set");
      while (hits.length === 0) world.tick();
      const { path } = predictFlight(world.ball);
      const top = path.findIndex(({ y }, i) => i > 0 && y < 2.9 && path[i - 1].y > y);
      world.player.moveTo({ x: path[top].x + 0.4, z: path[top].z, yaw: FACING_NET });
      run(top * FIXED_STEP - 0.8);
      control.startJump();
      const landAt = world.now + 0.16 + 0.78;
      run(releaseAfter - 0.1);
      control.press("primary");
      run(0.1);
      control.release("primary");
      let hitAt = -Infinity;
      run(1.5, () => {
        if (hits.at(1)?.kind === "spike" && hitAt < 0) hitAt = world.now;
      });
      expect(hitAt).toBeLessThanOrEqual(landAt + FIXED_STEP);
    }
  });

  it("đứng quá xa thì hụt dù đúng nhịp", () => {
    const { hit, control } = play(PASS, "serve", { aside: 1.8 });
    expect(hit).toBeUndefined();
    expect(control.timing).toMatchObject({ result: "miss", reason: "far" });
  });

  it("đập đúng nhịp thì sang sân đối phương, đập muộn thì bóng không sang được", () => {
    expect(play(SPIKE, "set", { power: 0.8 }).landing!.x).toBeLessThan(0);
    expect(play(SPIKE, "set", { power: 0.8, offset: 0.12, isAssisted: false }).landing!.x).toBeGreaterThan(0);
  });

  it("người chơi được nới: đập muộn 0,12 giây, máy thì hụt, người chơi vẫn chạm, được chấm tốt và bóng vẫn sang sân đối phương", () => {
    const [plain, eased] = [false, true].map((isAssisted) => play(SPIKE, "set", { power: 0.8, offset: 0.12, isAssisted }));
    expect(plain.control.timing?.result).toBe("miss");
    expect(eased.control.timing?.result).toBe("good");
    expect(eased.landing!.x).toBeLessThan(0);
    // Vẫn không bằng cú đúng nhịp: bóng đã rơi thấp hơn nên phải đi sâu hơn mới qua được lưới, và đi chậm hơn.
    const onBeat = play(SPIKE, "set", { power: 0.8 });
    expect(eased.landing!.x).toBeLessThan(onBeat.landing!.x - 0.2);
    expect(eased.hit!.outgoing.length()).toBeLessThan(onBeat.hit!.outgoing.length() - 1);
  });

  it("thả lệch nhịp như nhau thì bóng của người chơi lệch khỏi chỗ ngắm ít hơn bóng của máy", () => {
    const aim = { x: -6, z: 0 };
    const getMiss = (isAssisted: boolean, offset: number) => {
      const { x, z } = play(PASS, "serve", { offset, aim, isAssisted }).landing!;
      const onBeat = play(PASS, "serve", { aim, isAssisted }).landing!;
      return Math.hypot(x - onBeat.x, z - onBeat.z);
    };
    for (const offset of [-0.15, -0.1, 0.08]) {
      const [plain, eased] = [getMiss(false, offset), getMiss(true, offset)];
      expect(plain).toBeGreaterThan(0.4);
      expect(eased).toBeLessThan(plain * 0.5);
    }
  });

  it("đập mạnh, đúng nhịp thì được khen và ghi điểm", () => {
    expect(play(SPIKE, "set", { power: 0.9 }).praise).toEqual(["powerfulSpike", "pointScored"]);
    expect(play(SPIKE, "set", { power: 0.1 }).praise).not.toContain("powerfulSpike");
  });

  it("con trỏ chọn hướng, lực chọn quãng đường", () => {
    const from = { x: 6, z: 0 };
    const aims = [{ x: 3, z: 1.5 }, { x: 0, z: 3 }, { x: -6, z: 6 }];
    const targets = aims.map((aim) => aimShot(PASS, from, aim, 0.5).to);
    for (const [x, z] of targets) {
      expect(x).toBeCloseTo(targets[0][0], 6);
      expect(z).toBeCloseTo(targets[0][1], 6);
    }
    const lengths = [0, 0.5, 1].map((power) => {
      const [x, z] = aimShot(PASS, from, aims[0], power).to;
      return Math.hypot(x - from.x, z - from.z);
    });
    expect(lengths).toEqual([...lengths].sort((a, b) => a - b));
    expect(lengths[2]).toBeGreaterThan(lengths[0] * 3);
  });

  it("bấm sớm thì bóng đi dài và lệch trái, bấm muộn thì ngắn và lệch phải", () => {
    const from = { x: 6, z: 0 };
    const [early, exact, late] = [-0.15, 0, 0.15].map((error) => aimShot(PASS, from, { x: -6, z: 0 }, 0.4, error).to);
    expect(early[0]).toBeLessThan(exact[0]);
    expect(late[0]).toBeGreaterThan(exact[0]);
    // Người chơi nhìn về phía -X nên bên trái là +Z.
    expect(early[1]).toBeGreaterThan(0.3);
    expect(late[1]).toBeLessThan(-0.3);
  });

  it.each(SKILLS.filter(({ kind }) => kind !== "block" && kind !== "catch").map((skill) => [`${skill.situation} ${skill.label}`, skill] as const))(
    "%s: mức lực nào cũng cho đường bóng hợp lý",
    (_name, skill) => {
      const { config } = new PlaygroundWorld();
      const isAttack = skill.situation === "air" && skill.kind !== "set";
      const from = new Vector3(skill.situation === "holding" ? 9.6 : isAttack ? 1.2 : 5, skill.situation === "ground" ? 0.8 : 2.8, 0.5);
      for (let power = 0; power <= 1.001; power += 0.05) {
        const shot = aimShot(skill, from, { x: -6, z: 1 }, power);
        const { velocity, spin, float } = planShot(from, shot, config, 2.43);
        const peak = from.y + Math.max(0, velocity.y) ** 2 / 19.62;
        expect(velocity.length()).toBeLessThan(34);
        expect(peak).toBeLessThan(9);
        if (shot.to[0] >= 0) continue;
        const crossing = getNetCrossing(from, velocity, 4, config, spin, float);
        expect(crossing).toBeGreaterThan(2.43);
      }
    },
  );

  it.each([["Chuyền cao tay", 2, 2.3], ["Đệm bóng", 3, 0.9]] as const)("%s cách lưới %i m: lực vừa đủ sang lưới thì bóng sang thật, không rúc lưới", (label, x, height) => {
    const { world } = createRally();
    const from = new Vector3(x, height, 0);
    let crossings = 0;
    for (let percent = 0; percent <= 100; percent += 2) {
      const shot = aimShot(getSkill(label), from, { x: -6, z: 0 }, percent / 100);
      if (shot.to[0] >= 0) continue;
      crossings++;
      expect(world.preview(from, shot).landing!.point.x, `lực ${percent}%`).toBeLessThan(0);
    }
    expect(crossings).toBeGreaterThan(20);
  });

  it("cú đập không thể quay ngược về sân nhà", () => {
    for (const aim of [{ x: 9, z: 0 }, { x: 5, z: 4 }, { x: 2, z: -4 }]) {
      expect(aimShot(SPIKE, { x: 1, z: 0 }, aim, 0.3).to[0]).toBeLessThan(0);
    }
  });

  it("chuyền ngược thì quay lưng về phía bóng bay", () => {
    const [from, aim] = [{ x: 3, z: 0 }, { x: 3, z: 4 }];
    const front = getFacing(getSkill("Chuyền cao tay"), from, aim) - FACING_NET;
    const back = getFacing(getSkill("Chuyền ngược"), from, aim) - FACING_NET;
    expect(Math.sign(front)).toBe(-Math.sign(back));
  });

  it("người chơi chạy đà rồi nhảy thì đà chạy cộng vào lực: gõ chuột một cái cũng ra cú đập mạnh; đứng nhảy tại chỗ, đòn không phải đập, hay là máy thì không", () => {
    const IDLE = { x: 0, z: 0, isSprinting: false, isCrouching: false };
    /** Chạy về phía lưới `seconds` giây, nhảy, rồi giữ chuột 0,06 giây: lực trên thanh lực lúc đó. */
    const charge = (seconds: number, { isAssisted = true, key = null as SkillKey | null, x = -1 } = {}) => {
      const { world, control, run } = createRally();
      control.isAssisted = isAssisted;
      world.player.moveTo({ x: 7, z: 0, yaw: FACING_NET });
      run(seconds, () => world.steer({ ...IDLE, x }));
      control.startJump();
      world.steer(IDLE);
      run(0.2);
      control.key = key;
      control.press("primary");
      run(0.06);
      const state = control.getState().charge!;
      return { label: state.label, power: state.power, raw: control.charge!.power };
    };
    const [standing, running] = [charge(0), charge(0.7)];
    expect(standing).toMatchObject({ label: "Đập bóng", power: standing.raw });
    expect(standing.power).toBeCloseTo(0.2, 1);
    // Chạy hết đà: cộng nửa thanh lực, nên gõ nhẹ đã vào mức Mạnh mà chưa tới mức quá tay.
    expect(running.raw).toBeCloseTo(standing.raw, 2);
    expect(running.power).toBeCloseTo(standing.power + 0.5, 2);
    expect(running.power).toBeGreaterThan(0.6);
    expect(running.power).toBeLessThanOrEqual(0.85);
    // Mới chạy được vài bước thì chỉ cộng một phần.
    const jogging = charge(0.05).power;
    expect(jogging).toBeGreaterThan(standing.power + 0.05);
    expect(jogging).toBeLessThan(running.power - 0.05);
    // Chạy lùi ra xa lưới không phải là chạy đà.
    expect(charge(0.7, { x: 1 }).power).toBeCloseTo(standing.power, 2);
    // Nhảy chuyền cần lực chính xác để chọn quãng đường, nên không được cộng; máy thì tự canh được lực.
    expect(charge(0.7, { key: "Q" })).toMatchObject({ label: "Nhảy chuyền", power: running.raw });
    expect(charge(0.7, { isAssisted: false }).power).toBeCloseTo(standing.power, 2);
  });

  it("giữ chuột lâu thì lực tăng dần rồi giữ ở mức đầy", () => {
    const { control, run } = createRally();
    control.key = "Q";
    control.press("primary");
    run(0.3);
    const partial = control.charge!.power;
    expect(partial).toBeGreaterThan(0.2);
    expect(partial).toBeLessThan(0.5);
    run(2);
    expect(control.charge!.power).toBe(1);
  });
});

describe("vòng ngắm", () => {
  it.each(SKILLS.filter((skill) => skill.kind === "serve" && !isTossPlay(skill)).map((skill) => [skill.label, skill] as const))("%s: vòng ngắm trùng chỗ bóng rơi", (_label, skill) => {
    const { world, control, touches, run } = createRally();
    world.feed("ball");
    run(0.2);
    control.key = skill.key;
    control.press("primary");
    control.charge!.power = 0.6;
    control.release("primary");
    run(0.3);
    const to = control.getTarget().preview!.landing;
    let isPressed = false;
    run(7, () => {
      const { serve } = control as unknown as { serve: { contactAt: number } | null };
      if (isPressed || !serve || world.now < serve.contactAt - 0.04) return;
      isPressed = true;
      control.press("primary");
    });
    const { point } = getLanding(touches)!;
    expect(Math.hypot(point.x - to.x, point.z - to.z)).toBeLessThan(0.3);
  });

  it.each(["Đệm bóng", "Lao cứu bóng", "Cứu sát sàn", "Trượt cứu bóng"])("%s: vòng ngắm gần đúng chỗ bóng rơi", (label) => {
    const { world, control, touches, run } = createRally();
    const skill = getSkill(label);
    world.player.moveTo({ x: 7, z: -5, yaw: FACING_NET });
    control.aim = { x: -6, z: -5 };
    control.key = skill.key;
    control.press(skill.button);
    control.charge!.power = 0.6;
    const { path: [from], landing: to } = control.getTarget().preview!;
    const { def, contact } = getSwing(skill, skill.clips[0]);
    const reach = toCourt(world.player.placement, getTouchPoint(def, contact.by, contact.at));
    expect(Math.hypot(from.x - reach.x, from.z - reach.z)).toBeLessThan(0.1);
    expect(to.x).toBeLessThan(from.x);
    control.release(skill.button);
    run(0.1);
    expect(touches).toHaveLength(0);
  });
});

describe("tổ hợp phím", () => {
  it("mỗi tổ hợp chỉ ứng với một kỹ năng", () => {
    const combos = SKILLS.map(({ situation, button, key }) => `${situation}/${button}/${key}`);
    expect(new Set(combos).size).toBe(combos.length);
  });

  it.each([["F", "primary", "Lao cứu bóng"], ["Q", "secondary", "Chuyền bóng cao"]] as const)("nhả phím %s trước chuột một nhịp vẫn ra đúng kỹ năng", (key, button, label) => {
    const { control } = play(getSkill(label), "free");
    expect(control.timing?.label).toBe(label);
    const { world, control: other, run } = createRally();
    other.key = key;
    other.press(button);
    run(0.3);
    other.key = null;
    run(0.03);
    world.feed("free");
    run(0.1);
    other.release(button);
    expect(other.timing?.label).toBe(label);
  });

  it("gõ phím cách rồi giữ chuột lâu vẫn là phát bóng nhảy", () => {
    const { world, control, run } = createRally();
    world.feed("ball");
    control.key = "Space";
    control.press("primary");
    run(0.2);
    control.key = null;
    run(0.4);
    control.release("primary");
    run(0.1);
    expect(world.player.current?.def.id).toBe("SV06");
  });

  it("đang lấy lực trên sàn mà nhảy lên thì thành đập, hoặc thành chắn nếu là nút phụ", () => {
    const { world, control, run } = createRally();
    world.player.moveTo({ x: 7, z: -5, yaw: FACING_NET });
    control.press("primary");
    run(0.2);
    control.startJump();
    run(0.3);
    control.release("primary");
    run(0.05);
    expect(world.player.current?.def.id).toBe("O07");
    run(2);
    world.player.moveTo({ x: 0.8, z: -5, yaw: FACING_NET });
    control.key = "T";
    control.press("secondary");
    run(0.2);
    control.startJump();
    run(0.3);
    control.release("secondary");
    run(0.05);
    expect(world.player.current?.def.id).toBe("B03");
    expect(control.timing).toBeNull();
  });

  it("nhảy rồi nút chính là đập, nút phụ là chắn", () => {
    const { control, run } = createRally();
    control.key = "Space";
    control.startJump();
    expect(control.getSkill("primary")?.label).toBe("Đập bóng");
    expect(control.getSkill("secondary")?.label).toBe("Nhảy chắn");
    run(1.4);
    expect(control.getSkill("primary")?.label).toBe("Đệm bóng");
  });

  it("nút phụ không kèm phím trên sàn để dành cho xoay góc nhìn", () => {
    const { world, control } = createRally();
    world.perform("O07");
    control.press("secondary");
    expect(control.charge).toBeNull();
    expect(world.action?.id).toBe("O07");
    expect(findSkill("ground", "secondary", null)).toBeNull();
  });

  it("nhảy cao như mẫu, tiếp đất rồi đi lại được", () => {
    const { world, control, run } = createRally();
    control.startJump();
    let peak = 0;
    run(1.6, () => (peak = Math.max(peak, world.player.airLift ?? 0)));
    expect(peak).toBeCloseTo(0.746, 2);
    expect(world.player.isBusy).toBe(false);
  });

  it("vung tay không bóng vẫn diễn trọn động tác", () => {
    const { world, control, run } = createRally();
    control.key = "F";
    control.press("primary");
    run(0.2);
    control.release("primary");
    run(0.1);
    expect(world.player.isBusy).toBe(true);
    run(5);
    expect(world.player.isBusy).toBe(false);
  });
});

describe("chắn bóng", () => {
  /** Chỗ bóng đi qua lưới khi không có ai chắn. */
  const getLane = (x: number) => {
    const { world, hits } = createRally();
    world.player.moveTo({ x, z: -2.57, yaw: FACING_NET });
    world.feed("spike");
    while (hits.length === 0) world.tick();
    return predictFlight(world.ball).path.find((point) => point.x > 0.35)!;
  };

  /** Đứng trước mặt người đập, giơ tay lệch `aside` mét so với đường bóng. */
  const block = ({ aside = 0, delay = 0, key = null as SkillKey | null, isReady = false, watch = undefined as ((rally: ReturnType<typeof createRally>) => void) | undefined } = {}) => {
    const rally = createRally();
    const { world, control, run } = rally;
    const place = () => world.player.moveTo({ x: 0.75, z: -2.57 + aside, yaw: FACING_NET });
    if (isReady) place();
    world.feed("spike");
    place();
    const contactAt = world.now + 1.79;
    let isJumping = false;
    run(5, () => {
      watch?.(rally);
      if (isJumping || world.now < contactAt - 0.46 + delay) return;
      isJumping = true;
      control.startJump();
      control.key = key;
      control.press("secondary");
      control.release("secondary");
    });
    return { ...rally, hit: rally.hits.at(1), landing: getLanding(rally.touches)?.point };
  };

  it("đúng chỗ, đúng lúc thì bóng dội lại sân đối phương", () => {
    const { hit, landing, praise } = block();
    expect(hit).toMatchObject({ kind: "block", actor: 0 });
    expect(landing!.x).toBeLessThan(0);
    expect(praise).toContain("successfulBlock");
  });

  it("diễn xong động tác mẫu thì trở lại chơi tự do", () => {
    const { world, run } = createRally();
    world.perform("B03");
    expect(world.action?.id).toBe("B03");
    run(8);
    expect(world.action).toBeNull();
  });

  it("tay đã vươn qua lưới thì cú chắn vẫn được tính là đưa bóng sang sân bên kia", () => {
    const { world, hits, praise, run } = createRally();
    world.perform("B03");
    run(6);
    expect(hits.find(({ kind }) => kind === "block")!.point.x).toBeLessThan(0);
    expect(praise).toEqual(["successfulBlock", "pointScored"]);
  });

  it("đứng sẵn ở lưới, nhảy đúng lúc thì được chấm cao hơn nhảy lệch", () => {
    const { y, z } = getLane(0.75);
    expect(y).toBeGreaterThan(2.6);
    const aside = z + 2.57;
    expect(block({ isReady: true, aside }).hit?.grade).toBe("perfect");
    expect(["perfect", "good"]).toContain(block({ isReady: true, aside, key: "E" }).hit?.grade);
    for (const delay of [-0.35, 0.3]) expect(block({ isReady: true, aside, delay }).hit?.grade).not.toBe("perfect");
  });

  it("chắn giảm lực chỉ chạm bóng một lần", () => {
    expect(block({ key: "E" }).hits).toHaveLength(2);
    expect(block({ key: "E", isReady: true }).hits).toHaveLength(2);
  });

  it.each(["E", "T", null] as const)("nút phụ bấm trước phím cách một nhịp, đang giữ phím %s, vẫn giơ tay chắn", (key) => {
    const { world, control, run } = createRally();
    world.player.moveTo({ x: 0.8, z: 0, yaw: FACING_NET });
    control.key = key;
    control.press("secondary");
    run(0.02);
    control.startJump();
    // Không kèm phím thì lần bấm trên sàn là xoay góc nhìn, phần chuột sẽ gọi lại sau khi nhảy.
    if (!key) control.press("secondary");
    run(0.02);
    expect(control.charge).toBeNull();
    run(0.4);
    expect(world.player.current?.def.group).toBe("block");
  });

  it("đang giơ tay chắn mà bóng tới thì thấy trước đường bóng bật ra, không kèm vòng sai số", () => {
    const aside = getLane(0.75).z + 2.57;
    const seen: { target: TargetState; accuracy: unknown }[] = [];
    const { hit, landing } = block({
      isReady: true, aside,
      watch: ({ control, hits }) => {
        if (control.isBlocking && hits.length < 2) seen.push({ target: control.getTarget(), accuracy: control.getState().accuracy });
      },
    });
    expect(hit).toMatchObject({ kind: "block", grade: "perfect" });
    const shown = seen.filter(({ target }) => target.preview);
    // Cú đập chỉ mất vài phần trăm giây để tới lưới, nên đường bóng bật ra chỉ kịp hiện trong chừng đó.
    expect(shown.length).toBeGreaterThan(5);
    for (const { target, accuracy } of shown) {
      expect(target.preview).toMatchObject({ radius: 0, inBounds: true });
      expect(target.preview!.path.length).toBeGreaterThan(10);
      expect(accuracy).toBeNull();
    }
    const predicted = shown.at(-1)!.target.preview!.landing;
    expect(predicted.x).toBeLessThan(0);
    expect(Math.hypot(predicted.x - landing!.x, predicted.z - landing!.z)).toBeLessThan(0.5);
  });

  it("giơ tay chắn khi không có bóng tới thì chỉ có chỗ ngắm, theo vùng hợp lệ của cú chắn", () => {
    const { world, control, run } = createRally();
    world.player.moveTo({ x: 0.8, z: 0, yaw: FACING_NET });
    control.aim = { x: -0.2, z: 1 };
    control.startJump();
    control.press("secondary");
    run(0.4);
    expect(control.isBlocking).toBe(true);
    // Cú chắn được rơi sát lưới hơn cú đập (2,5 m), nên chỗ ngắm phải tính theo cú chắn.
    expect(control.getTarget()).toMatchObject({ preview: null, target: { x: -1, z: 1 } });
    expect(control.getState().accuracy).toBeNull();
  });

  it("chắn trúng bóng thì tốn thêm một ít sức ngoài phần đã tốn cho cú nhảy", () => {
    const aside = getLane(0.75).z + 2.57;
    let [last, cost, jumpCost] = [1, NaN, NaN];
    const { hit } = block({
      isReady: true, aside,
      watch: ({ control, hits, cues }) => {
        const { value } = control.stamina;
        if (cues.includes("jump") && Number.isNaN(jumpCost)) jumpCost = last - value;
        if (hits.length === 2 && Number.isNaN(cost)) cost = last - value;
        last = value;
      },
    });
    expect(hit?.kind).toBe("block");
    // Đứng yên thì mỗi bước còn hồi lại một chút, nên phần mất đo được hụt đi chừng đó.
    expect(jumpCost).toBeCloseTo(STAMINA_CONFIG.jump, 2);
    expect(cost).toBeCloseTo(STAMINA_CONFIG.hit.block, 2);
  });

  it("nhảy quá muộn hoặc đứng lệch thì bóng qua", () => {
    expect(block({ delay: 0.5 }).hit).toBeUndefined();
    expect(block({ aside: 1 }).hit).toBeUndefined();
  });

  it("chắn giảm lực thì bóng bổng về sân nhà cho đồng đội", () => {
    const { hit, landing } = block({ key: "E" });
    expect(hit?.kind).toBe("block");
    expect(landing!.x).toBeGreaterThan(1);
  });
});

describe("phát bóng", () => {
  const SERVES = SKILLS.filter((skill) => skill.kind === "serve" && !isTossPlay(skill));

  /** `offset` là độ lệch của lần bấm thứ hai; null là không bấm. `bodies` là vật cản dựng thêm trên sân, `random` là nguồn ngẫu nhiên cho độ lệch. */
  const serve = (skill: Skill, offset: number | null, power = 0.7, bodies: Collider[] = [], random?: () => number) => {
    const rally = createRally();
    const { world, control, run } = rally;
    if (random) control.random = random;
    world.setBodies(bodies);
    world.feed("ball");
    run(0.3);
    control.aim = { x: -6, z: 0 };
    control.key = skill.key;
    control.press("primary");
    run(0.2);
    if (control.charge) control.charge.power = power;
    control.release("primary");
    const { def, contact } = getSwing(skill, skill.clips[0]);
    const release = def.ball!.hold!.release!;
    const contactAt = world.now + contact.at - Math.max(0, release - 0.3);
    let isPressed = false;
    run(7, () => {
      if (offset === null || isPressed || world.now < contactAt - 0.04 + offset) return;
      isPressed = true;
      control.press("primary");
      control.release("primary");
    });
    return { ...rally, landing: getLanding(rally.touches) };
  };

  it.each(SERVES.map((skill) => [skill.label, skill] as const))("%s: đúng nhịp thì vào sân đối phương", (_label, skill) => {
    const { hits, landing, praise, world } = serve(skill, 0);
    expect(hits[0]).toMatchObject({ kind: "serve", grade: "perfect" });
    expect(landing).toMatchObject({ inBounds: true });
    expect(landing!.point.x).toBeLessThan(-1);
    expect(praise).toEqual(["perfectServe", "ace"]);
    expect(world.player.isBusy).toBe(false);
  });

  it.each(SERVES.map((skill) => [skill.label, skill] as const))("%s: có nhảy thì nghe tiếng bật lên rồi mới tới tiếng tiếp đất", (_label, skill) => {
    const { cues } = serve(skill, 0);
    const { jumps } = getSwing(skill, skill.clips[0]).def;
    expect(cues.filter((cue) => cue === "jump" || cue === "land")).toEqual(jumps ? ["jump", "land"] : []);
  });

  it("tự tung bóng ở sân thử: tung, chạy đà, nhảy rồi đập thì thành cú phát vào sân đối phương; không đập thì bóng rơi xuống và hết lượt", () => {
    /** Giữ phím tung bóng rồi thả chuột; `hits` là có nhảy lên đập hay không. */
    const tossAndHit = (isHitting: boolean) => {
      const rally = createRally();
      const { world, control, run, hits } = rally;
      world.feed("ball");
      run(0.3);
      control.aim = { x: -6, z: 0 };
      control.key = "F";
      control.press("primary");
      expect(control.getState().charge?.label).toBe("Tung bóng");
      control.charge!.power = 0.8;
      control.release("primary");
      control.key = null;
      let contactAt = Infinity;
      let [hasJumped, hasPressed, hasReleased] = [false, false, false];
      run(6, () => {
        if (hits.length > 0 || control.situation !== "tossed" || !isHitting) return;
        if (contactAt === Infinity) {
          const path = world.getPath();
          contactAt = world.now + (path.findIndex(({ y }, i) => i > 0 && y <= 3 && path[i - 1].y > 3) + 1) * FIXED_STEP;
        }
        world.steer({ x: !hasJumped && world.now >= contactAt - 0.88 ? -1 : 0, z: 0, isSprinting: false, isCrouching: false });
        if (!hasJumped && world.now >= contactAt - 0.58) {
          hasJumped = true;
          control.startJump();
        }
        if (!hasPressed && world.now >= contactAt - 0.4) {
          hasPressed = true;
          control.press("primary");
        }
        if (hasPressed && !hasReleased && world.now >= contactAt - 0.1) {
          hasReleased = true;
          if (control.charge) control.charge.power = 0.8;
          control.release("primary");
        }
      });
      return { ...rally, landing: getLanding(rally.touches) };
    };

    const served = tossAndHit(true);
    expect(served.hits).toHaveLength(1);
    expect(served.hits[0]).toMatchObject({ kind: "serve" });
    expect(["perfect", "good"]).toContain(served.hits[0].grade);
    expect(served.hits[0].outgoing.length()).toBeGreaterThan(20);
    expect(served.landing).toMatchObject({ inBounds: true });
    expect(served.landing!.point.x).toBeLessThan(-1);
    expect(served.cues.filter((cue) => cue === "jump" || cue === "land")).toEqual(["jump", "land"]);
    expect(served.control.situation).toBe("ground");

    const dropped = tossAndHit(false);
    expect(dropped.hits).toEqual([]);
    expect(dropped.landing!.point.x).toBeGreaterThan(8);
    expect(dropped.control.situation).toBe("ground");
    expect(dropped.world.isBallDead).toBe(true);
  });

  it("bấm lần hai lệch nhịp thì bị chấm đúng mức lệch, bóng đi dài hơn và rải rộng hơn cú đúng nhịp", () => {
    const [skill] = SERVES;
    expect(skill.label).toBe("Phát bóng cao tay");
    /** Nguồn ngẫu nhiên đẩy bóng ra đúng mép vòng sai số, về phía +Z. */
    const toEdge = () => {
      let calls = 0;
      return () => [0.25, 0.9999][calls++ % 2];
    };
    /** Chỗ rơi khi không lệch và quãng bị đẩy đi khi lệch hết cỡ. */
    const measure = (offset: number) => {
      const [clean, wild] = [serve(skill, offset, 0.5), serve(skill, offset, 0.5, [], toEdge())];
      const [from, to] = [clean.landing!.point, wild.landing!.point];
      return { ...clean, point: from, scatter: Math.hypot(to.x - from.x, to.z - from.z) };
    };
    const onBeat = measure(0);
    expect(onBeat.hits[0].grade).toBe("perfect");
    expect(onBeat.scatter).toBeCloseTo(0.5, 2);

    // Mốc chấm của người chơi nới 1,6 lần: lệch 0,12 giây vẫn là tốt, sớm 0,3 giây mới bị chấm là sớm.
    for (const [offset, grade, spread] of [[-0.3, "early", 2.2], [-0.12, "good", 1.5], [0.12, "good", 1.5]] as const) {
      const { hits, control, praise, point, scatter } = measure(offset);
      expect(hits[0]).toMatchObject({ kind: "serve", grade });
      expect(control.timing).toMatchObject({ label: skill.label, result: grade });
      expect(control.timing!.error).toBeCloseTo(offset, 2);
      expect(praise).not.toContain("perfectServe");
      // Lệch nhịp thì vòng sai số của cú đánh thật rộng ra theo mức chấm.
      expect(scatter).toBeCloseTo(0.5 * spread, 1);
      // Bấm sớm thì bóng đi dài hơn, bấm muộn thì ngắn lại.
      if (offset < 0) expect(point.x).toBeLessThan(onBeat.point.x - 0.3);
      else expect(point.x).toBeGreaterThan(onBeat.point.x + 0.3);
    }
  });

  it("lực quá tay thì ra ngoài và không được khen", () => {
    const { landing, praise } = serve(SERVES[0], 0, 1);
    expect(landing?.inBounds).toBe(false);
    expect(praise).toEqual([]);
  });

  it("phát trúng hàng rào rồi dội ngược vào sân thì không được khen", () => {
    // Một đoạn hàng rào dựng sẵn trên đường bóng, thấp hơn lưới nên không đổi cách tính cú phát.
    const fence = [capsule("barrier", new Vector3(-5.2, 0, 0), new Vector3(-5.2, 2, 0), 0.3, { restitution: 0.5 })];
    const { hits, touches, landing, praise } = serve(SERVES.find(({ key }) => key === "T")!, 0, 0.8, fence);
    expect(hits[0]).toMatchObject({ kind: "serve", grade: "perfect" });
    expect(touches.some(({ by }) => by === "barrier")).toBe(true);
    expect(isInBounds(landing!.point)).toBe(true);
    expect(landing!.point.x).toBeLessThan(0);
    expect(landing!.inBounds).toBe(false);
    expect(praise).not.toContain("ace");
  });

  it("không bấm lần hai thì bóng tung rơi xuống sàn", () => {
    const { hits, control, landing } = serve(SERVES[0], null);
    expect(hits).toHaveLength(0);
    expect(control.timing).toMatchObject({ result: "miss", reason: "unhit" });
    expect(landing!.point.x).toBeGreaterThan(8);
  });

  it("nhảy phát vẫn bật lên từ sau vạch cuối sân", () => {
    const { world, control, run } = createRally();
    world.feed("ball");
    control.key = "Space";
    control.press("primary");
    control.release("primary");
    let takeoffAt = Infinity;
    run(4, () => {
      const { current, placement } = world.player;
      const jump = current?.def.jumps?.[0];
      if (jump && takeoffAt === Infinity && current.time >= jump.takeoff) takeoffAt = placement.x;
    });
    expect(takeoffAt).toBeGreaterThan(9);
    expect(takeoffAt).toBeLessThan(10);
  });
});

describe("giới hạn sân", () => {
  /** Quãng dời xa nhất trong một bước và chỗ gần lưới nhất. */
  const track = (world: PlaygroundWorld, run: (seconds: number, visit?: () => void) => void, seconds: number) => {
    let [step, minX] = [0, Infinity];
    let last = { ...world.player.placement };
    run(seconds, () => {
      const { x, z } = world.player.placement;
      step = Math.max(step, Math.hypot(x - last.x, z - last.z));
      minX = Math.min(minX, x);
      last = { ...world.player.placement };
    });
    return { step, minX };
  };

  it.each([["F", "primary"], ["F", "secondary"], ["G", "primary"], ["T", "primary"]] as const)("%s + nút %s sát lưới không xuyên qua lưới, không giật về", (key, button) => {
    const { world, control, run } = createRally();
    world.player.moveTo({ x: 0.8, z: 0, yaw: FACING_NET });
    control.key = key;
    control.press(button);
    run(0.1);
    control.release(button);
    const { step, minX } = track(world, run, 5);
    expect(minX).toBeGreaterThan(0.2);
    expect(step).toBeLessThan(0.05);
  });

  it.each(["Space", "R", "T"] as const)("phát nhảy (%s) từ gần lưới thì dừng lại trước lưới", (key) => {
    const { world, control, run } = createRally();
    world.feed("ball");
    world.player.moveTo({ x: 2, z: 0, yaw: FACING_NET });
    control.key = key;
    control.press("primary");
    control.release("primary");
    const { step, minX } = track(world, run, 4);
    expect(minX).toBeGreaterThanOrEqual(BOUNDS.minX);
    expect(step).toBeLessThan(0.05);
  });

  it.each([["trái", 0, 1], ["phải", 0, -1], ["sau", 1, 0]] as const)("lao sang %s nhiều lần liền thì dừng lại trước hàng rào", (_label, x, z) => {
    const { world, control, run } = createRally();
    // Xuất phát từ đúng mép vùng đi lại, cú lao đầu vẫn phải trườn đi được.
    const start = { x: x ? BOUNDS.maxX : 6, z: z * BOUNDS.maxZ };
    world.player.moveTo({ ...start, yaw: FACING_NET });
    for (let i = 0; i < 6; i++) {
      control.dive({ x, z });
      run(4);
      expect(world.player.isBusy).toBe(false);
      const { placement } = world.player;
      // Hàng rào đứng ở mép sàn: x = 13,5 và |z| = 9.
      expect(placement.x).toBeLessThan(FLOOR.length / 2 - 0.15);
      expect(Math.abs(placement.z)).toBeLessThan(FLOOR.width / 2 - 0.25);
      if (i === 0 && z) expect(Math.abs(placement.z - start.z)).toBeGreaterThan(0.5);
    }
  });

  it.each(["Space", "R", "T"] as const)("phát nhảy (%s) luôn bật lên từ sau vạch cuối sân, đứng sát vạch thì bước đà ngắn lại chứ không bị giật lùi", (key) => {
    const takeOff = (startX?: number) => {
      const { world, control, run } = createRally();
      world.feed("ball");
      if (startX) world.player.moveTo({ x: startX, z: 0, yaw: FACING_NET });
      const from = world.player.placement.x;
      control.key = key;
      control.press("primary");
      control.release("primary");
      let [takeoffX, step, last] = [Infinity, 0, from];
      run(4, () => {
        const { current, placement } = world.player;
        const jump = current?.def.jumps?.[0];
        if (jump && takeoffX === Infinity && current.time >= jump.takeoff) takeoffX = placement.x;
        step = Math.max(step, Math.abs(placement.x - last));
        last = placement.x;
      });
      return { from, takeoffX, step, landedX: world.player.placement.x };
    };
    // Từ chỗ phát mặc định thì chạy đà trọn vẹn như mẫu.
    const usual = takeOff();
    expect(usual.takeoffX).toBeGreaterThan(9);
    expect(usual.from - usual.takeoffX).toBeGreaterThan(1.3);
    // Đi lên sát vạch rồi mới phát: vẫn không giậm nhảy trong sân.
    const close = takeOff(9.25);
    expect(close.takeoffX).toBeGreaterThan(9);
    expect(close.takeoffX).toBeLessThanOrEqual(close.from);
    expect(close.step).toBeLessThan(0.05);
    // Quãng bay sau khi giậm nhảy vẫn như mẫu, nên tiếp đất trong sân là hợp lệ.
    expect(close.takeoffX - close.landedX).toBeCloseTo(usual.takeoffX - usual.landedX, 2);
  });

  it("đang nhặt bóng mà gọi quả mới thì được tự do ngay", () => {
    const { world, control, run } = createRally();
    world.player.moveTo({ x: 6, z: 1, yaw: FACING_NET });
    control.press("primary");
    run(0.05);
    expect(world.player.isBusy).toBe(true);
    world.feed("spike");
    run(0.02);
    expect(world.player.isBusy).toBe(false);
  });

  it("gọi quả mới khi đối thủ đang cầm bóng không cắt cú nhảy của mình", () => {
    const { world, control, run } = createRally();
    world.feed("serve");
    control.startJump();
    run(0.4);
    const lift = world.player.airLift!;
    world.feed("spike");
    run(0.01);
    expect(world.player.airLift).toBeGreaterThan(lift - 0.1);
  });

  it("đồng đội không chuyền được bóng mà người chơi đã đánh đi", () => {
    const { world, control, hits, run } = createRally();
    world.feed("set");
    world.player.moveTo({ x: 5.5, z: 0, yaw: FACING_NET });
    control.key = "Q";
    run(0.2);
    control.press("primary");
    run(0.15);
    control.release("primary");
    run(3);
    if (hits[0]?.actor === 0) expect(hits).toHaveLength(1);
    else expect(hits[0].actor).toBe(1);
    for (const { actor, point } of hits) {
      const { x, z } = world.actors[actor].placement;
      if (actor === 1) expect(Math.hypot(point.x - x, point.z - z)).toBeLessThan(1);
    }
  });

  it("đạp lên quả bóng đang nằm thì bóng không lún xuống sàn", () => {
    const { world, run } = createRally();
    const [from, to] = [new Vector3(5, 0.12, 1.6), new Vector3(5, 0.6, 1.6)];
    const foot = capsule("player", from, to, 0.09, { velocityAt: (_point, out) => out.set(-3, -2, 0) });
    world.setBodies([foot]);
    run(3, () => {
      from.x = to.x = Math.max(3.4, from.x - 3 * FIXED_STEP);
      from.y = 0.12 + 0.1 * Math.abs(Math.sin(world.now * 12));
      expect(world.ball.position.y).toBeGreaterThan(world.config.radius * 0.85);
    });
  });
});

describe("cầm bóng", () => {
  it("nút chính để nhặt bóng ở gần, cầm theo khi đi lại, G và nút phụ để thả", () => {
    const { world, control, run } = createRally();
    world.player.moveTo({ x: 6, z: 1, yaw: FACING_NET });
    control.press("primary");
    run(3);
    expect(control.isHolding).toBe(true);
    world.steer({ x: -1, z: 0, isSprinting: false, isCrouching: false });
    run(1);
    const { ball: { position }, player: { placement } } = world;
    expect(Math.hypot(position.x - placement.x, position.z - placement.z)).toBeLessThan(0.8);
    control.key = "G";
    control.press("secondary");
    run(0.5);
    expect(world.carry).toBeNull();
  });

  it("vừa nhặt bóng đã giữ và thả nút chính thì vẫn phát bóng", () => {
    const { world, control, hits, run } = createRally();
    world.player.moveTo({ x: 6, z: 1, yaw: FACING_NET });
    control.press("primary");
    control.release("primary");
    while (!control.isHolding) world.tick();
    expect(world.player.isBusy).toBe(true);
    control.press("primary");
    run(0.05);
    control.release("primary");
    let wasServing = false;
    run(3, () => (wasServing ||= control.isServing));
    expect(wasServing).toBe(true);
    expect(hits).toHaveLength(0);
  });

  it("lỡ gõ chuột lúc đang nhặt bóng thì lần giữ sau vẫn chọn được lực, G và nút phụ vẫn thả được bóng", () => {
    const pickUp = () => {
      const rally = createRally();
      rally.world.player.moveTo({ x: 6, z: 1, yaw: FACING_NET });
      rally.control.press("primary");
      rally.control.release("primary");
      while (!rally.control.isHolding) rally.world.tick();
      rally.control.press("primary");
      rally.run(0.05);
      rally.control.release("primary");
      expect(rally.world.player.isBusy).toBe(true);
      return rally;
    };
    const { control, run } = pickUp();
    control.press("primary");
    run(0.7);
    expect(control.charge?.power).toBeGreaterThan(0.5);

    const dropped = pickUp();
    dropped.control.key = "G";
    dropped.control.press("secondary");
    dropped.run(1.5);
    expect(dropped.world.carry).toBeNull();
    expect(dropped.control.isServing).toBe(false);
  });

  it("gọi bóng khi đang tung để phát thì huỷ cú phát", () => {
    const { world, control, hits, run } = createRally();
    world.feed("ball");
    control.press("primary");
    control.release("primary");
    run(0.5);
    world.feed("free");
    run(3);
    expect(control.isServing).toBe(false);
    expect(hits.map(({ actor }) => actor)).toEqual([world.actors.indexOf(world.rival)]);
  });
});
