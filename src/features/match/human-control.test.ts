import { Vector3 } from "three";
import { describe, expect, it, vi } from "vitest";
import { FIXED_STEP } from "@/features/ball/ball-simulation";
import { AVERAGE_ATTRIBUTES } from "@/features/gameplay/attributes";
import { DEFAULT_LOOKS } from "@/features/player/look";
import type { Stick } from "@/features/gameplay/input/controllable";
import { FACING_NET } from "@/features/gameplay/placement";
import type { HitKind } from "@/features/vfx/events";
import { seededRandom } from "@/lib/random";
import type { Athlete } from "./athlete";
import { buildLineup, type CourtRole, type TeamSize } from "./lineup";
import { FORMATS } from "./match-rules";
import { MatchWorld, type MatchOptions } from "./match-world";
import { turn } from "./sides";

// Vài bài mô phỏng cả phút thi đấu, máy đang bận thì lâu hơn mức 5 giây mặc định.
vi.setConfig({ testTimeout: 30_000 });

const IDLE: Stick = { x: 0, z: 0, isSprinting: false, isCrouching: false };
type Setup = Partial<MatchOptions> & { size?: TeamSize; role?: CourtRole };

function createWorld({ size = 4, role = "outside", ...options }: Setup = {}) {
  const human = { number: 10, role, attributes: AVERAGE_ATTRIBUTES, look: DEFAULT_LOOKS.male };
  return new MatchWorld({
    format: FORMATS.quick, seed: 5, levels: ["normal", "normal"], firstServer: 1,
    lineups: [buildLineup(size, seededRandom(1), human), buildLineup(size, seededRandom(2))],
    ...options,
  });
}

function run(world: MatchWorld, seconds: number, until: () => boolean = () => false) {
  const end = world.now + seconds;
  while (world.now < end && !until()) world.tick();
  return world;
}

