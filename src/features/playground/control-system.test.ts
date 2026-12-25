import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { FIXED_STEP, isInBounds } from "@/features/ball/ball-simulation";
import { getBlockReason, listSkills, pickByContext } from "@/features/gameplay/action-rules";
import { BOUNDS } from "@/features/gameplay/actor-motion";
import { ATTRIBUTE_IDS, AVERAGE_ATTRIBUTES, getModifiers, type AttributeId, type Attributes } from "@/features/gameplay/attributes";
import { getSolver, getTouchPoint } from "@/features/gameplay/clip-library";
import type { Duty } from "@/features/gameplay/court";
import { predictFlight } from "@/features/gameplay/flight-path";
import type { Button } from "@/features/gameplay/input/bindings";
import type { Stick } from "@/features/gameplay/input/controllable";
import { FACING_NET, toCourt } from "@/features/gameplay/placement";
import { CROUCH_SECONDS, HUMAN_ASSIST, type ControlCue } from "@/features/gameplay/player-control";
import { getOverpower, getPowerStage, getSwingAmplitude, POWER_CONFIG } from "@/features/gameplay/power";
import { findSkill, getSwing, SKILLS, type Skill, type SkillKey } from "@/features/gameplay/skills";
import { STAMINA_CONFIG } from "@/features/gameplay/stamina";
import { easeSwing, SWING_BONES, type Ease } from "@/features/gameplay/swing-ease";
import { aimShot, findStrike, getReachPoint } from "@/features/gameplay/strike";
import { getChance, getLegalTarget, getScatterRadius } from "@/features/gameplay/targeting";
import type { ClipDef } from "@/features/player/clip-types";
import { getContactPoint } from "@/features/player/solve-pose";
import { seededRandom } from "@/lib/random";
import type { HitEvent } from "@/features/vfx/events";
import type { FeedId } from "./feeds";
import { PlaygroundWorld } from "./playground-world";

const IDLE: Stick = { x: 0, z: 0, isSprinting: false, isCrouching: false };
const byLabel = (label: string) => SKILLS.find((skill) => skill.label === label)!;
/** Tự tung bóng rồi nhảy đập là một chuỗi nhiều lệnh, có bài riêng; các bài "một lần bấm" bỏ hai đòn đó ra. */
const isTossPlay = ({ situation, isToss }: Skill) => situation === "tossed" || isToss === true;


function createSession() {
  const world = new PlaygroundWorld();
  world.control.random = () => 0;
  const hits: HitEvent[] = [];
  const cues: ControlCue[] = [];
  world.onHit = (hit) => hits.push(hit);
  world.control.onCue = (cue) => cues.push(cue);
  const run = (seconds: number, visit?: () => void) => {
    for (let i = 0; i < seconds / FIXED_STEP; i++) {
      visit?.();
      world.tick();
    }
  };
  return { world, control: world.control, player: world.player, hits, cues, run };
}

type Attempt = { power?: number; aim?: { x: number; z: number }; spin?: number; prepare?: (session: ReturnType<typeof createSession>) => void };

/** Đứng đúng chỗ, đúng nhịp với đòn này rồi trả về đường bóng dự đoán lúc thả chuột và chỗ rơi thật. */
function perform(skill: Skill, feed: FeedId, { power = 0.6, aim = { x: -6, z: 1.5 }, spin = 0, prepare }: Attempt = {}) {
  const session = createSession();
  const { world, control, player, hits, run } = session;
  control.isContextual = false;
  prepare?.(session);
  control.aim = aim;
  if (skill.situation === "low") world.steer({ ...IDLE, isCrouching: true });
  let landing: { x: number; z: number } | null = null;
  world.onTouch = (touch) => {
    if (touch.isLanding) landing ??= touch.point;
  };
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
  player.moveTo({ x: path[index].x - reach.x, z: path[index].z - reach.z, yaw: FACING_NET });

  let preview = control.getTarget();
  const steps = [
    { at: isAirborne ? contactAt - 0.16 - control.airSeconds / 2 : Infinity, run: () => control.startJump() },
    { at: contactAt - seconds - 0.2, run: () => { control.key = skill.key; control.press(skill.button); } },
    { at: contactAt - seconds - 0.02, run: () => { if (control.charge) control.charge.power = power; control.adjustSpin(spin); } },
    {
      at: contactAt - seconds,
      run: () => {
        if (control.charge) control.charge.power = power;
        preview = control.getTarget();
        control.release(skill.button);
      },
    },
  ];
  run(6, () => {
    for (const step of steps) {
      if (world.now < step.at) continue;
      step.at = Infinity;
      step.run();
    }
  });
  return { ...session, preview, landing: landing as { x: number; z: number } | null, hit: hits.at(1) };
}

const getFeed = ({ situation, kind }: Skill): FeedId => (situation === "air" ? "set" : kind === "set" ? "free" : "serve");

describe("di chuyển", () => {
  const DIRECTIONS = [[-1, 0], [1, 0], [0, 1], [0, -1], [-1, 1], [-1, -1], [1, 1], [1, -1]] as const;

  it.each(DIRECTIONS)("hướng %i, %i: đi đúng hướng, tăng tốc và dừng lại đều đặn", (x, z) => {
    const { world, player, run } = createSession();
    player.moveTo({ x: 5, z: 0, yaw: FACING_NET });
    let [last, jolt] = [0, 0];
    const watch = () => {
      const speed = player.velocity.length();
      jolt = Math.max(jolt, Math.abs(speed - last));
      last = speed;
      world.steer({ ...IDLE, x, z });
    };
    run(0.6, watch);
    const { placement } = player;
    expect(Math.sign(Math.round((placement.x - 5) * 10))).toBe(x);
    expect(Math.sign(Math.round(placement.z * 10))).toBe(z);
    expect(last).toBeGreaterThan(2);
    run(0.6, () => {
      watch();
      world.steer(IDLE);
    });
    expect(player.velocity.length()).toBeLessThan(0.1);
    // Không bước vật lý nào đổi tốc độ quá 0,2 m/s, nên không có cú giật.
    expect(jolt).toBeLessThan(0.2);
  });

  it("chạy nước rút nhanh hơn chạy thường, hạ thấp thì chậm hơn, đi chéo không nhanh hơn đi thẳng", () => {
    const getSpeed = (stick: Partial<Stick>) => {
      const { world, player, run } = createSession();
      player.moveTo({ x: 9, z: 0, yaw: FACING_NET });
      run(0.8, () => world.steer({ ...IDLE, ...stick }));
      return player.velocity.length();
    };
    const [run, sprint, crouch, diagonal] = [{ x: -1 }, { x: -1, isSprinting: true }, { x: -1, isCrouching: true }, { x: -1, z: 1 }].map(getSpeed);
    expect(sprint).toBeGreaterThan(run * 1.15);
    expect(crouch).toBeLessThan(run * 0.6);
    expect(diagonal).toBeLessThanOrEqual(run * 1.02);
  });

  it("lùi về cuối sân thì quay hẳn người lại chạy, nhanh như lúc lên lưới; dừng thì quay lại nhìn lưới", () => {
    const { world, player, run } = createSession();
    player.moveTo({ x: 9, z: 0, yaw: FACING_NET });
    run(0.8, () => world.steer({ ...IDLE, x: -1 }));
    const forward = player.velocity.length();

    player.moveTo({ x: 3, z: 0, yaw: FACING_NET });
    run(0.8, () => world.steer({ ...IDLE, x: 1 }));
    // Mặt hướng về cuối sân (+X), tức quay 180° so với hướng nhìn lưới.
    expect(Math.abs(Math.cos(player.placement.yaw - FACING_NET) + 1)).toBeLessThan(0.02);
    expect(player.velocity.x).toBeCloseTo(forward, 1);

    // Lùi chéo thì mặt hướng theo đúng đường chạy.
    player.moveTo({ x: 3, z: 0, yaw: FACING_NET });
    run(0.8, () => world.steer({ ...IDLE, x: 1, z: 1 }));
    const { x, z } = player.velocity;
    expect(Math.cos(player.placement.yaw - Math.atan2(x, z))).toBeGreaterThan(0.99);

    run(1, () => world.steer(IDLE));
    expect(player.placement.yaw).toBeCloseTo(FACING_NET, 1);
  });

  it("cúi thấp hoặc đang giữ chuột lấy lực thì lùi vẫn nhìn về lưới và đi chậm, không quay lưng lại bóng", () => {
    const crouched = createSession();
    crouched.player.moveTo({ x: 3, z: 0, yaw: FACING_NET });
    crouched.run(0.8, () => crouched.world.steer({ ...IDLE, x: 1, isCrouching: true }));
    expect(crouched.player.placement.yaw).toBeCloseTo(FACING_NET, 1);

    const { world, control, player, run } = createSession();
    control.isContextual = false;
    control.aim = { x: -6, z: 0 };
    player.moveTo({ x: 3, z: 0, yaw: FACING_NET });
    control.key = "Q";
    control.press("primary");
    run(0.8, () => world.steer({ ...IDLE, x: 1 }));
    expect(control.charge).not.toBeNull();
    expect(player.placement.yaw).toBeCloseTo(FACING_NET, 1);
    // Giật lùi tối đa 3 m/s, lại còn chậm thêm vì đang lấy lực.
    expect(player.velocity.x).toBeGreaterThan(1);
    expect(player.velocity.x).toBeLessThan(3.1);
    // Buông chuột huỷ lực thì lại quay người chạy như thường.
    control.cancelCharge();
    run(0.8, () => world.steer({ ...IDLE, x: 1 }));
    expect(Math.cos(player.placement.yaw - FACING_NET)).toBeLessThan(-0.95);
    expect(player.velocity.x).toBeGreaterThan(4);
  });

  it("chạy nước rút thì quay theo hướng chạy, đứng chờ thì quay theo bóng", () => {
    const { world, player, hits, run } = createSession();
    player.moveTo({ x: 6, z: -4, yaw: FACING_NET });
    run(0.7, () => world.steer({ ...IDLE, z: 1, isSprinting: true }));
    // Chạy sang +Z thì mặt hướng về +Z, tức góc 0.
    expect(Math.abs(player.placement.yaw)).toBeLessThan(0.35);

    world.feed("free");
    player.moveTo({ x: 6, z: -4, yaw: FACING_NET });
    while (hits.length === 0) world.tick();
    run(0.7, () => world.steer(IDLE));
    const { x, z } = world.ball.position;
    const toBall = Math.atan2(x - player.placement.x, z - player.placement.z);
    expect(Math.abs(player.placement.yaw - toBall)).toBeLessThan(0.35);
  });

  it("chạy nước rút tốn sức, cạn thì thôi chạy nhanh, nghỉ một lúc thì hồi", () => {
    const { world, control, cues, run } = createSession();
    let direction = 1;
    const shuttle = () => {
      if (world.player.placement.z * direction > 4) direction *= -1;
      world.steer({ ...IDLE, z: direction, isSprinting: true });
    };
    run(3, shuttle);
    expect(control.stamina.value).toBeLessThan(0.85);
    // Chạy tới lúc cạn sức; quá lâu mà chưa cạn thì thôi.
    for (let i = 0; i < 64 && !cues.includes("exhausted"); i++) run(0.25, shuttle);
    expect(cues).toContain("exhausted");
    run(0.5, shuttle);
    expect(control.getState()).toMatchObject({ isExhausted: true, isSprinting: false });
    run(12, () => world.steer(IDLE));
    expect(control.getState().isExhausted).toBe(false);
    expect(control.stamina.value).toBeGreaterThan(0.7);
  });

  it("ép sát lưới mà vẫn giữ phím tiến thì hết đà, chạy nước rút tại chỗ không tốn sức", () => {
    const { world, control, player, run } = createSession();
    player.moveTo({ x: 1.2, z: 0, yaw: FACING_NET });
    const sprint = () => world.steer({ ...IDLE, x: -1, isSprinting: true });
    run(1, sprint);
    expect(player.placement.x).toBe(BOUNDS.minX);
    expect(player.velocity.x).toBe(0);
    const { value } = control.stamina;
    run(4, sprint);
    expect(control.stamina.value).toBeGreaterThanOrEqual(value);
    // Chạy dọc lưới thì vẫn là chạy thật, vẫn tốn sức.
    run(1, () => world.steer({ ...IDLE, x: -1, z: 1, isSprinting: true }));
    expect(player.placement.z).toBeGreaterThan(2);
    expect(control.stamina.value).toBeLessThan(1);
    expect(control.stamina.value).toBeLessThan(value + 0.3);
  });

  it("nhảy lao về phía lưới thì tầm với tính từ chỗ thân người bị lưới chặn lại, không phải từ bên kia lưới", () => {
    const spike = byLabel("Đập bóng");
    const swing = getSwing(spike, spike.clips[0]);
    const reach = getReachPoint(swing, FACING_NET, true);
    const lift = 0.7;
    // Bóng rơi ngang tầm tay sau 0,3 giây, cách bàn tay của người đứng sát lưới 0,75 m về phía sân nhà.
    const steps = Math.round(0.3 / FIXED_STEP);
    const path = Array.from({ length: steps * 2 }, (_, i) => new Vector3(BOUNDS.minX + reach.x + 0.75, reach.y + lift + (steps - i - 1) * FIXED_STEP * 3, reach.z));
    const found = findStrike(spike, path, {
      placement: { x: 0.9, z: 0, yaw: FACING_NET }, yaw: FACING_NET, velocity: { x: -2.6, z: 0 }, getLift: () => lift, maxDelay: 0.6,
    });
    expect(found).toMatchObject({ shift: { x: expect.closeTo(0.75, 2) } });
  });

  it.each([["trái", 0, 1, "D05"], ["phải", 0, -1, "D06"], ["trước", -1, 0, "D07"], ["sau", 1, 0, "D12"]] as const)("lao sang %s đúng hướng rồi tự đứng dậy", (_label, x, z, clip) => {
    const { control, player, cues, run } = createSession();
    player.moveTo({ x: 5, z: 0, yaw: FACING_NET });
    control.dive({ x, z });
    run(0.1);
    expect(player.current?.def.id).toBe(clip);
    expect(cues).toContain("dive");
    run(1);
    const [dx, dz] = [player.placement.x - 5, player.placement.z];
    expect(dx * x + dz * z).toBeGreaterThan(0.2);
    expect(player.isBusy).toBe(true);
    expect(control.getState().recovery).toBeGreaterThan(0);
    run(4);
    expect(player.isBusy).toBe(false);
    expect(control.getState().recovery).toBeNull();
  });

  it("đang ở trên không thì không nhảy thêm được lần nữa, cũng không lao được", () => {
    const { world, control, player, cues, run } = createSession();
    const count = (name: ControlCue) => cues.filter((cue) => cue === name).length;
    control.startJump();
    const landAt = world.now + CROUCH_SECONDS + control.airSeconds;
    let [peak, extraJumps, landedAt] = [0, 0, Infinity];
    run(1.4, () => {
      if (count("land") > 0) landedAt = Math.min(landedAt, world.now);
      if (count("jump") === 1) peak = Math.max(peak, player.airLift ?? 0);
      if (!control.isJumping) return;
      // Bấm nhảy và lao ở mọi bước, cả lúc đang bay lên lẫn lúc đang rơi xuống: chưa tiếp đất thì không có cú nhảy mới nào.
      const jumps = count("jump");
      control.startJump();
      extraJumps += count("jump") - jumps;
      control.dive({ x: 0, z: 1 });
    });
    expect(extraJumps).toBe(0);
    expect(peak).toBeCloseTo(0.746, 2);
    // Tiếp đất đúng lúc của cú nhảy đầu: không có cú nhảy nào chen vào giữa chừng để kéo dài thời gian trên không.
    expect(Math.abs(landedAt - landAt)).toBeLessThan(0.02);
    expect(cues).not.toContain("dive");
  });

  it("bấm nhảy đúng lúc vừa chạm đất thì chưa bật lên ngay được, phải qua đoạn thu người", () => {
    const { world, control, cues, run } = createSession();
    control.startJump();
    const landAt = world.now + CROUCH_SECONDS + control.airSeconds;
    const jumpedAt: number[] = [];
    run(1.6, () => {
      const jumps = cues.filter((cue) => cue === "jump").length;
      control.startJump();
      if (cues.filter((cue) => cue === "jump").length > jumps) jumpedAt.push(world.now);
    });
    // Bấm ở mọi bước, kể cả đúng bước chạm đất: cú nhảy kế chỉ bắt đầu sau đoạn thu người.
    expect(jumpedAt.length).toBeGreaterThan(0);
    expect(jumpedAt[0]).toBeGreaterThan(landAt + 0.2);
    expect(cues.filter((cue) => cue === "land").length).toBeGreaterThan(0);
    expect(cues.indexOf("land")).toBeLessThan(cues.lastIndexOf("jump"));
  });

  it("vừa chạm bóng mà bấm lao thì được báo lý do, đòn đang lấy lực không bị bỏ", () => {
    const { world, control, player, cues, run } = createSession();
    world.getDuty = () => ({ role: null, isFrontRow: true, hasJustTouched: true, touches: 1, blockPartners: 0, isReceivingServe: false });
    control.charge = { button: "primary", key: "Q", power: 0.4, spin: 0 };
    control.dive({ x: 0, z: 1 });
    expect(cues).toEqual(["blocked"]);
    expect(control.timing).toMatchObject({ result: "miss", reason: "blocked", note: "Nhường đồng đội chạm" });
    expect(control.charge).not.toBeNull();
    run(0.1);
    expect(player.isBusy).toBe(false);
  });

  it("mỗi lần báo kết quả có một số riêng, kể cả giữa hai người khác nhau", () => {
    const refuse = () => {
      const { world, control } = createSession();
      world.getDuty = () => ({ role: null, isFrontRow: true, hasJustTouched: true, touches: 1, blockPartners: 0, isReceivingServe: false });
      control.dive({ x: 0, z: 1 });
      return control;
    };
    const [first, second] = [refuse(), refuse()];
    expect(second.timing!.id).toBeGreaterThan(first.timing!.id);
    first.dive({ x: 0, z: 1 });
    expect(first.timing!.id).toBeGreaterThan(second.timing!.id);
  });
});

