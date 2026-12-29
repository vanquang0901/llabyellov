import { describe, expect, it, vi } from "vitest";
import { FIXED_STEP } from "@/features/ball/ball-simulation";
import { AVERAGE_ATTRIBUTES } from "@/features/gameplay/attributes";
import type { Stick } from "@/features/gameplay/input/controllable";
import { DEFAULT_LOOKS } from "@/features/player/look";
import { seededRandom } from "@/lib/random";
import { Commentator } from "./commentator";
import { buildLineup } from "./lineup";
import { FORMATS } from "./match-rules";
import { MatchWorld, type MatchOptions } from "./match-world";
import { getOpponent, TEAMS, turnPoint, type TeamId } from "./sides";

vi.setConfig({ testTimeout: 30_000 });

const IDLE: Stick = { x: 0, z: 0, isSprinting: false, isCrouching: false };
const getHuman = (seed: number) => ({ number: 10 + seed, role: "setter" as const, attributes: AVERAGE_ATTRIBUTES, look: DEFAULT_LOOKS.male });

/**
 * Trận qua mạng nhìn từ máy của `team`: cùng đội hình và cùng số đội ở cả hai máy, đội nào cũng có một người chơi,
 * chỉ khác ở chỗ đội kia là đội ở xa.
 */
function createWorld(team: TeamId, options: Partial<MatchOptions> = {}) {
  return new MatchWorld({
    format: FORMATS.quick, seed: 5, levels: ["normal", "normal"], firstServer: 0, remote: getOpponent(team),
    lineups: [buildLineup(3, seededRandom(1), getHuman(1)), buildLineup(3, seededRandom(2), getHuman(2))],
    ...options,
  });
}

function run(world: MatchWorld, seconds: number, until: () => boolean = () => false) {
  const end = world.now + seconds;
  while (world.now < end && !until()) world.tick();
  return world;
}

describe("sân và số đội dùng chung cho mọi máy", () => {
  it("máy nào cũng điều khiển người chơi của chính đội mình, đội 0 ở nửa sân +X và đội 1 ở nửa sân -X", () => {
    for (const team of TEAMS) {
      const world = createWorld(team);
      expect(world.human!.team).toBe(team);
      expect(world.human!.member.isHuman).toBe(true);
      // Người chơi của đội ở xa không do máy này điều khiển, và cũng không có máy nào đánh thay.
      expect(world.bots.map((bots) => bots.team)).toEqual([team]);
      for (const side of TEAMS) {
        for (const athlete of world.teams[side]) expect(Math.sign(athlete.courtPlacement.x)).toBe(side === 0 ? 1 : -1);
      }
    }
  });

  it("hai máy xếp mọi người vào đúng cùng một chỗ trên sân", () => {
    const [host, guest] = TEAMS.map((team) => createWorld(team));
    host.athletes.forEach((athlete, i) => expect(guest.athletes[i].courtPlacement).toEqual(athlete.courtPlacement));
    expect(guest.ball.position.toArray()).toEqual(host.ball.position.toArray());
    expect(guest.server).toBe(guest.teams[0][host.server.order]);
  });
});