describe("đổi người", () => {
  it("bấm liên tiếp thì lần lượt qua đủ cả đội, mỗi lúc chỉ một người nhận lệnh", () => {
    const world = createWorld({ size: 6 });
    run(world, 1);
    const seen = new Set([world.human]);
    for (let i = 0; i < 5; i++) {
      const old = world.human!;
      const next = world.switchHuman();
      expect(next).toBe(world.human);
      expect(next).not.toBe(old);
      expect(old.control.isContextual).toBe(false);
      expect(next!.control.isContextual).toBe(true);
      // Vùng chạm bóng nới rộng đi theo người đang được điều khiển, đồng đội máy thì không có.
      expect(world.athletes.filter(({ control }) => control.isAssisted)).toEqual([next]);
      expect(world.athletes.filter(({ isHuman }) => isHuman)).toHaveLength(1);
      seen.add(next);
      run(world, 0.1);
    }
    expect(seen.size).toBe(6);
  });

  it("trong pha bóng thì chuyển tới người gần điểm rơi nhất, không chọn người vừa chạm bóng", () => {
    const world = createWorld({ size: 6, format: FORMATS.single });
    let [checks, lastAt] = [0, -Infinity];
    world.onHit = (_, athlete) => {
      const { flight, human, now } = world;
      // Bấm lại ngay thì là lần lượt qua từng người, nên mỗi lần thử cách nhau vài giây.
      if (now < lastAt + 2 || athlete.team !== 0 || athlete === human || flight?.owner !== 0 || !flight.landing) return;
      const { x, z } = flight.landing.point;
      const next = world.switchHuman()!;
      expect(next).not.toBe(athlete);
      const getGap = ({ motion: { placement } }: typeof next) => Math.hypot(placement.x - x, placement.z - z);
      for (const mate of world.teams[0]) if (mate !== athlete && mate !== human) expect(getGap(next)).toBeLessThanOrEqual(getGap(mate));
      [checks, lastAt] = [checks + 1, now];
    };
    run(world, 200, () => checks >= 4);
    expect(checks).toBe(4);
  });

  it("người vừa rời tay được máy điều khiển tiếp và vẫn chạm bóng được", () => {
    const world = createWorld({ size: 3, format: FORMATS.single });
    const [first] = [world.human!];
    run(world, 1);
    world.switchHuman();
    let hits = 0;
    world.onHit = (_, athlete) => {
      if (athlete === first) hits++;
      expect(athlete).not.toBe(world.human);
    };
    run(world, 120, () => hits > 2);
    expect(hits).toBeGreaterThan(2);
  });

  it("đang cầm bóng chờ phát mà đổi người thì máy phát thay", () => {
    const world = createWorld({ size: 3, firstServer: 0, role: "setter" });
    expect(world.server).toBe(world.human);
    run(world, 8, () => world.phase === "serving");
    const server = world.server;
    world.switchHuman();
    run(world, 6, () => world.phase === "rally");
    expect(world.phase).toBe("rally");
    expect(world.flight?.hitter).toBe(server);
  });

  it("đang lấy lực mà đổi người thì đòn đó bị bỏ, người mới bắt đầu từ đầu", () => {
    const world = createWorld({ size: 4 });
    run(world, 12, () => world.phase === "rally");
    const old = world.human!;
    old.control.key = "Q";
    old.control.press("primary");
    run(world, 0.1);
    expect(old.control.charge).not.toBeNull();
    world.switchHuman();
    expect(old.control.charge).toBeNull();
    expect(old.control.key).toBeNull();
    expect(world.human!.control.charge).toBeNull();
  });

  it("đồng đội đã tung bóng phát thì đổi người bỏ qua người đó, cú phát vẫn được đánh", () => {
    const world = createWorld({ size: 4, firstServer: 0 });
    const { server } = world;
    expect(server).not.toBe(world.human);
    run(world, 12, () => world.flight?.kind === "toss");
    expect(server.control.isServing).toBe(true);
    expect(world.switchHuman()).not.toBe(server);
    expect(world.human).not.toBe(server);
    run(world, 4, () => world.phase !== "serving");
    expect(world.phase).toBe("rally");
    expect(world.flight).toMatchObject({ hitter: server, kind: "serve" });

    // Đội hai người thì trong lúc đó không còn ai để đổi sang.
    const pair = createWorld({ size: 2, firstServer: 0 });
    expect(pair.server).not.toBe(pair.human);
    run(pair, 12, () => pair.flight?.kind === "toss");
    expect(pair.switchHuman()).toBeNull();
  });

  it("nhận đồng đội thì không nhận luôn kết quả canh giờ mà máy vừa đánh bằng người đó", () => {
    const world = createWorld({ size: 6, format: FORMATS.single });
    const mates = world.teams[0].filter((mate) => mate !== world.human);
    run(world, 120, () => mates.filter(({ control }) => control.timing).length >= 2);
    const touched = mates.filter(({ control }) => control.timing);
    expect(touched.length).toBeGreaterThanOrEqual(2);
    const seen = new Set<unknown>();
    for (let i = 0; i < 5; i++) {
      const next = world.switchHuman();
      if (!next) continue;
      seen.add(next);
      expect(next.control.timing).toBeNull();
      expect(next.control.getState().timing).toBeNull();
    }
    expect(touched.some((mate) => seen.has(mate))).toBe(true);
  });

  it("thả đồng đội ra giữa lúc chờ đối phương phát thì máy đưa người đó về lại chỗ", () => {
    const world = createWorld({ size: 4, firstServer: 1 });
    run(world, 12, () => world.phase === "serving");
    const old = world.human!;
    const spot = world.getSetupSpot(old);
    const getGap = () => Math.hypot(old.motion.placement.x - spot.x, old.motion.placement.z - spot.z);
    for (let i = 0; i < 0.6 / FIXED_STEP && world.phase === "serving"; i++) {
      world.steer({ ...IDLE, x: -1, isSprinting: true });
      world.tick();
    }
    expect(world.phase).toBe("serving");
    expect(getGap()).toBeGreaterThan(1.5);
    world.switchHuman();
    run(world, 8, () => world.phase === "rally");
    expect(world.phase).toBe("rally");
    expect(getGap()).toBeLessThan(0.5);
  });

  it.each([1.5, 1, 0.5])("đồng hồ phát bóng còn %s giây mà giao cho máy thì máy phát ngay, không để hết giờ", (left) => {
    const world = createWorld({ size: 3, firstServer: 0, role: "setter", serveSeconds: 8 });
    expect(world.server).toBe(world.human);
    run(world, 8, () => world.phase === "serving");
    run(world, 12, () => world.serveRemaining! <= left);
    const reasons: string[] = [];
    world.onPoint = ({ reason }) => reasons.push(reason);
    world.switchHuman();
    run(world, 6, () => world.phase !== "serving");
    expect(reasons).toEqual([]);
    expect(world.phase).toBe("rally");
  });
});