describe("ngắm bằng chuột", () => {
  const OUTSIDE = [{ x: -30, z: 20 }, { x: 30, z: -20 }, { x: 0, z: 0 }, { x: -0.2, z: 9 }, { x: 5, z: 0 }];

  it.each(SKILLS.filter(({ kind }) => kind !== "catch").map((skill) => [`${skill.situation} ${skill.label}`, skill] as const))("%s: chỗ ngắm luôn hợp luật dù con trỏ ở đâu", (_name, skill) => {
    for (const aim of OUTSIDE) {
      const { target } = getLegalTarget(skill, { x: 1.2, z: 2 }, aim);
      expect(isInBounds(target)).toBe(true);
      expect(Math.abs(target.x)).toBeGreaterThan(0.5);
      if (["serve", "spike", "tip", "block"].includes(skill.kind)) expect(target.x).toBeLessThan(0);
    }
  });

  it("con trỏ ngoài sân thì báo là đã kéo về, chỉ vào trong sân thì không", () => {
    const skill = byLabel("Đập bóng");
    expect(getLegalTarget(skill, { x: 1, z: 0 }, { x: -12, z: 0 }).isClamped).toBe(true);
    expect(getLegalTarget(skill, { x: 1, z: 0 }, { x: -6, z: 2 }).isClamped).toBe(false);
  });

  it("lần chạm thứ ba thì chỗ ngắm ở sân mình bị đưa sang sân đối phương", () => {
    const skill = byLabel("Chuyền cao tay");
    expect(getLegalTarget(skill, { x: 4, z: 0 }, { x: 3, z: 1 }).target.x).toBeGreaterThan(0);
    expect(getLegalTarget(skill, { x: 4, z: 0 }, { x: 3, z: 1 }, true).target.x).toBeLessThan(0);
  });

  it("đập bóng không ngắm được sát chân lưới: gần nhất là 2,5 m, còn bỏ nhỏ và chắn thì tới 1 m", () => {
    for (const skill of SKILLS.filter(({ situation, kind }) => situation === "air" || kind === "serve")) {
      const { target, isClamped } = getLegalTarget(skill, { x: 1, z: 0 }, { x: -0.3, z: 0 });
      expect(target.x).toBe(skill.kind === "spike" ? -2.5 : -1);
      expect(isClamped).toBe(true);
    }
    // Cú đánh thật cũng vậy: ngắm sát lưới thì bóng đập nhẹ vẫn rơi cách lưới 2,5 m.
    const [spike, tip] = ["Đập bóng", "Bỏ nhỏ"].map((label) => perform(byLabel(label), "set", { aim: { x: -0.4, z: 1 }, power: 0.3 }));
    expect(spike.control.timing?.result).toBe("perfect");
    expect(spike.landing!.x).toBeCloseTo(-2.5, 1);
    expect(tip.landing!.x).toBeCloseTo(-1, 1);
  });

  it("đập mạnh thì bóng giữ tốc độ: ngắm gần lưới tới đâu bóng cũng không thành quả bổng chậm, mà rơi sâu hơn chỗ ngắm, vẫn trong sân và đúng như đường đã vẽ", () => {
    const getSpeed = ({ hits }: ReturnType<typeof perform>) => hits[1].outgoing.length();
    const aim = { x: -3, z: 1 };
    const [soft, firm, full] = [0.3, 0.6, 1].map((power) => perform(byLabel("Đập bóng"), "set", { aim, power }));
    // Lực nhẹ: bóng rơi đúng chỗ ngắm, muốn qua lưới thì phải đi chậm và bổng.
    expect(Math.hypot(soft.landing!.x - aim.x, soft.landing!.z - aim.z)).toBeLessThan(0.3);
    expect(getSpeed(soft)).toBeLessThan(10);
    // Lực mạnh: tốc độ đúng theo lực, chỗ rơi lùi sâu dần theo hướng đã ngắm.
    expect(getSpeed(firm)).toBeGreaterThan(21);
    expect(getSpeed(full)).toBeGreaterThan(28);
    expect(firm.landing!.x).toBeLessThan(aim.x - 1.5);
    expect(full.landing!.x).toBeLessThan(firm.landing!.x - 0.3);
    for (const { landing, preview, control } of [firm, full]) {
      expect(control.timing?.result).toBe("perfect");
      expect(isInBounds(landing!)).toBe(true);
      expect(landing!.x).toBeGreaterThan(-8.6);
      const drawn = preview.preview!;
      expect(Math.hypot(drawn.landing.x - landing!.x, drawn.landing.z - landing!.z)).toBeLessThan(0.25);
      expect(drawn.inBounds).toBe(true);
    }
    // Ngắm đủ sâu thì đập hết lực bóng vẫn rơi đúng chỗ ngắm.
    const deep = perform(byLabel("Đập bóng"), "set", { aim: { x: -8, z: 1 }, power: 0.8 });
    expect(Math.hypot(deep.landing!.x + 8, deep.landing!.z - 1)).toBeLessThan(0.3);
    expect(getSpeed(deep)).toBeGreaterThan(25);
  });

  it("đội đã chạm hai lần thì chỗ ngắm ở sân mình bị đưa sang sân đối phương, và bóng thật cũng bay sang", () => {
    const play = (touches: number) => perform(byLabel("Chuyền cao tay"), "free", {
      aim: { x: 7, z: 3 }, power: 1,
      prepare: ({ world }) => {
        world.getDuty = () => ({ role: null, isFrontRow: true, hasJustTouched: false, touches, blockPartners: 0, isReceivingServe: false });
      },
    });
    const second = play(1);
    expect(second.control.timing?.result).toBe("perfect");
    expect(second.preview).toMatchObject({ target: { x: 7, z: 3 }, isClamped: false });
    expect(second.preview.preview!.landing.x).toBeGreaterThan(4);
    expect(second.landing!.x).toBeGreaterThan(4);
    const third = play(2);
    expect(third.control.timing?.result).toBe("perfect");
    expect(third.preview).toMatchObject({ target: { x: -1, z: 3 }, isClamped: true });
    expect(third.preview.preview!.landing.x).toBeLessThan(-1);
    expect(third.landing!.x).toBeLessThan(-1);
  });

  it("đập chéo, thẳng và dọc biên rơi ở ba chỗ khác hẳn nhau", () => {
    const from = { x: 1, z: 3 };
    const aim = { x: -7, z: 0 };
    const [cross, straight, line] = ["Đập chéo sân", "Đập thẳng", "Đập dọc biên"].map((label) => getLegalTarget(byLabel(label), from, aim).target.z);
    expect(cross).toBeLessThan(-1);
    expect(straight).toBeGreaterThan(2);
    expect(straight).toBeLessThan(4);
    expect(line).toBeGreaterThan(4);
  });
});