describe("người chơi của đội 1 ra lệnh theo hệ trục sân", () => {
  it("giữ phím về phía lưới thì chạy lên lưới: với đội 1 là hướng +X của sân", () => {
    const steer = (team: TeamId, x: number) => {
      const world = createWorld(team);
      run(world, 0.2);
      const human = world.human!;
      const from = human.courtPlacement.x;
      for (let i = 0; i < 0.6 / FIXED_STEP; i++) {
        world.steer({ ...IDLE, x });
        world.tick();
      }
      return { from, to: human.courtPlacement.x, depth: human.motion.placement.x };
    };
    const guest = steer(1, 1);
    expect(guest.from).toBeLessThan(0);
    expect(guest.to).toBeGreaterThan(guest.from + 1);
    // Đội 0 giữ phím ngược lại (hướng -X) thì cũng tiến về lưới được đúng chừng ấy.
    const host = steer(0, -1);
    expect(host.to).toBeLessThan(host.from - 1);
    expect(guest.to - guest.from).toBeCloseTo(host.from - host.to, 6);
  });

  it("chuột chỉ vào đâu trên sân thì điểm ngắm ở đúng chỗ đó", () => {
    const world = createWorld(1);
    const human = world.human!;
    // Nửa sân +X là sân đối phương của đội 1.
    human.input.aim = { x: 6, z: -1.5 };
    expect(human.control.aim).toEqual({ x: -6, z: 1.5 });
    expect(human.input.aim).toEqual({ x: 6, z: -1.5 });
    const { target } = human.getCourtTarget();
    expect(target.x).toBeGreaterThan(0);
    expect(target).toEqual(turnPoint(human.control.getTarget().target, 1));
    // Người của đội 0 thì chuột và điểm ngắm vốn đã chung hệ trục.
    const host = createWorld(0).human!;
    expect(host.input).toBe(host.control);
    host.input.aim = { x: -6, z: 1.5 };
    expect(host.getCourtTarget()).toBe(host.control.getTarget());
  });

  it("phát bóng từ nửa sân -X: đường bóng và điểm rơi vẽ ra trùng chỗ bóng thật rơi trên sân", () => {
    const world = createWorld(1, { firstServer: 1 });
    const human = world.human!;
    expect(world.server).toBe(human);
    run(world, 12, () => world.phase === "serving");
    const { control } = human;
    control.random = () => 0;
    human.input.aim = { x: 6, z: -1.5 };
    human.input.press("primary");
    control.charge!.power = 0.6;
    const shown = human.getCourtTarget().preview!;
    // Kết quả ngắm còn nhớ trong `control` vẫn theo hệ trục của đội: bản vẽ ra là bản sao đã lật.
    const kept = control.getTarget().preview!;
    expect(shown.landing.x).toBeCloseTo(-kept.landing.x, 9);
    expect(shown.path[0].x).toBeCloseTo(-kept.path[0].x, 9);
    expect(shown.path[0].z).toBeCloseTo(-kept.path[0].z, 9);
    human.input.release("primary");
    run(world, 4, () => {
      if (control.serveHitAt !== null && world.now >= control.serveHitAt) human.input.press("primary");
      return world.phase === "rally";
    });
    expect(world.phase).toBe("rally");
    const real = world.flight!.landing!.point;
    // Người phát đứng sau vạch cuối sân phía -X, bóng rơi ở nửa sân +X của đội 0.
    expect(shown.path[0].x).toBeLessThan(-9);
    expect(real.x).toBeGreaterThan(3);
    expect(Math.hypot(shown.landing.x - real.x, shown.landing.z - real.z)).toBeLessThan(0.05);
  });

  it("lao người sang bên theo hướng trên sân", () => {
    const dive = (team: TeamId, z: number) => {
      const world = createWorld(team, { firstServer: getOpponent(team) });
      run(world, 12, () => world.phase === "serving");
      const human = world.human!;
      const from = human.courtPlacement.z;
      world.act(() => human.input.dive({ x: 0, z }));
      run(world, 1);
      return human.courtPlacement.z - from;
    };
    // Cùng một hướng trên sân thì người của đội nào cũng lao về đúng phía đó.
    expect(dive(1, 1)).toBeGreaterThan(0.5);
    expect(dive(0, 1)).toBeGreaterThan(0.5);
    expect(dive(1, -1)).toBeLessThan(-0.5);
  });
});

describe("lời khen dành cho đội của người chơi, đội nào cũng vậy", () => {
  it.each(TEAMS)("máy của đội %i chỉ khen điểm và báo điểm quyết định của đội đó", (team) => {
    const world = createWorld(team);
    const commentator = new Commentator(world);
    const result = { isSetOver: false, isMatchOver: false, hasRotated: false };
    const point = (winner: TeamId) => commentator.judgePoint({ winner, reason: "kill", scorer: null, culprit: null, result });
    expect(point(team).map(({ id }) => id)).toEqual(["pointScored"]);
    expect(point(getOpponent(team))).toEqual([]);

    world.scoreboard.score.points = team === 0 ? [6, 0] : [0, 6];
    expect(commentator.judgePhase("serving").map(({ id }) => id)).toEqual(["matchPoint"]);
    world.scoreboard.score.points = team === 0 ? [0, 6] : [6, 0];
    expect(new Commentator(world).judgePhase("serving")).toEqual([]);

    world.scoreboard.score.winner = team;
    const [victory] = commentator.judgePhase("finished");
    expect(victory.id).toBe("matchVictory");
    // Màn ăn mừng nổ ở giữa sân đối phương, phía xa camera của đội thắng.
    expect(Math.sign(victory.point.x)).toBe(team === 0 ? -1 : 1);
    world.scoreboard.score.winner = getOpponent(team);
    expect(commentator.judgePhase("finished")).toEqual([]);
  });
});