describe("về đội hình", () => {
  it("chạm phím đi rồi buông thì dừng lại, không chạy tiếp một mạch", () => {
    const world = createWorld();
    run(world, 0.2);
    for (let i = 0; i < 24; i++) {
      world.steer({ ...IDLE, z: 1 });
      world.tick();
    }
    const { z } = world.human!.motion.placement;
    for (let i = 0; i < 240; i++) {
      world.steer(IDLE);
      world.tick();
    }
    expect(Math.abs(world.human!.motion.placement.z - z)).toBeLessThan(0.8);
    expect(world.human!.motion.velocity.length()).toBeLessThan(0.05);
  });

  it("tới lượt phát mà chạy đi chỗ khác thì được đưa về sau vạch, không bị nhấc bổng qua sân", () => {
    const world = createWorld({ size: 3, firstServer: 0, role: "setter" });
    const { placement } = world.human!.motion;
    let [longest, last] = [0, { ...placement }];
    run(world, 20, () => {
      if (world.phase === "setup") world.steer({ ...IDLE, x: -1 });
      longest = Math.max(longest, Math.hypot(placement.x - last.x, placement.z - last.z));
      last = { ...placement };
      return world.phase === "serving";
    });
    expect(world.phase).toBe("serving");
    expect(placement.x).toBeGreaterThan(9);
    expect(longest).toBeLessThan(0.05);
  });

  it("tới lượt phát mà cứ lao người về phía lưới thì hết giờ lệnh bị bỏ qua, trận vẫn tới lúc phát bóng", () => {
    const world = createWorld({ size: 3, firstServer: 0, role: "setter", serveSeconds: 8 });
    const { control, motion: { placement } } = world.human!;
    let [steps, dives] = [0, 0];
    control.onCue = (cue) => {
      if (cue === "dive") dives++;
    };
    run(world, 30, () => {
      if (world.phase === "setup" && steps++ % 12 === 0) {
        world.steer({ ...IDLE, x: -1 });
        world.act(() => control.dive({ x: -1, z: 0 }));
      }
      return world.phase === "serving";
    });
    expect(dives).toBeGreaterThan(0);
    expect(world.phase).toBe("serving");
    expect(placement.x).toBeGreaterThan(9);
  });

  it.each(["T", "Space"] as const)("phát bóng nhảy bằng phím %s vẫn bật lên từ sau vạch cuối sân, kể cả khi đã bước lên sát vạch", (key) => {
    const serveFrom = (isAtLine: boolean) => {
      const world = createWorld({ size: 3, firstServer: 0, role: "setter" });
      run(world, 8, () => world.phase === "serving");
      const { control, motion } = world.human!;
      for (let i = 0; isAtLine && i < 2 / FIXED_STEP; i++) {
        world.steer({ ...IDLE, x: -1 });
        world.tick();
      }
      world.steer(IDLE);
      const startX = motion.placement.x;
      control.key = key;
      control.press("primary");
      control.charge!.power = 0.8;
      control.release("primary");
      let takeoffX = Infinity;
      run(world, 4, () => {
        const jump = motion.current?.def.jumps?.[0];
        if (jump && takeoffX === Infinity && motion.current!.time >= jump.takeoff) takeoffX = motion.placement.x;
        return takeoffX !== Infinity;
      });
      return { startX, takeoffX };
    };
    const fromSpot = serveFrom(false);
    expect(fromSpot.startX).toBeGreaterThan(11);
    expect(fromSpot.takeoffX).toBeGreaterThan(9);
    expect(fromSpot.takeoffX).toBeLessThan(10.5);
    const fromLine = serveFrom(true);
    expect(fromLine.startX).toBeLessThan(9.5);
    expect(fromLine.takeoffX).toBeGreaterThan(9);
    expect(fromLine.takeoffX).toBeLessThanOrEqual(fromLine.startX);
  });
});