describe("đường bóng dự đoán", () => {
  const BALL_SKILLS = SKILLS.filter((skill) => skill.situation !== "holding" && skill.kind !== "block" && !isTossPlay(skill));

  it.each(BALL_SKILLS.map((skill) => [`${skill.situation} ${skill.label}`, skill] as const))("%s: thả đúng nhịp thì rơi đúng chỗ đã vẽ", (_name, skill) => {
    const { preview, landing, control } = perform(skill, getFeed(skill));
    expect(control.timing?.result).toBe("perfect");
    const predicted = preview.preview!.landing;
    expect(Math.hypot(predicted.x - landing!.x, predicted.z - landing!.z)).toBeLessThan(0.25);
  });

  it.each(["Đập bóng", "Đập nhẹ", "Đánh xoáy qua tay chắn"])("%s rơi đúng chỗ ngắm ở mọi mức lực, lực chỉ làm bóng nhanh hơn", (label) => {
    const speeds = [0.35, 0.65, 0.95].map((power) => {
      const { landing, hit, preview } = perform(byLabel(label), "set", { power, aim: { x: -7, z: -2 } });
      expect(Math.hypot(landing!.x - preview.target.x, landing!.z - preview.target.z)).toBeLessThan(0.3);
      return hit!.outgoing.length();
    });
    expect(speeds).toEqual(speeds.toSorted((a, b) => a - b));
    expect(speeds[2]).toBeGreaterThan(speeds[0]);
  });

  it.each(["Đệm bóng", "Chuyền cao tay", "Chuyền bóng cao"])("%s bằng đúng lực gợi ý thì bóng tới chỗ ngắm", (label) => {
    const skill = byLabel(label);
    const aim = { x: 2, z: 1.2 };
    let needed: number | null = null;
    perform(skill, getFeed(skill), {
      aim,
      prepare: ({ world, control }) => {
        const { tick } = world;
        world.tick = () => {
          tick.call(world);
          needed = control.getState().charge?.needed ?? needed;
        };
      },
    });
    expect(needed).not.toBeNull();
    const { landing } = perform(skill, getFeed(skill), { aim, power: needed! });
    expect(Math.hypot(landing!.x - aim.x, landing!.z - aim.z)).toBeLessThan(0.35);
  });

  it("thả đúng nhịp thì bóng thật rơi trong vòng sai số đã vẽ", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { preview, landing } = perform(byLabel("Đập bóng"), "set", { prepare: ({ control }) => { control.random = seededRandom(seed); } });
      const { landing: center, radius } = preview.preview!;
      expect(radius).toBeGreaterThan(0.2);
      expect(Math.hypot(landing!.x - center.x, landing!.z - center.z)).toBeLessThan(radius + 0.1);
    }
  });

  it("đứng ngoài biên dọc mà đánh bóng vòng ngoài cọc giới hạn thì báo là hỏng, dù bóng rơi trong sân", () => {
    const preview = (z: number) => {
      const { control, player, run } = createSession();
      player.moveTo({ x: 3, z, yaw: FACING_NET });
      control.aim = { x: -4, z: z - 2.4 };
      control.key = "Q";
      control.press("primary");
      run(0.05);
      control.charge!.power = control.getState().charge!.needed!;
      run(0.01);
      const { landing, inBounds, path } = control.getTarget().preview!;
      return { landing, inBounds, crossing: path.find(({ x }) => x <= 0)!.z, chance: control.getState().accuracy!.chance };
    };
    const wide = preview(5.8);
    expect(isInBounds(wide.landing)).toBe(true);
    expect(wide.landing.x).toBeLessThan(-1);
    expect(wide.crossing).toBeGreaterThan(4.6);
    expect(wide).toMatchObject({ inBounds: false, chance: 0 });
    const legal = preview(4.2);
    expect(legal.crossing).toBeLessThan(4.4);
    expect(legal.inBounds).toBe(true);
    expect(legal.chance).toBeGreaterThan(0.5);
  });

  it("lăn chuột thêm bớt xoáy thì bóng vẫn rơi đúng chỗ ngắm", () => {
    // Lực nhẹ thì cú đập rơi đúng chỗ ngắm; mạnh hơn nữa thì nó được rơi sâu hơn để giữ tốc độ.
    const [flat, curved] = [-1, 1].map((spin) => perform(byLabel("Đập bóng"), "set", { spin, power: 0.3 }));
    for (const { landing, preview } of [flat, curved]) expect(Math.hypot(landing!.x - preview.target.x, landing!.z - preview.target.z)).toBeLessThan(0.3);
    const [low, high] = [-1, 1].map((spin) => aimShot(byLabel("Đập bóng"), { x: 1, z: 0 }, { x: -6, z: 0 }, 0.4, 0, spin).topspin!);
    expect(high).toBeGreaterThan(low * 2);
  });

  it.each(["Đệm bóng", "Chuyền cao tay", "Đập bóng"])("%s: lăn chuột thì bóng thật xoáy theo, và đường bóng đã vẽ tính cả độ xoáy đó", (label) => {
    const skill = byLabel(label);
    const fly = (spin: number) => {
      let topspin = NaN;
      const flown: Vector3[] = [];
      const { preview, control } = perform(skill, getFeed(skill), {
        spin, power: 0.5,
        prepare: ({ world, hits }) => {
          const { onHit, tick } = world;
          // Bóng bay về phía lưới (-X) nên xoáy lên là quay quanh trục Z theo chiều dương.
          world.onHit = (hit) => {
            onHit?.(hit);
            if (hit.actor === 0) topspin = world.ball.spin.z;
          };
          world.tick = () => {
            tick.call(world);
            if (hits.some(({ actor }) => actor === 0) && !world.isBallDead) flown.push(world.ball.position.clone());
          };
        },
      });
      expect(control.timing?.result).toBe("perfect");
      const { path } = preview.preview!;
      expect(Math.abs(path.length - flown.length)).toBeLessThanOrEqual(2);
      // Từng bước vật lý, bóng thật đi đúng đường đã vẽ lúc thả chuột.
      const gap = Math.max(...flown.slice(0, path.length).map((point, i) => point.distanceTo(path[i])));
      expect(gap).toBeLessThan(0.1);
      return { topspin, top: Math.max(...flown.map(({ y }) => y)) };
    };
    const [back, plain, forward] = [-1, 0, 1].map(fly);
    expect(plain.topspin - back.topspin).toBeGreaterThan(10);
    expect(forward.topspin - plain.topspin).toBeGreaterThan(10);
    // Cú đập rơi đúng chỗ ngắm nên xoáy chỉ đổi dáng đường bay; cú đệm xoáy xuống thì bay bổng hơn hẳn.
    if (label === "Đệm bóng") expect(back.top - forward.top).toBeGreaterThan(0.5);
  });
});

describe("độ lệch của cú đánh thật", () => {
  /** Nguồn ngẫu nhiên đẩy bóng ra đúng mép vòng sai số, về phía +Z. */
  const toEdge = () => {
    let calls = 0;
    return () => [0.25, 0.9999][calls++ % 2];
  };
  type Case = { power?: number; attributes?: Partial<Attributes>; stamina?: number };

  /** Cùng một cú đánh đúng nhịp, một lần không lệch và một lần lệch hết cỡ: bán kính đã vẽ và quãng bóng thật bị đẩy đi. */
  const measure = (label: string, { power = 0.8, attributes = {}, stamina = 1 }: Case = {}) => {
    const skill = byLabel(label);
    const play = (random: () => number) => {
      const result = perform(skill, getFeed(skill), {
        power, aim: { x: -6, z: 0 },
        prepare: ({ world, control }) => {
          control.setAttributes({ ...AVERAGE_ATTRIBUTES, ...attributes });
          control.random = random;
          if (stamina === 1) return;
          // Giữ nguyên mức thể lực suốt pha bóng để độ mệt lúc vẽ và lúc đánh là một.
          const { tick } = world;
          world.tick = () => {
            control.stamina.value = stamina;
            tick.call(world);
          };
        },
      });
      expect(result.control.timing?.result).toBe("perfect");
      return result;
    };
    const [clean, wild] = [play(() => 0), play(toEdge())];
    return { radius: wild.preview.preview!.radius, moved: Math.hypot(wild.landing!.x - clean.landing!.x, wild.landing!.z - clean.landing!.z) };
  };

  it.each(["Đập bóng", "Đệm bóng", "Chuyền cao tay"])("%s: bóng thật bị rải tới đúng mép vòng sai số đã vẽ, không hơn không kém", (label) => {
    const { radius, moved } = measure(label);
    expect(radius).toBeGreaterThan(0.15);
    // Cú đập mạnh còn được rơi sâu hơn để giữ tốc độ, nên chỗ rơi dời theo vòng lệch chỉ sát tới vài phân.
    expect(moved).toBeCloseTo(radius, label === "Đập bóng" ? 1 : 2);
  });

  it("đánh hết lực thì bóng thật lệch xa gấp đôi so với lực 80%, kỹ thuật tốt thì lệch ít hơn", () => {
    const [steady, full, skilled] = [measure("Đập bóng", { power: 0.8 }), measure("Đập bóng", { power: 1 }), measure("Đập bóng", { power: 1, attributes: { technique: 1 } })];
    expect(full.moved).toBeGreaterThan(steady.moved * 1.8);
    expect(full.moved).toBeCloseTo(full.radius, 1);
    expect(skilled.moved).toBeLessThan(full.moved * 0.9);
    expect(skilled.moved).toBeGreaterThan(steady.moved * 1.3);
  });

  it("mệt thì bóng thật lệch nhiều hơn lúc khoẻ", () => {
    const [fresh, tired] = [measure("Đệm bóng"), measure("Đệm bóng", { stamina: 0.05 })];
    expect(tired.moved).toBeGreaterThan(fresh.moved * 1.3);
    expect(Math.abs(tired.moved - tired.radius)).toBeLessThan(0.03);
  });

  it("chính xác hơn thì bóng thật rơi gần chỗ ngắm hơn", () => {
    const [sharp, average, loose] = [1, 0.6, 0.2].map((accuracy) => measure("Đập bóng", { attributes: { accuracy } }).moved);
    expect(sharp).toBeLessThan(average * 0.8);
    expect(loose).toBeGreaterThan(average * 1.2);
  });

  it("khả năng vào sân giảm khi vòng sai số chờm ra ngoài vạch hoặc sang nhầm nửa sân", () => {
    expect(getChance({ x: -5, z: 0 }, 0.5, true)).toBe(1);
    // Tâm vòng nằm ngay trên vạch cuối sân: chừng một nửa vòng còn trong sân.
    const onLine = getChance({ x: -9, z: 0 }, 0.5, true);
    expect(onLine).toBeGreaterThan(0.4);
    expect(onLine).toBeLessThan(0.7);
    expect(getChance({ x: -9.6, z: 0 }, 0.5, true)).toBe(0);
    // Rơi ở sân mình thì cú tấn công là hỏng, còn đường chuyền thì vẫn tốt.
    expect(getChance({ x: 3, z: 0 }, 0.5, true)).toBe(0);
    expect(getChance({ x: 3, z: 0 }, 0.5, false)).toBe(1);

    // Người chơi thấy đúng con số đó: ngắm góc sân thì kém chắc ăn hơn ngắm giữa sân.
    const aimAt = (aim: { x: number; z: number }) => {
      const { world, control, player, hits, run } = createSession();
      control.isContextual = false;
      world.feed("set");
      while (hits.length === 0) world.tick();
      player.moveTo({ x: 1.6, z: 0, yaw: FACING_NET });
      control.startJump();
      run(0.3);
      control.aim = aim;
      control.press("primary");
      run(0.05);
      const { landing } = control.getTarget().preview!;
      expect(Math.hypot(landing.x - aim.x, landing.z - aim.z)).toBeLessThan(0.1);
      return control.getState().accuracy!;
    };
    const [middle, corner] = [aimAt({ x: -5, z: 0 }), aimAt({ x: -8.7, z: 4.2 })];
    expect(middle).toMatchObject({ radius: corner.radius, chance: 1 });
    expect(corner.chance).toBeGreaterThan(0.6);
    expect(corner.chance).toBeLessThan(0.95);
  });
});

describe("lấy lực", () => {
  it("bốn mức lực chia đúng mốc 30, 60, 85 và 100 phần trăm", () => {
    const ids = [0, 0.3, 0.31, 0.6, 0.61, 0.85, 0.86, 1].map((power) => getPowerStage(power).id);
    expect(ids).toEqual(["low", "low", "medium", "medium", "high", "high", "max", "max"]);
    // Thanh lực ghi 60% thì tên mức cũng phải là mức của 60%.
    expect(getPowerStage(0.604).id).toBe("medium");
  });

  it("thanh lực tăng đều và đầy sau đúng thời gian cấu hình", () => {
    const { control, run } = createSession();
    control.key = "Q";
    control.press("primary");
    let last = 0;
    run(POWER_CONFIG.chargeSeconds.ground * 0.98, () => {
      expect(control.charge!.power).toBeGreaterThanOrEqual(last);
      last = control.charge!.power;
    });
    expect(control.charge!.power).toBeLessThan(1);
    run(0.05);
    expect(control.charge!.power).toBe(1);
  });

  it("dùng quá tay thì vòng sai số rộng ra, kỹ thuật tốt thì rộng ra ít hơn", () => {
    expect(getOverpower(0.85)).toBe(0);
    const skill = byLabel("Đập bóng");
    const getRadius = (power: number, technique: number) =>
      getScatterRadius(skill, { power, grade: "perfect", fatigue: 0, modifiers: getModifiers({ ...AVERAGE_ATTRIBUTES, technique }) });
    expect(getRadius(1, 0.6)).toBeGreaterThan(getRadius(0.8, 0.6) * 1.5);
    expect(getRadius(1, 1)).toBeLessThan(getRadius(1, 0.6));
  });

  it("đập nhẹ tay thì vung nhẹ, đập mạnh thì vung hết cỡ", () => {
    const getClipId = (power: number) => {
      let id = "";
      perform(byLabel("Đập bóng"), "set", { power, prepare: ({ world }) => { world.onHit = ((onHit) => (hit) => {
        onHit?.(hit);
        if (hit.actor === 0) id = world.player.current!.def.id;
      })(world.onHit); } });
      return id;
    };
    expect(getClipId(0.2)).toBe("O10");
    expect(getClipId(0.9)).toBe("O07");
  });

  it("chỗ ngắm xa quá tầm của đòn thì báo là quá tầm chứ không báo đủ lực", () => {
    const { control, player, run } = createSession();
    player.moveTo({ x: 9.5, z: 0, yaw: FACING_NET });
    control.aim = { x: -5, z: 0 };
    control.key = "Q";
    control.press("primary");
    run(0.1);
    expect(control.getState().charge).toMatchObject({ label: "Chuyền cao tay", needed: 1, isOutOfRange: true });
    // Dồn hết lực thì bóng vẫn rơi ở sân mình, cách chỗ ngắm vài mét.
    control.charge!.power = 1;
    run(0.01);
    expect(control.getTarget().preview!.landing.x).toBeGreaterThan(0);
    control.aim = { x: 4, z: 0 };
    run(0.01);
    const { needed, isOutOfRange } = control.getState().charge!;
    expect(isOutOfRange).toBe(false);
    expect(needed).toBeGreaterThan(0.3);
    expect(needed).toBeLessThan(0.9);
    // Đập bóng thì bóng bay thẳng tới chỗ ngắm, không có chuyện thiếu tầm.
    control.cancelCharge();
    control.key = null;
    control.startJump();
    run(0.3);
    control.aim = { x: -8.5, z: 0 };
    control.press("primary");
    run(0.05);
    expect(control.getState().charge).toMatchObject({ label: "Đập bóng", needed: null, isOutOfRange: false });
  });

  it("phát bóng không xoáy thì lăn chuột không có tác dụng và không được báo là có xoáy", () => {
    const charge = (key: "Q" | "R" | null) => {
      const { world, control, run } = createSession();
      world.feed("ball");
      run(0.3);
      control.key = key;
      control.press("primary");
      run(0.1);
      control.adjustSpin(1);
      return { control, run };
    };
    expect(charge(null).control.getState()).toMatchObject({ spin: 1, charge: { label: "Phát bóng cao tay" } });
    for (const key of ["Q", "R"] as const) expect(charge(key).control.getState().spin).toBe(0);
    // Đã lăn xoáy cho cú phát cao tay rồi mới giữ Q: xoáy đó không đi theo cú phát không xoáy.
    const { control, run } = charge(null);
    control.key = "Q";
    expect(control.getState()).toMatchObject({ spin: 0, charge: { label: "Phát bóng không xoáy" } });
    control.release("primary");
    run(0.05);
    expect(control.getState()).toMatchObject({ isServing: true, spin: 0 });
  });

  it("bấm nút còn lại thì bỏ đòn đang lấy lực mà không vung tay", () => {
    const { control, player, cues, run } = createSession();
    control.key = "Q";
    control.press("primary");
    run(0.3);
    control.press("secondary");
    expect(control.charge).toBeNull();
    expect(cues).toEqual(["cancel"]);
    control.release("primary");
    control.release("secondary");
    run(0.1);
    expect(player.isBusy).toBe(false);
    expect(control.timing).toBeNull();
  });
});

describe("vung tay theo lực", () => {
  /** Mỗi mức lực một giá trị: nhẹ, vừa, mạnh, tối đa. */
  const POWERS = [0.1, 0.45, 0.75, 1];
  const BALL_SKILLS = SKILLS.filter((skill) => skill.kind !== "block" && skill.kind !== "catch" && !isTossPlay(skill));
  type Frame = { def: ClipDef | null; time: number; ease: Ease | null; x: number; z: number; yaw: number; isCharging: boolean; isHit: boolean };

  /** Ra đòn đúng nhịp với lực `power`, ghi lại từng bước vật lý: clip đang diễn, dáng vung tay và chỗ đứng. */
  const swing = (skill: Skill, power: number) => {
    const frames: Frame[] = [];
    const record = ({ world, control, player, hits }: ReturnType<typeof createSession>) => {
      const { tick } = world;
      world.tick = () => {
        tick.call(world);
        const { current, ease, placement } = player;
        frames.push({ def: current?.def ?? null, time: current?.time ?? 0, ease: ease && { ...ease }, ...placement, isCharging: control.charge !== null, isHit: hits.some(({ actor }) => actor === 0) });
      };
    };
    if (skill.situation !== "holding") {
      const { hits, control } = perform(skill, getFeed(skill), { power, prepare: record });
      return { frames, hit: hits.find(({ actor }) => actor === 0), result: control.timing?.result };
    }
    const session = createSession();
    const { world, control, hits, run } = session;
    record(session);
    world.feed("ball");
    run(0.3);
    control.key = skill.key;
    control.press("primary");
    run(0.2);
    control.charge!.power = power;
    control.release("primary");
    run(5, () => {
      if (control.serveHitAt === null || world.now < control.serveHitAt) return;
      control.press("primary");
      control.release("primary");
    });
    return { frames, hit: hits[0], result: control.timing?.result };
  };

  /** Góc xoay các khớp sẽ hiện trên màn hình, tính bằng đúng phép kéo tay của phần hiển thị. */
  const getShown = ({ def, time, ease }: Frame) => {
    const { locals } = getSolver(def!).solve(time);
    if (ease) easeSwing((name) => locals[name], def!, ease);
    return locals;
  };
  const getGap = (a: Frame, b: Frame) => {
    const [first, second] = [getShown(a), getShown(b)];
    return Math.max(...SWING_BONES.map((name) => first[name].angleTo(second[name])));
  };

  it.each(BALL_SKILLS.map((skill) => [`${skill.situation} ${skill.label}`, skill] as const))("%s: lực nhẹ thì lấy đà nông hơn, còn lúc chạm bóng thì y như nhau ở mọi mức lực", (_name, skill) => {
    const runs = POWERS.map((power) => swing(skill, power));
    const [soft] = runs;
    const full = runs.at(-1)!;
    const contactAt = soft.frames.findIndex(({ isHit }) => isHit);
    expect(contactAt).toBeGreaterThan(0);
    // Bước lấy đà mà cú đánh nhẹ khác động tác mẫu nhiều nhất, tính từ lúc đã thả chuột.
    const windUp = soft.frames.reduce((best, { ease, isCharging }, i) => (i < contactAt && !isCharging && (ease?.weight ?? 0) > (soft.frames[best].ease?.weight ?? 0) ? i : best), 0);

    for (const { frames, hit, result } of runs) {
      expect(result).toBe("perfect");
      // Cùng một bước vật lý, cùng một chỗ chạm bóng.
      expect(frames.findIndex(({ isHit }) => isHit)).toBe(contactAt);
      expect(hit!.point.distanceTo(soft.hit!.point)).toBe(0);
      // Đúng lúc chạm, tư thế là của chính clip, không bị kéo chút nào.
      const contact = frames[contactAt];
      expect(Math.abs(contact.time - contact.def!.ball!.contact!.at)).toBeLessThanOrEqual(FIXED_STEP);
      expect(contact.ease?.weight ?? 0).toBe(0);
      // Chỗ đứng và hướng người từ đầu tới lúc chạm không phụ thuộc lực.
      for (let i = 0; i <= contactAt; i++) {
        const [a, b] = [frames[i], soft.frames[i]];
        expect(Math.hypot(a.x - b.x, a.z - b.z) + Math.abs(a.yaw - b.yaw)).toBe(0);
      }
    }

    // Lực tối đa diễn đúng động tác mẫu, lực càng nhẹ tay và thân càng bị giữ gần tư thế chạm bóng.
    const weights = runs.map(({ frames }) => frames[windUp].ease?.weight ?? 0);
    expect(weights).toEqual(weights.toSorted((a, b) => b - a));
    expect(new Set(weights).size).toBe(POWERS.length);
    expect(weights.at(-1)).toBe(0);
    expect(getGap(soft.frames[windUp], full.frames[windUp])).toBeGreaterThan(0.03);
    // Sau khi chạm cũng vậy: đánh nhẹ thì vung theo ngắn hơn.
    const followThrough = contactAt + Math.round(0.08 / FIXED_STEP);
    expect(soft.frames[followThrough].ease!.weight).toBeGreaterThan(full.frames[followThrough].ease?.weight ?? 0);
  });

  it("giữ chuột càng lâu thì tay giương càng sâu, đầy lực là đúng tư thế lấy đà của động tác mẫu", () => {
    const { control, player, run } = createSession();
    control.key = "Q";
    control.press("primary");
    run(0.1);
    const early = { ...player.overlay! };
    run(0.4);
    const later = { ...player.overlay! };
    expect(later).toMatchObject({ def: early.def, time: early.time });
    expect(later.ease!.weight).toBeLessThan(early.ease!.weight);
    expect(early.ease!.weight).toBeCloseTo(1 - getSwingAmplitude(control.charge!.power - 0.4 / POWER_CONFIG.chargeSeconds.ground), 2);
    run(0.6);
    expect(control.charge!.power).toBe(1);
    expect(player.overlay!.ease!.weight).toBe(0);
  });

  it("biên độ vung tay tăng đều theo lực và chỉ đầy ở 100%", () => {
    const amplitudes = [0, 0.3, 0.6, 0.85, 1].map(getSwingAmplitude);
    expect(amplitudes).toEqual(amplitudes.toSorted((a, b) => a - b));
    expect(amplitudes[0]).toBe(POWER_CONFIG.softestSwing);
    expect(amplitudes.at(-1)).toBe(1);
  });
});