describe("luật áp dụng cho người chơi", () => {
  it("không chắn được cú phát của đối phương", () => {
    const world = createWorld({ size: 3 });
    run(world, 12, () => world.phase === "serving");
    const { control, motion } = world.human!;
    motion.moveTo({ x: 0.7, z: 0, yaw: FACING_NET });
    control.startJump();
    run(world, 0.2);
    control.press("secondary");
    expect(control.timing).toMatchObject({ result: "miss", note: "Không được chắn cú phát" });
  });

  it("vừa chạm bóng xong thì chưa được chạm tiếp, đồng đội chạm rồi mới được", () => {
    const world = createWorld({ size: 2 });
    run(world, 12, () => world.phase === "rally" && world.flight?.owner === 0);
    const human = world.human!;
    world.hitBall(human, { actor: human.motion, by: "palms", kind: "receive", shot: { to: [3, 0], apex: 5 }, power: 0.5, grade: "perfect" });
    expect(world.getDuty(human)).toMatchObject({ hasJustTouched: true, touches: 1 });
    human.control.key = "Q";
    human.control.press("primary");
    expect(human.control.charge).toBeNull();
    expect(human.control.timing).toMatchObject({ note: "Nhường đồng đội chạm" });
    const mate = world.teams[0].find((athlete) => athlete !== human)!;
    world.hitBall(mate, { actor: mate.motion, by: "palms", kind: "set", shot: { to: [2, 0], apex: 5 }, power: 0.5, grade: "perfect" });
    expect(world.getDuty(human)).toMatchObject({ hasJustTouched: false, touches: 2 });
    human.control.press("primary");
    expect(human.control.charge).not.toBeNull();
  });

  it("đồng đội giơ tay sát bên thì thành chắn đôi, chắn ba với tay nới rộng", () => {
    const world = createWorld({ size: 6, firstServer: 0 });
    // Chờ đội khách đỡ bước một, rồi cho một người khác của họ chuyền: lúc đó đội nhà mới được phép chắn.
    run(world, 20, () => world.phase === "rally" && world.rally.team === 1 && world.rally.touches === 1 && world.rally.lastKind !== "serve");
    const setter = world.teams[1].find(({ order }) => order !== world.rally.athlete)!;
    world.hitBall(setter, { actor: setter.motion, by: "palms", kind: "set", shot: { to: [2, 0], apex: 6 }, power: 0.5, grade: "perfect" });
    expect(world.phase).toBe("rally");
    const front = world.teams[0].filter(({ slot }) => slot >= 1 && slot <= 3);
    front.forEach(({ motion, control }, i) => {
      motion.moveTo({ x: 0.6, z: (i - 1) * 0.8, yaw: FACING_NET });
      control.startJump();
    });
    run(world, 0.2);
    expect(world.getDuty(front[1]).blockPartners).toBe(0);
    front.forEach(({ control }) => control.press("secondary"));
    expect(front.map((athlete) => world.getDuty(athlete).blockPartners)).toEqual([2, 2, 2]);
    run(world, 0.15);
    expect(front[1].motion.current?.def.id).toBe("B05");
    front[2].motion.placement.z = 4;
    expect(front.map((athlete) => world.getDuty(athlete).blockPartners)).toEqual([1, 1, 0]);
  });

  it("có đồng đội giơ tay sát bên thì tay chắn che rộng hơn: bóng lệch 0,95 m thì một người chắn lọt, chắn đôi chạm được", () => {
    /** Người chơi nhảy chắn ở giữa lưới, bóng đập thẳng qua lệch `aside` mét về phía không có đồng đội. */
    const block = (hasPartner: boolean, aside = 0.95) => {
      const world = createWorld({ size: 4, firstServer: 0 });
      // Chờ đội khách đỡ bước một, để cú đập dựng bên dưới là lần chạm thứ hai hợp lệ của họ.
      run(world, 20, () => world.phase === "rally" && world.rally.team === 1 && world.rally.touches === 1 && world.rally.lastKind !== "serve");
      expect(world.rally).toMatchObject({ team: 1, touches: 1 });
      const human = world.human!;
      const mate = world.teams[0].find((athlete) => athlete !== human && athlete.slot >= 1)!;
      const spiker = world.teams[1].find(({ order }) => order !== world.rally.athlete)!;
      const blockers = hasPartner ? [human, mate] : [human];
      blockers.forEach(({ motion, control }, i) => {
        motion.moveTo({ x: 0.6, z: i * -0.8, yaw: FACING_NET });
        control.startJump();
      });
      run(world, 0.2);
      blockers.forEach(({ control }) => control.press("secondary"));
      run(world, 0.2);
      expect(human.control.isBlocking).toBe(true);
      expect(world.getDuty(human).blockPartners).toBe(hasPartner ? 1 : 0);
      world.ball.place(new Vector3(-1, 3.2, aside));
      world.tick();
      const blocked: Athlete[] = [];
      world.onHit = (hit, athlete) => {
        if (hit.kind === "block") blocked.push(athlete);
      };
      world.hitBall(spiker, { actor: spiker.motion, by: "rightPalm", kind: "spike", shot: { to: [-7, -aside], speed: 18 }, power: 0.8, grade: "perfect" });
      expect(world.phase).toBe("rally");
      run(world, 0.3);
      return { human, blocked, label: human.control.timing?.label };
    };
    const single = block(false);
    expect(single.blocked).toEqual([]);
    // Tay chắn của người chơi được nới rộng: lệch 0,64 m, quá tầm 0,55 m của máy, thì một mình vẫn chạm.
    const near = block(false, 0.64);
    expect(near.blocked).toEqual([near.human]);
    const double = block(true);
    expect(double.blocked).toEqual([double.human]);
    expect(double.label).toBe("Chắn đôi");
  });

  it("đội sáu người: đang ở hàng sau thì không được chắn, không được đập khi nhảy trước vạch 3 m; ở hàng trước thì được", () => {
    /** Nhảy ở chỗ cách lưới `x` mét rồi bấm nút này, không kèm phím. */
    const tryAt = (role: CourtRole, x: number, button: "primary" | "secondary") => {
      const world = createWorld({ size: 6, role, firstServer: 0 });
      run(world, 12, () => world.phase === "rally");
      const human = world.human!;
      const { control, motion } = human;
      control.isContextual = false;
      motion.moveTo({ x, z: 0, yaw: FACING_NET });
      control.startJump();
      run(world, 0.2);
      control.press(button);
      return { slot: human.slot, isFrontRow: world.getDuty(human).isFrontRow, note: control.timing?.note, isBlocking: control.isBlocking, charge: control.getState().charge?.label };
    };
    // Chủ công của đội này bắt đầu ở vị trí 4 (hàng sau), đối chuyền ở vị trí 3 (hàng trước).
    expect(tryAt("outside", 0.8, "secondary")).toEqual({ slot: 4, isFrontRow: false, note: "Hàng sau không được chắn", isBlocking: false, charge: undefined });
    expect(tryAt("outside", 0.8, "primary")).toMatchObject({ slot: 4, note: "Phải nhảy sau vạch 3 m", charge: undefined });
    // Giậm nhảy từ sau vạch 3 m thì hàng sau vẫn được đập.
    expect(tryAt("outside", 3.6, "primary")).toMatchObject({ slot: 4, note: undefined, charge: "Đập bóng" });
    expect(tryAt("opposite", 0.8, "secondary")).toEqual({ slot: 3, isFrontRow: true, note: undefined, isBlocking: true, charge: undefined });
    expect(tryAt("opposite", 0.8, "primary")).toMatchObject({ slot: 3, note: undefined, charge: "Đập bóng" });
  });

  it("đang giơ tay chắn thì giữ phím ngang để lái sang bên", () => {
    const measure = (z: number) => {
      const world = createWorld({ size: 3 });
      run(world, 12, () => world.phase === "rally");
      const setter = world.teams[1][0];
      world.hitBall(setter, { actor: setter.motion, by: "palms", kind: "set", shot: { to: [2, 0], apex: 6 }, power: 0.5, grade: "perfect" });
      const { motion, control } = world.human!;
      motion.moveTo({ x: 0.6, z: 0, yaw: FACING_NET });
      control.startJump();
      run(world, 0.2);
      control.press("secondary");
      for (let i = 0; i < 0.6 / FIXED_STEP; i++) {
        world.steer({ ...IDLE, z });
        world.tick();
      }
      return motion.placement.z;
    };
    expect(measure(1)).toBeGreaterThan(0.4);
    expect(measure(-1)).toBeLessThan(-0.4);
    expect(Math.abs(measure(0))).toBeLessThan(0.05);
  });

  it("đồng hồ phát bóng dừng khi đã vào động tác phát, không cắt ngang cú đánh", () => {
    const world = createWorld({ size: 3, firstServer: 0, role: "setter", serveSeconds: 8 });
    run(world, 8, () => world.phase === "serving");
    const { control } = world.human!;
    run(world, 12, () => world.serveRemaining! < 0.15);
    control.press("primary");
    control.charge!.power = 0.5;
    control.release("primary");
    const reasons: string[] = [];
    world.onPoint = ({ reason }) => reasons.push(reason);
    expect(world.serveRemaining).toBeNull();
    let hasPressed = false;
    run(world, 3, () => {
      if (!hasPressed && control.serveHitAt !== null && world.now >= control.serveHitAt) {
        hasPressed = true;
        control.press("primary");
      }
      return world.phase === "rally";
    });
    expect(world.phase).toBe("rally");
    expect(reasons).not.toContain("serveClock");
  });
});