describe("lao cứu bóng ở sau lưng", () => {
  const DIVE = byLabel("Lao cứu bóng");
  const swing = getSwing(DIVE, DIVE.clips[0]);
  const reach = getReachPoint(swing, FACING_NET, false);

  /**
   * Bóng phát rơi xuống tầm lao ở sau lưng người chơi `behind` mét (âm là rơi phía trước, gần lưới hơn), lệch ngang
   * `aside` mét, rồi bấm lao đúng nhịp.
   */
  const dive = (behind: number, aside = 0) => {
    const session = createSession();
    const { world, control, player, hits, run } = session;
    control.isContextual = false;
    control.aim = { x: -6, z: 0 };
    world.feed("serve");
    while (hits.length === 0) world.tick();
    const { path } = predictFlight(world.ball);
    const index = path.findIndex(({ y }, i) => i > 0 && y <= reach.y && path[i - 1].y > y);
    const contactAt = world.now + index * FIXED_STEP;
    const start = { x: path[index].x - behind, z: path[index].z - aside };
    player.moveTo({ ...start, yaw: FACING_NET });
    let found: ReturnType<typeof control.probe> = null;
    const steps = [
      { at: contactAt - swing.seconds - 0.2, run: () => { control.key = DIVE.key; control.press(DIVE.button); } },
      {
        at: contactAt - swing.seconds,
        run: () => {
          control.charge!.power = 0.6;
          found = control.probe(DIVE);
          control.release(DIVE.button);
        },
      },
    ];
    let turned = player.placement.yaw;
    run(index * FIXED_STEP + 0.3, () => {
      for (const step of steps) {
        if (world.now < step.at) continue;
        step.at = Infinity;
        step.run();
      }
      if (hits.length < 2) turned = player.placement.yaw;
    });
    return { ...session, start, found: found as ReturnType<typeof control.probe>, turned, hit: hits.at(1) };
  };

  const getForward = () => Math.hypot(reach.x, reach.z);

  it("bóng rơi sau lưng đúng tầm lao thì quay người lao về phía cuối sân và cứu được bóng", () => {
    const { found, hit, player, start, turned } = dive(getForward());
    expect(typeof found).toBe("object");
    expect(hit?.kind).toBe("dive");
    // Lúc chạm bóng người đã quay lưng về lưới và trườn về phía cuối sân.
    expect(Math.cos(turned - FACING_NET)).toBeLessThan(-0.9);
    expect(player.placement.x).toBeGreaterThan(start.x + 0.5);
    // Bóng cứu lên vẫn bay về phía lưới theo hướng ngắm, không bay tiếp ra sau.
    expect(hit!.outgoing.x).toBeLessThan(0);
    expect(hit!.outgoing.y).toBeGreaterThan(0);
  });

  it("bóng rơi chéo sau lưng thì lao chéo theo đúng hướng bóng", () => {
    const [behind, aside] = [getForward() * 0.7, getForward() * 0.7];
    const { found, hit, player, start } = dive(behind, aside);
    expect(typeof found).toBe("object");
    expect(hit?.kind).toBe("dive");
    expect(player.placement.x).toBeGreaterThan(start.x + 0.3);
    expect(player.placement.z).toBeGreaterThan(start.z + 0.3);
  });

  it("bóng rơi phía trước thì vẫn lao về phía lưới như cũ; bóng rơi quá xa sau lưng thì lao hụt", () => {
    const front = dive(-getForward());
    expect(front.hit?.kind).toBe("dive");
    expect(Math.cos(front.turned - FACING_NET)).toBeGreaterThan(0.9);
    expect(front.player.placement.x).toBeLessThan(front.start.x - 0.5);

    const far = dive(getForward() + DIVE.reach * HUMAN_ASSIST.reach + 1.5);
    expect(far.found).toBe("far");
    expect(far.hit).toBeUndefined();
  });
});

describe("chọn đòn theo ngữ cảnh", () => {
  /** Đứng cách điểm rơi `aside` mét lúc bóng còn bay `remaining` giây nữa thì nút chính là đòn gì. */
  const suggest = (feed: FeedId, aside: number, remaining: number) => {
    const { world, control, player, hits, run } = createSession();
    world.feed(feed);
    while (hits.length === 0) world.tick();
    const { x, z } = world.landing!.point;
    run(predictFlight(world.ball).path.length * FIXED_STEP - remaining);
    player.moveTo({ x: Math.max(1, x), z: z + aside, yaw: FACING_NET });
    run(0.06);
    return control.getSkill("primary")!.label;
  };

  it("bóng phát tới gần thì đệm, đồng đội đưa bổng thì chuyền, bóng sắp rơi ở xa thì lao", () => {
    expect(suggest("serve", 0.4, 0.8)).toBe("Đệm bóng");
    expect(suggest("set", 0.2, 1)).toBe("Chuyền cao tay");
    expect(suggest("serve", 3, 0.5)).toBe("Lao cứu bóng");
  });

  it("bóng sắp rơi sau lưng, chạy lùi không kịp thì nút chính cũng là lao", () => {
    const { world, control, player, hits, run } = createSession();
    world.feed("serve");
    while (hits.length === 0) world.tick();
    const { x, z } = world.landing!.point;
    run(predictFlight(world.ball).path.length * FIXED_STEP - 0.5);
    // Đứng gần lưới hơn điểm rơi 4 m: bóng bay qua đầu rồi rơi sau lưng, chạy lùi nửa giây không tới.
    player.moveTo({ x: x - 4, z, yaw: FACING_NET });
    run(0.06);
    expect(control.getSkill("primary")!.label).toBe("Lao cứu bóng");
  });

  it("nhảy ở lưới khi bóng còn bên kia thì nút chính là chắn, bóng ở sân mình thì là đập", () => {
    const { world, control, player, hits, run } = createSession();
    world.feed("spike");
    player.moveTo({ x: 0.8, z: -2.57, yaw: FACING_NET });
    run(1);
    control.startJump();
    run(0.06);
    expect(control.getSkill("primary")?.label).toBe("Nhảy chắn");

    const attack = createSession();
    attack.world.feed("set");
    while (attack.hits.length === 0) attack.world.tick();
    attack.control.startJump();
    attack.run(0.06);
    expect(attack.control.getSkill("primary")?.label).toBe("Đập bóng");
    expect(hits).toHaveLength(0);
  });

  it("bóng còn ở sân đối phương thì nút chính là đòn đứng, bấm ra cũng không lao người", () => {
    const duty: Duty = { role: null, isFrontRow: true, hasJustTouched: false, touches: 0, blockPartners: 0, isReceivingServe: false };
    // Đường bóng rơi xuống bên kia lưới, không bao giờ sang sân mình.
    const far = Array.from({ length: 300 }, (_, i) => new Vector3(-6 + i * 0.01, 3.6 - i * 0.012, 0));
    expect(pickByContext("ground", duty, { x: -6, z: 0 }, far, { x: 5, z: 0 })?.label).toBe("Đệm bóng");
    expect(pickByContext("ground", { ...duty, touches: 1 }, { x: -6, z: 0 }, far, { x: 5, z: 0 })?.label).toBe("Chuyền cao tay");

    const { world, control, player, hits, cues, run } = createSession();
    world.feed("free");
    while (hits.length === 0) world.tick();
    // Đối thủ chạm thêm lần nữa, bóng ở lại bên kia lưới.
    world.hitBall({ actor: world.rival, by: "palms", kind: "set", shot: { to: [-5, 1], apex: 6 }, power: 0.5 });
    run(0.1);
    expect(control.getSkill("primary")?.label).toBe("Đệm bóng");
    control.press("primary");
    run(0.1);
    control.release("primary");
    run(0.2);
    expect(cues).not.toContain("dive");
    expect(player.current?.def.id).toBe("D02");
    // Vung hụt một cú đệm thì nửa giây sau đã ra đòn tiếp được, không nằm sàn hơn hai giây.
    expect(control.freeAt - world.now).toBeLessThan(0.3);
  });

  it("đang nhảy mà luật không cho đập hay chắn thì nút chính là nhảy chuyền", () => {
    const front: Duty = { role: "outside", isFrontRow: true, hasJustTouched: false, touches: 1, blockPartners: 0, isReceivingServe: false };
    const back: Duty = { ...front, isFrontRow: false };
    const pick = (duty: Duty, ballX: number, x: number, takeoffX = x) => pickByContext("air", duty, { x: ballX, z: 0 }, [], { x, z: 0 }, takeoffX)?.label;
    expect(pick(front, 3, 2)).toBe("Đập bóng");
    expect(pick(front, -3, 1)).toBe("Nhảy chắn");
    // Hàng sau: giậm nhảy sau vạch 3 m thì vẫn đập được dù đang bay vào trong vạch.
    expect(pick(back, 3, 2.6, 3.4)).toBe("Đập bóng");
    expect(pick(back, 3, 2.6, 2.7)).toBe("Nhảy chuyền");
    expect(pick(back, -3, 1)).toBe("Nhảy chuyền");
    expect(pick({ ...back, role: "libero" }, 3, 5)).toBe("Nhảy chuyền");
    // Vừa chạm bóng thì đòn nào cũng bị từ chối, nên giữ nguyên đòn quen thuộc.
    expect(pick({ ...front, hasJustTouched: true }, 3, 2)).toBe("Đập bóng");

    const { world, control, hits, run } = createSession();
    world.role = "libero";
    world.feed("set");
    while (hits.length === 0) world.tick();
    control.startJump();
    run(0.06);
    expect(control.getSkill("primary")?.label).toBe("Nhảy chuyền");
    const option = control.getState().options.find(({ button, key }) => button === "primary" && key === null)!;
    expect(option.label).toBe("Nhảy chuyền");
    expect(option.blockedBy ?? "").not.toMatch(/Libero/);
  });

  it("bấm nút chính mà bóng ngoài tầm đệm thì tự đổi sang đòn cứu bóng còn kịp", () => {
    const { world, control, player, hits, run } = createSession();
    world.feed("serve");
    while (hits.length === 0) world.tick();
    const { x, z } = world.landing!.point;
    player.moveTo({ x: x + 0.9, z: z + 1.5, yaw: FACING_NET });
    const { path } = predictFlight(world.ball);
    const ready = path.length * FIXED_STEP - 0.45;
    run(ready);
    control.press("primary");
    run(0.08);
    control.release("primary");
    run(1);
    expect(hits.at(1)).toMatchObject({ kind: "dive", actor: 0 });
  });

  it("bóng bay ngoài tầm với thì không đập được, và báo lý do", () => {
    const { world, control, player, hits, cues, run } = createSession();
    world.feed("set");
    while (hits.length === 0) world.tick();
    player.moveTo({ x: 7, z: 4, yaw: FACING_NET });
    control.startJump();
    run(0.3);
    const spike = control.getState().options.find(({ button, key }) => button === "primary" && key === null)!;
    expect(spike).toMatchObject({ label: "Đập bóng", blockedBy: "Bóng còn xa" });
    control.press("primary");
    run(0.05);
    control.release("primary");
    expect(control.timing).toMatchObject({ result: "miss", reason: "blocked", note: "Bóng còn xa" });
    expect(cues).toContain("blocked");
    run(0.05);
    expect(player.current?.def.id).toBe("O05");
  });

  it("máy đang diễn mẫu thì không báo là chưa đánh được, vì bấm là cầm lại nhân vật ngay", () => {
    const { world, control, run } = createSession();
    world.perform("D02");
    run(0.5, () => expect(control.getState().recovery).toBeNull());
    expect(world.player.isBusy).toBe(true);
    control.key = "Q";
    control.press("primary");
    expect(world.isDrill).toBe(false);
    run(0.1);
    expect(control.charge?.power).toBeGreaterThan(0.05);
  });

  it("bóng đang trong cuộc thì không có đòn phát nào để chọn", () => {
    const { world, control, hits } = createSession();
    world.feed("free");
    while (hits.length === 0) world.tick();
    const labels = control.getState().options.map(({ label }) => label);
    expect(labels.length).toBeGreaterThan(8);
    expect(labels.some((label) => label.startsWith("Phát"))).toBe(false);
  });
});