describe("đường bóng xem trước", () => {
  it.each([null, "Space", "Q"] as const)("phát bóng với phím %s: điểm rơi vẽ cho người chơi trùng chỗ bóng thật rơi", (key) => {
    const world = createWorld({ size: 3, firstServer: 0, role: "setter" });
    run(world, 8, () => world.phase === "serving");
    const { control } = world.human!;
    control.random = () => 0;
    control.aim = { x: -6, z: 1.5 };
    control.key = key;
    control.press("primary");
    control.charge!.power = 0.6;
    // Lúc đang lấy lực và lúc bóng đã tung đều phải vẽ cùng một điểm rơi.
    const shown = [control.getTarget().preview];
    control.release("primary");
    run(world, 4, () => {
      if (control.serveHitAt !== null) shown[1] = control.getTarget().preview;
      if (control.serveHitAt !== null && world.now >= control.serveHitAt) control.press("primary");
      return world.phase === "rally";
    });
    expect(world.phase).toBe("rally");
    expect(control.timing?.result).toBe("perfect");
    const real = world.flight!.landing!;
    expect(real.point.x).toBeLessThan(-3);
    expect(shown).toHaveLength(2);
    for (const preview of shown) {
      expect(Math.hypot(preview!.landing.x - real.point.x, preview!.landing.z - real.point.z)).toBeLessThan(0.05);
      expect(preview!.inBounds).toBe(real.inBounds);
      expect(preview!.path.length).toBeGreaterThan(50);
    }
  });

  it.each([0, 1] as const)("đội %i: đường bóng tính trước trùng từng bước với đường bóng thật của cú đánh đó, theo hệ trục của đội mình", (team) => {
    const world = createWorld({ size: 3 });
    run(world, 12, () => world.phase === "rally");
    const athlete = world.teams[team][1];
    const shot = { to: [-5, 2] as [number, number], apex: 5, topspin: 10 };
    const predicted = athlete.preview(world.balls[team].position.clone(), shot);
    world.hitBall(athlete, { actor: athlete.motion, by: "palms", kind: "set", shot, power: 0.5, grade: "perfect" });
    const real = world.getPath(team);
    expect(real.length).toBeGreaterThan(100);
    expect(predicted.path).toHaveLength(real.length);
    expect(Math.max(...real.map((point, i) => point.distanceTo(predicted.path[i])))).toBeLessThan(1e-6);
    const landing = turn(world.flight!.landing!.point.clone(), team);
    expect(predicted.landing!.point.distanceTo(landing)).toBeLessThan(1e-6);
    expect(predicted.landing!.inBounds).toBe(true);
    // Bóng rơi đúng chỗ đã chọn ở nửa sân đối phương của đội này.
    expect(Math.hypot(landing.x + 5, landing.z - 2)).toBeLessThan(0.05);
    expect(world.flight!.landing!.point.x * (team === 0 ? 1 : -1)).toBeLessThan(0);
  });
});