describe("luật theo vai và vị trí", () => {
  const DUTY: Duty = { role: "outside", isFrontRow: true, hasJustTouched: false, touches: 0, blockPartners: 0, isReceivingServe: false };
  const [block, spike, pass] = ["Nhảy chắn", "Đập bóng", "Đệm bóng"].map(byLabel);

  it("libero không được chắn, không được đập, nhưng vẫn đỡ và chuyền được", () => {
    const attacks = listSkills("air").filter(({ skill }) => skill.kind === "spike" || skill.kind === "tip");
    expect(attacks.length).toBeGreaterThan(5);
    // Libero bị cấm vì chính vai của mình: tính là hàng trước hay giậm nhảy từ sau vạch 3 m cũng không được đập.
    for (const isFrontRow of [true, false]) {
      const libero: Duty = { ...DUTY, role: "libero", isFrontRow };
      for (const netDistance of [0.8, 2, 5]) {
        expect(getBlockReason(block, libero, netDistance)).toBe("Libero không được chắn");
        for (const { skill } of attacks) expect(getBlockReason(skill, libero, netDistance)).toBe("Libero không được đập");
        for (const { skill } of listSkills("air")) {
          if (skill.kind === "set") expect(getBlockReason(skill, libero, netDistance)).toBeNull();
        }
      }
      for (const { skill } of listSkills("ground")) expect(getBlockReason(skill, libero, 6)).toBeNull();
    }
  });

  it("hàng sau không được chắn, và chỉ được đập khi giậm nhảy sau vạch 3 m", () => {
    const back: Duty = { ...DUTY, isFrontRow: false };
    expect(getBlockReason(block, back, 0.8)).not.toBeNull();
    expect(getBlockReason(spike, back, 2)).not.toBeNull();
    expect(getBlockReason(spike, back, 3.4)).toBeNull();
    expect(getBlockReason(spike, DUTY, 2)).toBeNull();
  });

  it("vừa chạm bóng thì nhường đồng đội, đứng xa lưới thì không chắn, và không được chắn cú phát", () => {
    expect(getBlockReason(pass, { ...DUTY, hasJustTouched: true }, 5)).toBe("Nhường đồng đội chạm");
    expect(getBlockReason(block, { ...DUTY, hasJustTouched: true }, 0.8)).toBeNull();
    expect(getBlockReason(block, DUTY, 4)).toMatch(/xa lưới/);
    expect(getBlockReason(block, { ...DUTY, isReceivingServe: true }, 0.8)).toMatch(/phát/);
  });

  it("chọn vai libero ở sân thử thì nhảy lên bấm chắn chỉ nhận lời báo", () => {
    const { world, control, player, run } = createSession();
    world.role = "libero";
    player.moveTo({ x: 0.8, z: 0, yaw: FACING_NET });
    control.startJump();
    run(0.2);
    control.press("secondary");
    expect(control.timing).toMatchObject({ reason: "blocked", note: "Libero không được chắn" });
    run(0.1);
    expect(player.current?.def.group).not.toBe("block");
  });

  it("chọn vai libero ở sân thử thì nhảy lên bấm đập hay bỏ nhỏ chỉ nhận lời báo, nhảy chuyền thì vẫn lấy lực được", () => {
    /** Bóng đồng đội chuyền tới, nhảy lên rồi bấm nút này kèm phím này. Sân thử luôn tính người chơi là hàng trước. */
    const press = (role: "libero" | null, button: Button, key: SkillKey | null) => {
      const session = createSession();
      const { world, control, hits, run } = session;
      world.role = role;
      control.isContextual = false;
      world.feed("set");
      while (hits.length === 0) world.tick();
      control.startJump();
      run(0.25);
      control.key = key;
      control.press(button);
      return session;
    };
    const ATTACKS = [["primary", null, "Đập bóng"], ["primary", "E", "Bỏ nhỏ"], ["primary", "F", "Đập nhẹ"], ["secondary", "Q", "Đập chéo sân"]] as const;
    for (const [button, key, label] of ATTACKS) {
      const { control, player, cues, run } = press("libero", button, key);
      expect(control.charge).toBeNull();
      expect(control.timing).toMatchObject({ label, result: "miss", reason: "blocked", note: "Libero không được đập" });
      expect(cues).toEqual(["jump", "blocked"]);
      expect(control.getState().options.find((option) => option.button === button && option.key === key)).toMatchObject({ label, blockedBy: "Libero không được đập" });
      // Không giương tay đánh: vẫn là cú nhảy thường.
      run(0.2);
      expect(player.current?.def.id).toBe("O05");
      // Chơi tự do thì cùng lần bấm đó là lấy lực cho đúng đòn này.
      expect(press(null, button, key).control.getState().charge?.label).toBe(label);
    }
    const set = press("libero", "primary", "Q").control;
    expect(set.timing).toBeNull();
    expect(set.getState().charge?.label).toBe("Nhảy chuyền");
  });
});

describe("thể lực", () => {
  /** Phần thể lực mất đúng lúc thả chuột ra đòn này. */
  const getHitCost = (label: string, power: number, stamina = AVERAGE_ATTRIBUTES.stamina) => {
    const skill = byLabel(label);
    let cost = NaN;
    const { control } = perform(skill, getFeed(skill), {
      power,
      prepare: ({ control }) => {
        control.setAttributes({ ...AVERAGE_ATTRIBUTES, stamina });
        const { release } = control;
        control.release = (button) => {
          const { value } = control.stamina;
          release.call(control, button);
          cost = value - control.stamina.value;
        };
      },
    });
    expect(control.timing?.result).toBe("perfect");
    return cost;
  };

  it("nhảy tốn sức ngay lúc bật, ra đòn tốn theo loại đòn và theo lực", () => {
    const { control } = createSession();
    control.startJump();
    expect(1 - control.stamina.value).toBeCloseTo(STAMINA_CONFIG.jump, 6);
    expect(STAMINA_CONFIG.jump).toBeGreaterThan(0.02);

    const { hit } = STAMINA_CONFIG;
    expect(getHitCost("Đập bóng", 1)).toBeCloseTo(hit.spike, 6);
    // Đánh nhẹ thì tốn ít hơn: 40% phần cố định, phần còn lại theo lực.
    expect(getHitCost("Đập bóng", 0.4)).toBeCloseTo(hit.spike * 0.64, 6);
    expect(getHitCost("Đệm bóng", 1)).toBeCloseTo(hit.receive, 6);
    expect(getHitCost("Lao cứu bóng", 0.5)).toBeCloseTo(hit.dive * 0.7, 6);
    // Lao cứu bóng là đòn tốn sức nhất, rồi tới đập; đệm và chuyền gần như không tốn.
    expect(hit.dive).toBeGreaterThan(hit.spike);
    expect(hit.spike).toBeGreaterThan(hit.receive * 3);
    expect(hit.receive).toBeGreaterThan(hit.set);
  });

  it.each(["R", "Space", "T"] as const)("phát nhảy (%s) từ sát vạch cuối sân: đường ngắm lúc lấy lực trùng với đường sau khi tung, và bóng rơi đúng chỗ đã vẽ", (key) => {
    const { world, control, player, run } = createSession();
    let landing: { x: number; z: number } | null = null;
    world.onTouch = (touch) => {
      if (touch.isLanding) landing ??= touch.point;
    };
    world.feed("ball");
    run(0.3);
    player.moveTo({ x: 9.25, z: 0, yaw: FACING_NET });
    control.aim = { x: -6, z: 0 };
    control.key = key;
    control.press("primary");
    run(0.2);
    // Lấy đúng mức "Đủ lực" trên thanh lực, đòn nào không tính tầm theo lực thì lấy 60%.
    const power = control.getState().charge!.needed ?? 0.6;
    // Đường ngắm được tính lại ở mỗi bước, nên đặt lực rồi chạy thêm một bước mới đọc.
    control.charge!.power = power;
    world.tick();
    control.charge!.power = power;
    const charging = control.getTarget().preview!;
    control.release("primary");
    let tossed: typeof charging | null = null;
    run(6, () => {
      if (control.serveHitAt === null) return;
      tossed ??= control.getTarget().preview;
      if (world.now < control.serveHitAt) return;
      control.press("primary");
      control.release("primary");
    });
    expect(Math.hypot(charging.path[0].x - tossed!.path[0].x, charging.path[0].z - tossed!.path[0].z)).toBeLessThan(0.05);
    expect(Math.hypot(charging.landing.x - tossed!.landing.x, charging.landing.z - tossed!.landing.z)).toBeLessThan(0.05);
    expect(Math.hypot(landing!.x - charging.landing.x, landing!.z - charging.landing.z)).toBeLessThan(0.3);
    if (key === "R") expect(Math.hypot(landing!.x + 6, landing!.z)).toBeLessThan(0.3);
  });

  it("phát bóng cũng tốn sức theo lực", () => {
    const serve = (power: number) => {
      const { world, control, run } = createSession();
      let left = NaN;
      world.onHit = () => (left = control.stamina.value);
      world.feed("ball");
      run(0.3);
      control.press("primary");
      run(0.2);
      control.charge!.power = power;
      control.release("primary");
      run(5, () => {
        if (control.serveHitAt === null || world.now < control.serveHitAt) return;
        control.press("primary");
        control.release("primary");
      });
      return 1 - left;
    };
    expect(serve(1)).toBeCloseTo(STAMINA_CONFIG.hit.serve, 6);
    expect(serve(0.5)).toBeCloseTo(STAMINA_CONFIG.hit.serve * 0.7, 6);
  });

  it("thể lực vơi tới đâu thì chạy chậm và nhảy thấp tới đó: còn nửa thể lực thì đã chậm thấy rõ, cạn thì chậm gấp đôi chừng ấy", () => {
    const measure = (stamina: number) => {
      const { world, control, player, run } = createSession();
      // Giữ nguyên mức thể lực để độ mệt không đổi trong lúc đo.
      const hold = () => (control.stamina.value = stamina);
      player.moveTo({ x: 10, z: 0, yaw: FACING_NET });
      run(0.8, () => {
        hold();
        world.steer({ ...IDLE, x: -1 });
      });
      const speed = player.velocity.length();
      world.steer(IDLE);
      run(0.5, hold);
      let lift = 0;
      control.startJump();
      run(1.2, () => {
        hold();
        lift = Math.max(lift, player.airLift ?? 0);
      });
      return { speed, lift };
    };
    const [fresh, half, tired] = [1, 0.5, 0].map(measure);
    const { speed, jump } = STAMINA_CONFIG.tired;
    expect(half.speed).toBeCloseTo(fresh.speed * (1 - speed / 2), 2);
    expect(tired.speed).toBeCloseTo(fresh.speed * (1 - speed), 2);
    expect(speed).toBeGreaterThanOrEqual(0.25);
    // Độ cao nhảy theo bình phương thời gian trên không, nên giảm đúng theo tỉ lệ thể lực đã mất.
    expect(half.lift).toBeCloseTo(fresh.lift * (1 - jump / 2), 2);
    expect(tired.lift).toBeCloseTo(fresh.lift * (1 - jump), 2);
  });

  it("bóng đang trong cuộc thì chạy thường cũng hao, đứng yên không hồi; chạy nước rút hao nhanh gấp mấy lần; bóng chạm sàn là hết pha thì đầy lại", () => {
    const { world, control, player, hits, run } = createSession();
    // Đứng hẳn ra ngoài để không đụng vào quả bóng đối thủ đưa sang.
    player.moveTo({ x: 6, z: 7, yaw: FACING_NET });
    world.feed("free");
    while (hits.length === 0) world.tick();
    expect(world.isBallInPlay && !world.isBallDead).toBe(true);
    const at = () => control.stamina.value;
    let before = at();
    run(0.4, () => world.steer(IDLE));
    expect(at()).toBe(before);
    let direction = 1;
    const shuttle = (isSprinting: boolean) => () => {
      if ((player.placement.z - 7) * direction > 0.8) direction *= -1;
      world.steer({ ...IDLE, z: direction, isSprinting });
    };
    before = at();
    run(0.5, shuttle(false));
    const jog = before - at();
    expect(jog).toBeGreaterThan(STAMINA_CONFIG.runPerSecond * 0.5 * 0.7);
    expect(jog).toBeLessThanOrEqual(STAMINA_CONFIG.runPerSecond * 0.5 + 1e-9);
    before = at();
    run(0.5, shuttle(true));
    expect(before - at()).toBeGreaterThan(jog * 3);
    expect(world.isBallInPlay && !world.isBallDead).toBe(true);
    expect(at()).toBeLessThan(1);
    // Bóng rơi xuống sàn: hết pha.
    run(6, () => world.steer(IDLE));
    expect(world.ballMark).not.toBeNull();
    expect(at()).toBe(1);
  });

  it("không có bóng trong cuộc thì chạy thường không hao, đứng nghỉ thì hồi dần", () => {
    const { world, control, run } = createSession();
    control.stamina.value = 0.5;
    run(1, () => world.steer({ ...IDLE, z: 1 }));
    expect(control.stamina.value).toBeGreaterThan(0.5);
    const moving = control.stamina.value;
    run(1, () => world.steer(IDLE));
    expect(control.stamina.value - moving).toBeGreaterThan(moving - 0.5);
  });

  it("càng mệt thì phản xạ càng kém: bấm lệch 0,045 giây lúc khoẻ là hoàn hảo, lúc cạn thể lực chỉ còn là tốt", () => {
    const pass = findSkill("ground", "primary", null)!;
    const getResult = (stamina: number) => {
      const { world, control, player, hits, run } = createSession();
      // Đo riêng phần của thể lực: tắt phần nới mốc chấm nhịp dành cho người chơi.
      Object.assign(control, { isContextual: false, isAssisted: false });
      const hold = () => (control.stamina.value = stamina);
      world.feed("serve");
      while (hits.length === 0) world.tick();
      const { path } = predictFlight(world.ball);
      const { def, contact, seconds } = getSwing(pass, pass.clips[0]);
      const reach = toCourt({ x: 0, z: 0, yaw: FACING_NET }, getTouchPoint(def, contact.by, contact.at));
      const index = path.findIndex(({ y }, i) => i > 0 && y <= reach.y && path[i - 1].y > y);
      player.moveTo({ x: path[index].x - reach.x, z: path[index].z - reach.z, yaw: FACING_NET });
      run(index * FIXED_STEP - seconds + 0.045 - 0.2, hold);
      control.press("primary");
      run(0.2, hold);
      control.release("primary");
      hold();
      const reflexes = control.reflexes;
      run(1);
      return { result: control.timing?.result, reflexes };
    };
    const [fresh, half, spent] = [1, 0.5, 0].map(getResult);
    expect(fresh).toEqual({ result: "perfect", reflexes: 1 });
    expect(half.reflexes).toBeCloseTo(1 - STAMINA_CONFIG.tired.reaction / 2, 6);
    expect(spent.reflexes).toBeCloseTo(1 - STAMINA_CONFIG.tired.reaction, 6);
    expect(spent.result).toBe("good");
  });

  it("bền sức hơn thì ra đòn tốn ít sức hơn và đứng nghỉ hồi nhanh hơn", () => {
    expect(getHitCost("Đập bóng", 1, 1)).toBeLessThan(getHitCost("Đập bóng", 1, 0.2) * 0.6);
    const rest = (stamina: number) => {
      const { world, control, run } = createSession();
      control.setAttributes({ ...AVERAGE_ATTRIBUTES, stamina });
      control.stamina.value = 0.5;
      run(2, () => world.steer(IDLE));
      return control.stamina.value - 0.5;
    };
    const [durable, average, frail] = [1, 0.6, 0.2].map(rest);
    expect(average).toBeCloseTo(STAMINA_CONFIG.recoverPerSecond.still * 2, 2);
    expect(durable).toBeGreaterThan(average * 1.2);
    expect(frail).toBeLessThan(average * 0.8);
  });
});

describe("chỉ số", () => {
  it("chỉ số nào cũng có tác dụng, cao hơn thì luôn lợi hơn", () => {
    const LOWER_IS_BETTER = ["scatter", "overpower", "staminaDrain"];
    for (const id of ATTRIBUTE_IDS) {
      const [weak, strong] = [0.2, 1].map((value) => getModifiers({ ...AVERAGE_ATTRIBUTES, [id]: value }));
      const changed = (Object.keys(weak) as (keyof typeof weak)[]).filter((name) => weak[name] !== strong[name]);
      expect(changed.length).toBeGreaterThan(0);
      for (const name of changed) expect(strong[name] > weak[name]).toBe(!LOWER_IS_BETTER.includes(name));
    }
  });

  const withAttribute = (id: AttributeId, value: number) => ({ control }: ReturnType<typeof createSession>) => control.setAttributes({ ...AVERAGE_ATTRIBUTES, [id]: value });

  it("khoẻ hơn thì đập sâu nhanh hơn", () => {
    // Đập xuống gần lưới thì đường bóng dốc nên tốc độ bị lưới giới hạn; đập sâu mới thấy hết sức mạnh.
    const aim = { x: -8.4, z: -1 };
    const [weak, strong] = [0.2, 1].map((value) => perform(byLabel("Đập bóng"), "set", { aim, prepare: withAttribute("power", value) }).hit!.outgoing.length());
    expect(strong).toBeGreaterThan(weak * 1.08);
  });

  it("bật tốt hơn thì nhảy cao hơn, nhanh hơn thì chạy nhanh hơn", () => {
    const measure = (id: AttributeId, value: number) => {
      const session = createSession();
      withAttribute(id, value)(session);
      const { world, control, player, run } = session;
      player.moveTo({ x: 10, z: 0, yaw: FACING_NET });
      run(0.8, () => world.steer({ ...IDLE, x: -1 }));
      const speed = player.velocity.length();
      let lift = 0;
      control.startJump();
      run(1.2, () => (lift = Math.max(lift, player.airLift ?? 0)));
      return { speed, lift };
    };
    expect(measure("jump", 1).lift).toBeGreaterThan(measure("jump", 0.2).lift + 0.15);
    expect(measure("speed", 1).speed).toBeGreaterThan(measure("speed", 0.2).speed * 1.15);
  });

  it("phòng thủ tốt hơn thì đỡ được bóng rơi xa người hơn", () => {
    const pass = findSkill("ground", "primary", null)!;
    /** Đứng lệch `aside` mét so với chỗ tay gặp bóng rồi đệm đúng nhịp. */
    const receive = (defense: number, aside: number) => {
      const session = createSession();
      withAttribute("defense", defense)(session);
      const { world, control, player, hits, run } = session;
      // Đo riêng phần của chỉ số: tắt phần nới tầm với dành cho người chơi.
      Object.assign(control, { isContextual: false, isAssisted: false });
      world.feed("serve");
      while (hits.length === 0) world.tick();
      const { path } = predictFlight(world.ball);
      const { def, contact, seconds } = getSwing(pass, pass.clips[0]);
      const reach = toCourt({ x: 0, z: 0, yaw: FACING_NET }, getTouchPoint(def, contact.by, contact.at));
      const index = path.findIndex(({ y }, i) => i > 0 && y <= reach.y && path[i - 1].y > y);
      player.moveTo({ x: path[index].x - reach.x, z: path[index].z - reach.z + aside, yaw: FACING_NET });
      control.aim = { x: path[index].x - 4, z: path[index].z };
      run(index * FIXED_STEP - seconds - 0.2);
      control.press("primary");
      run(0.2);
      control.release("primary");
      run(1);
      return hits.length > 1 ? "touched" : control.timing?.reason;
    };
    expect([receive(0.2, 0.86), receive(0.6, 0.86)]).toEqual(["far", "touched"]);
    expect([receive(0.6, 1), receive(1, 1)]).toEqual(["far", "touched"]);
  });

  it("kỹ thuật tốt hơn thì cú đập xoáy hơn", () => {
    const getTopspin = (technique: number) => {
      let topspin = NaN;
      perform(byLabel("Đập bóng"), "set", {
        power: 0.5,
        prepare: (session) => {
          withAttribute("technique", technique)(session);
          const { world } = session;
          const { onHit } = world;
          world.onHit = (hit) => {
            onHit?.(hit);
            if (hit.actor === 0) topspin = world.ball.spin.z;
          };
        },
      });
      return topspin;
    };
    const [weak, average, strong] = [0.2, 0.6, 1].map(getTopspin);
    expect(average).toBeCloseTo(30, 0);
    expect(strong).toBeGreaterThan(average * 1.1);
    expect(weak).toBeLessThan(average * 0.9);
  });

  it("khoẻ hơn thì cú phát cao tay cùng mức lực đi xa hơn", () => {
    const serve = (power: number) => {
      const session = createSession();
      withAttribute("power", power)(session);
      const { world, control, run } = session;
      let landing: { x: number } | null = null;
      world.onTouch = (touch) => {
        if (touch.isLanding) landing ??= touch.point;
      };
      world.feed("ball");
      run(0.3);
      control.aim = { x: -6, z: 0 };
      control.press("primary");
      run(0.2);
      control.charge!.power = 0.5;
      control.release("primary");
      run(6, () => {
        if (control.serveHitAt === null || world.now < control.serveHitAt) return;
        control.press("primary");
        control.release("primary");
      });
      expect(control.timing).toMatchObject({ label: "Phát bóng cao tay", result: "perfect" });
      return (landing as { x: number } | null)!.x;
    };
    const [weak, strong] = [0.2, 1].map(serve);
    expect(strong).toBeLessThan(weak - 0.6);
  });

  it("phản xạ tốt hơn thì bấm lệch 0,055 giây vẫn là hoàn hảo", () => {
    const pass = findSkill("ground", "primary", null)!;
    const getResult = (reaction: number) => {
      const session = createSession();
      withAttribute("reaction", reaction)(session);
      const { world, control, player, hits, run } = session;
      // Đo riêng phần của chỉ số: tắt phần nới mốc chấm nhịp dành cho người chơi.
      Object.assign(control, { isContextual: false, isAssisted: false });
      world.feed("serve");
      while (hits.length === 0) world.tick();
      const { path } = predictFlight(world.ball);
      const { def, contact, seconds } = getSwing(pass, pass.clips[0]);
      const reach = toCourt({ x: 0, z: 0, yaw: FACING_NET }, getTouchPoint(def, contact.by, contact.at));
      const index = path.findIndex(({ y }, i) => i > 0 && y <= reach.y && path[i - 1].y > y);
      player.moveTo({ x: path[index].x - reach.x, z: path[index].z - reach.z, yaw: FACING_NET });
      run(index * FIXED_STEP - seconds + 0.055 - 0.2);
      control.press("primary");
      run(0.2);
      control.release("primary");
      run(1);
      return control.timing?.result;
    };
    expect(getResult(1)).toBe("perfect");
    expect(getResult(0.2)).toBe("good");
  });
});