describe("chơi liên tục", () => {
  /**
   * Một trận bấm loạn. Chỉ đếm cú chạm bóng do chính các lệnh bấm ở đây gây ra: vung tay, phát bóng hay giơ tay chắn
   * phải bắt đầu khi người chơi đang cầm vận động viên đó và họ vẫn cầm tới lúc chạm. Đổi sang đồng đội mà máy đã
   * vung tay sẵn thì cú chạm đó là của máy, không tính.
   */
  const playRandomly = (seed: number) => {
    const world = createWorld({ size: 4, format: FORMATS.quick, firstServer: 0, serveSeconds: 8 });
    const random = seededRandom(seed);
    const pick = <T,>(items: readonly T[]) => items[Math.floor(random() * items.length)];
    const isCommitted = ({ isStriking, control }: Athlete) => isStriking || control.isServing || control.isBlocking;
    let [stick, points] = [IDLE, 0];
    let own: Athlete | null = null;
    const played: HitKind[] = [];
    world.onPoint = () => points++;
    world.onHit = (hit, athlete) => {
      if (athlete === world.human && athlete === own) played.push(hit.kind);
    };
    run(world, 150, () => {
      const human = world.human!;
      const { control, motion: { placement } } = human;
      if (own && !isCommitted(own)) own = null;
      const wasCommitted = isCommitted(human);
      if (random() < 0.02) stick = { x: pick([-1, 0, 1]), z: pick([-1, 0, 1]), isSprinting: random() < 0.4, isCrouching: random() < 0.2 };
      world.steer(stick);
      if (random() < 0.01) control.key = pick([null, null, "Space", "Q", "E", "R", "T", "F", "G"]);
      if (random() < 0.03) control.press(pick(["primary", "primary", "secondary"]));
      if (random() < 0.03) control.release(pick(["primary", "secondary"]));
      if (random() < 0.004) control.startJump();
      if (random() < 0.002) control.dive({ x: pick([-1, 0, 1]), z: pick([-1, 0, 1]) });
      if (!wasCommitted && isCommitted(human)) own = human;
      if (random() < 0.003 && world.switchHuman()) own = null;
      if (random() < 0.02) control.aim = { x: random() * 20 - 10, z: random() * 12 - 6 };
      expect(Number.isFinite(placement.x + placement.z + placement.yaw + world.ball.position.x)).toBe(true);
      expect(placement.x).toBeGreaterThan(0.1);
      return world.phase === "finished";
    });
    return { points, played };
  };

  // Mười sáu trận liền nhau, máy đang bận thì lâu hơn hẳn các bài khác.
  it("bấm loạn và đổi người liên tục suốt nhiều trận thì vẫn chơi tiếp được, không ai ra khỏi sân, và người chơi vẫn tự tay chạm được bóng", { timeout: 90_000 }, () => {
    const played: HitKind[] = [];
    for (let seed = 1; seed <= 16; seed++) {
      const session = playRandomly(seed);
      expect(session.points).toBeGreaterThan(5);
      played.push(...session.played);
    }
    // Bấm bừa và đổi người chừng 1,4 giây một lần thì mỗi trận chỉ tự tay chạm bóng chừng một lần (đo trên 48 dãy bấm:
    // 44 lần, có trận không lần nào), nên phải cộng nhiều trận: 16 trận trung bình được chừng 15 lần.
    expect(played.length).toBeGreaterThan(3);
    // Không chỉ là phát bóng: còn chạm được bóng trong pha bóng.
    expect(played.some((kind) => kind !== "serve")).toBe(true);
  });
});