describe("trợ giúp người chơi", () => {
  const pass = byLabel("Đệm bóng");

  /** Đứng lệch `aside` mét so với chỗ tay gặp bóng phát sang rồi đệm đúng nhịp. */
  const receive = (isAssisted: boolean, aside: number) => {
    const { world, control, player, hits, run } = createSession();
    Object.assign(control, { isContextual: false, isAssisted });
    world.feed("serve");
    while (hits.length === 0) world.tick();
    const { path } = predictFlight(world.ball);
    const { def, contact, seconds } = getSwing(pass, pass.clips[0]);
    const reach = toCourt({ x: 0, z: 0, yaw: FACING_NET }, getTouchPoint(def, contact.by, contact.at));
    const index = path.findIndex(({ y }, i) => i > 0 && y <= reach.y && path[i - 1].y > y);
    player.moveTo({ x: path[index].x - reach.x, z: path[index].z - reach.z + aside, yaw: FACING_NET });
    control.aim = { x: path[index].x - 4, z: path[index].z };
    run(index * FIXED_STEP - seconds - 0.2);
    control.press("primary");
    run(0.2);
    control.release("primary");
    run(1);
    return hits.length > 1 ? "touched" : control.timing?.reason;
  };

  /**
   * Thả chuột lúc này thì có chạm không, khi bóng đi theo đường `getPoint` trả về: `seconds` là số giây
   * kể từ bây giờ, `hand` là chỗ tay gặp bóng và `swing` là số giây vung tay chuẩn.
   * Dùng đòn chỉ có một động tác, để không có động tác thấp hơn nào đỡ thay.
   */
  const probe = (isAssisted: boolean, getPoint: (seconds: number, hand: Vector3, swing: number) => Vector3) => {
    const { world, control, player, hits } = createSession();
    Object.assign(control, { isContextual: false, isAssisted });
    world.feed("serve");
    while (hits.length === 0) world.tick();
    player.moveTo({ x: 5, z: 0, yaw: FACING_NET });
    control.aim = { x: 1, z: 0 };
    const skill = control.tune(byLabel("Chuyền nhanh"));
    const swing = getSwing(skill, skill.clips[0]);
    const hand = getReachPoint(swing, FACING_NET, false).add(new Vector3(5, 0, 0));
    const path = Array.from({ length: 240 }, (_, i) => getPoint((i + 1) * FIXED_STEP, hand, swing.seconds));
    world.getPath = () => path.slice(0, path.findIndex(({ y }) => y < 0.2) >>> 0);
    return control.probe(skill);
  };
  /** Bóng bay ngang qua đúng chỗ tay nhưng lệch tầm cao `rise` mét. */
  const fly = (isAssisted: boolean, rise: number) =>
    probe(isAssisted, (seconds, hand, swing) => new Vector3(hand.x + (swing - seconds) * 6, hand.y + rise, hand.z));
  /** Bóng rơi thẳng xuống qua đúng chỗ tay với tốc độ `speed` m/s, ngang tầm tay sau `lead` giây nữa. */
  const drop = (isAssisted: boolean, lead: number, speed: number) =>
    probe(isAssisted, (seconds, hand) => new Vector3(hand.x, hand.y + (lead - seconds) * speed, hand.z));

  /** Phát bóng cao tay, bấm lần thứ hai lệch `offset` giây so với lúc chuẩn (âm là sớm). */
  const serve = (isAssisted: boolean, offset: number) => {
    const { world, control, hits, run } = createSession();
    Object.assign(control, { isContextual: false, isAssisted });
    world.feed("ball");
    run(0.3);
    control.aim = { x: -6, z: 0 };
    control.press("primary");
    run(0.2);
    control.charge!.power = 0.5;
    control.release("primary");
    let [tossedAt, pressedAt, hitAt] = [null as number | null, null as number | null, null as number | null];
    run(6, () => {
      if (control.serveHitAt !== null) {
        tossedAt ??= world.now;
        hitAt = control.serveHitAt;
      }
      if (hitAt === null || pressedAt !== null || world.now < hitAt + offset) return;
      pressedAt = world.now;
      // Cú phát đã bị tính là hỏng thì lần bấm này không còn là lần bấm thứ hai nữa.
      if (!control.isServing) return;
      control.press("primary");
      control.release("primary");
    });
    // Lần bấm phải rơi đúng lúc định thử, tức là bóng đã được tung từ trước đó.
    expect(tossedAt! - hitAt!).toBeLessThan(offset);
    expect(pressedAt! - hitAt!).toBeCloseTo(offset, 2);
    return { touches: hits.length, ...control.timing };
  };

  it("sân tập cũng nới vùng chạm bóng như trong trận", () => {
    expect(createSession().control.isAssisted).toBe(true);
  });

  it("bóng rơi lệch 1 m: người chơi đệm được, máy với không tới", () => {
    expect([receive(false, 1), receive(true, 1)]).toEqual(["far", "touched"]);
  });

  it("vẫn có giới hạn: bóng rơi lệch 1,8 m thì người chơi cũng với không tới", () => {
    expect(receive(true, 1.8)).toBe("far");
  });

  it.each([["cao hơn", 0.3], ["thấp hơn", -0.3]])("bóng %s tầm tay 0,3 m: người chơi vẫn chạm, máy thì không", (_label, rise) => {
    expect(fly(false, rise)).toBeTypeOf("string");
    expect(fly(true, rise)).toMatchObject({ rise: expect.closeTo(rise, 2) });
  });

  it("bóng cao hơn tầm tay nửa mét thì người chơi cũng không chạm được", () => {
    expect(fly(true, 0.5)).toBeTypeOf("string");
  });

  it("thả chuột sớm 0,45 giây trước khi bóng tới tay: người chơi đứng chờ được, máy thì hụt vì sớm", () => {
    expect(drop(false, 0.45, 6)).toBe("early");
    const strike = drop(true, 0.45, 6);
    expect(strike).toMatchObject({ grade: "early" });
    expect((strike as { delay: number }).delay).toBeGreaterThan(0.38);
    expect((strike as { delay: number }).delay).toBeLessThanOrEqual(0.1 + 0.24 * HUMAN_ASSIST.timing);
  });

  it("thả sớm tới 0,7 giây thì người chơi cũng hụt", () => {
    expect(drop(true, 0.7, 6)).toBe("early");
  });

  it("thả chuột muộn, bóng rơi nhanh đã xuống ngang tay: người chơi vung gấp vẫn kịp, máy thì muộn", () => {
    expect(drop(false, 0, 11)).toBe("late");
    const strike = drop(true, 0, 11);
    // Muộn 0,104 giây: với mốc chấm đã nới thì vẫn là tốt.
    expect(strike).toMatchObject({ grade: "good" });
    // Vung trong 0,025 giây thay cho 0,04 giây: bóng mới rơi thêm chừng 0,28 m, còn trong tầm tay đã nới.
    expect((strike as { delay: number }).delay).toBeCloseTo(0.025, 3);
  });

  it("thả muộn nữa, bóng đã qua khỏi tay 0,05 giây, thì người chơi cũng hụt", () => {
    expect(drop(true, -0.05, 11)).toBe("late");
  });

  it("phát bóng, lần bấm thứ hai sớm hơn lúc chuẩn 0,4 giây: người chơi vẫn phát được, máy bị bỏ qua lần bấm", () => {
    expect(serve(false, -0.4)).toMatchObject({ touches: 0, result: "miss", reason: "unhit" });
    expect(serve(true, -0.4)).toMatchObject({ touches: 1, result: "early" });
  });

  it("phát bóng, lần bấm thứ hai muộn hơn lúc chuẩn 0,13 giây: người chơi vẫn chạm bóng, máy thì để bóng rơi", () => {
    expect(serve(false, 0.13)).toMatchObject({ touches: 0, result: "miss", reason: "unhit" });
    // Muộn 0,13 giây: với mốc chấm đã nới thì vẫn là tốt.
    expect(serve(true, 0.13)).toMatchObject({ touches: 1, result: "good" });
  });

  it("tầm với nới theo HUMAN_ASSIST, cả với đòn không ăn theo chỉ số phòng thủ", () => {
    const { control } = createSession();
    const [set, spike] = [byLabel("Chuyền cao tay"), byLabel("Đập bóng")];
    for (const skill of [pass, set, spike]) {
      control.isAssisted = false;
      const plain = control.tune(skill).reach;
      control.isAssisted = true;
      expect(control.tune(skill).reach).toBeCloseTo(plain * HUMAN_ASSIST.reach, 6);
    }
    // Phát bóng không có bóng tới để với nên không có gì để nới.
    expect(control.tune(byLabel("Phát bóng cao tay")).reach).toBe(0);
  });
});

describe("bấm liên tục và bấm chồng", () => {
  it("bấm loạn mọi nút trong nhiều pha bóng thì không bao giờ kẹt, không ra khỏi sân", () => {
    const { world, control, player, run } = createSession();
    const random = seededRandom(7);
    const pick = <T,>(items: readonly T[]) => items[Math.floor(random() * items.length)];
    let [stick, busy, longest] = [IDLE, 0, 0];
    run(90, () => {
      if (random() < 0.02) stick = { x: pick([-1, 0, 1]), z: pick([-1, 0, 1]), isSprinting: random() < 0.4, isCrouching: random() < 0.2 };
      world.steer(stick);
      if (random() < 0.01) control.key = pick([null, "Space", "Q", "E", "R", "T", "F", "G"]);
      if (random() < 0.02) control.press(pick(["primary", "secondary"]));
      if (random() < 0.02) control.release(pick(["primary", "secondary"]));
      if (random() < 0.004) control.startJump();
      if (random() < 0.002) control.dive({ x: pick([-1, 0, 1]), z: pick([-1, 0, 1]) });
      if (random() < 0.002) control.cancelCharge();
      if (random() < 0.0012) world.feed(pick(["free", "serve", "spike", "set", "ball"]));
      if (random() < 0.02) control.aim = { x: random() * 20 - 10, z: random() * 12 - 6 };
      busy = player.isBusy ? busy + 1 : 0;
      longest = Math.max(longest, busy);
      const { x, z, yaw } = player.placement;
      expect(Number.isFinite(x + z + yaw)).toBe(true);
      expect(x).toBeGreaterThan(0.1);
      expect(Math.abs(z)).toBeLessThan(9);
    });
    // Dài nhất là một cú phát nhảy nối liền với một cú lao, sau đó phải được tự do.
    expect(longest * FIXED_STEP).toBeLessThan(9);
    control.key = null;
    control.cancelCharge();
    run(6, () => world.steer(IDLE));
    player.moveTo({ x: 6, z: 0, yaw: FACING_NET });
    run(0.5, () => world.steer({ ...IDLE, z: 1 }));
    expect(player.placement.z).toBeGreaterThan(0.8);
  });
});
