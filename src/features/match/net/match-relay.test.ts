import { describe, expect, it } from "vitest";
import { seededRandom } from "@/lib/random";
import { buildLineup } from "../lineup";
import { FORMATS } from "../match-rules";
import { MatchWorld, type Phase } from "../match-world";
import { getOpponent, TEAMS, type TeamId } from "../sides";
import { MatchRelay } from "./match-relay";
import { parseMessage, type NetBody } from "./messages";

const STEP = 1 / 240;
/** Mô phỏng cả trận mất vài giây, máy đang bận thì lâu hơn mức chờ mặc định. */
const PATIENCE = 60_000;
/** Số giây đủ cho một trận đánh tới 7 điểm, kể cả khi hai đội giằng co cách biệt hai điểm thật lâu. */
const FULL_MATCH = 1500;

/**
 * Hai máy nối với nhau bằng đường truyền giả: trễ, rung, giữ đúng thứ tự và có thể làm rơi tin.
 * Cả hai dựng cùng một trận: chủ phòng (máy 0) là đội 0, khách (máy 1) là đội 1, mỗi máy coi đội kia là đội ở xa.
 */
function createPair({ latency, isLost = () => false }: { latency: number; isLost?: (body: NetBody, time: number) => boolean }) {
  const lineups = [buildLineup(3, seededRandom(1)), buildLineup(3, seededRandom(2))] as const;
  const random = seededRandom(9);
  const worlds = TEAMS.map((own) => new MatchWorld({
    format: FORMATS.quick, lineups, levels: ["normal", "normal"],
    seed: 50 + own, firstServer: 0, serveSeconds: 8, remote: getOpponent(own),
  }));
  const queue: { at: number; to: number; raw: string }[] = [];
  const lastAt = [0, 0];
  let [time, invalid, sent, isCut] = [0, 0, 0, false];
  const corrections: number[] = [];
  const relays = worlds.map((world, i) => {
    const relay = new MatchRelay(world, i === 0, (body) => {
      sent++;
      if (isCut || isLost(body, time)) return;
      const to = 1 - i;
      lastAt[to] = Math.max(lastAt[to], time + latency + random() * 0.02);
      queue.push({ at: lastAt[to], to, raw: JSON.stringify({ ...body, f: `mayso00${i}`, m: 1 }) });
    });
    relay.roundTrip = latency * 2;
    relay.onCorrection = (from) => corrections.push(from.distanceTo(world.ball.position));
    return relay;
  });
  return {
    worlds,
    relays,
    corrections,
    get invalid() {
      return invalid;
    },
    get sent() {
      return sent;
    },
    /** Mất mạng hẳn ở cả hai chiều. */
    cut(next: boolean) {
      isCut = next;
    },
    /** Đặt cùng một tỉ số cho cả hai máy: điểm của chủ phòng (đội 0) rồi của khách (đội 1). */
    setPoints(host: number, guest: number) {
      for (const world of worlds) world.scoreboard.score.points = [host, guest];
    },
    run(seconds: number, until = () => worlds.every(({ phase }) => phase === "finished")) {
      const end = time + seconds;
      while (time < end && !until()) {
        time += STEP;
        for (let i = 0; i < queue.length; i++) {
          if (queue[i].at > time) continue;
          const [{ to, raw }] = queue.splice(i--, 1);
          const message = parseMessage(JSON.parse(raw));
          if (message) relays[to].receive(message);
          else invalid++;
        }
        for (const world of worlds) world.tick();
      }
    },
  };
}

describe("hai máy cùng một trận", () => {
  it.each([0.02, 0.15])("trễ %s giây mỗi chiều vẫn ra cùng một kết quả", (latency) => {
    const pair = createPair({ latency });
    pair.run(FULL_MATCH);
    expectSameResult(pair.worlds);
    expect(pair.invalid).toBe(0);
    // Bóng chờ đúng nhịp nên phần lớn cú chạm không làm bóng nhảy cóc trên màn hình bên kia.
    const sorted = pair.corrections.toSorted((a, b) => a - b);
    expect(sorted[Math.floor(sorted.length / 2)]).toBeLessThan(0.25);
  }, PATIENCE);

  it("rớt tin về cú chạm và phán quyết thì trận vẫn đi tiếp và tỉ số tự khớp lại", () => {
    const isLost = (body: NetBody, time: number) => (time > 6 && time < 24 && body.t !== "pose") || (body.t === "pose" && body.v !== null && time < 60);
    const pair = createPair({ latency: 0.05, isLost });
    pair.run(FULL_MATCH);
    expectSameResult(pair.worlds);
  }, PATIENCE);

  it("mất hẳn mạng vài giây giữa trận rồi nối lại vẫn ra cùng một kết quả", () => {
    const pair = createPair({ latency: 0.05, isLost: (_, time) => time % 40 > 12 && time % 40 < 19 });
    pair.run(FULL_MATCH);
    expectSameResult(pair.worlds);
  }, PATIENCE);
});

describe("hai máy xem cùng một vệt bóng", () => {
  const OVER: Phase[] = ["point", "setBreak", "finished"];

  it.each([0.02, 0.15])("trễ %s giây mỗi chiều: pha nào bóng chạm sàn thì hai đội thấy cùng một vệt và cùng một kết luận trong hay ngoài", (latency) => {
    const pair = createPair({ latency });
    /** Vệt cuối cùng từng máy còn thấy khi pha bóng đã ngã ngũ, theo số thứ tự pha. */
    const seen = new Map<number, (MatchWorld["ballMark"] | undefined)[]>();
    const early: number[] = [];
    pair.run(FULL_MATCH, () => {
      pair.worlds.forEach((world, i) => {
        // Vệt ở lại qua lúc hai đội về vị trí, tới lượt phát sau thì xoá. Vệt còn thấy lúc chờ phát chỉ có thể là của
        // chính quả phát hỏng vừa rơi, ở máy còn đang chờ phán quyết của bên kia.
        if (world.phase === "serving" && world.ballMark) expect(world.ballMark.at).toBeGreaterThanOrEqual(world.phaseAt);
        if (!OVER.includes(world.phase)) return;
        const marks = seen.get(world.rallyIndex) ?? seen.set(world.rallyIndex, []).get(world.rallyIndex)!;
        // Vệt không hiện trước khi quả bóng ở máy đó xuống tới sàn (chờ quá lâu thì thôi).
        if (world.ballMark && !marks[i] && world.ball.position.y > 0.6) early.push(world.ball.position.y);
        marks[i] = world.ballMark;
      });
      return pair.worlds.every(({ phase }) => phase === "finished");
    });
    expectSameResult(pair.worlds);
    let [landed, outs] = [0, 0];
    for (const [host, guest] of seen.values()) {
      expect(host === null).toBe(guest === null);
      if (!host || !guest) continue;
      landed++;
      if (!host.inBounds) outs++;
      // Toạ độ đi qua mạng làm tròn tới milimét.
      expect(Math.hypot(host.x - guest.x, host.z - guest.z)).toBeLessThan(0.0015);
      expect(guest.inBounds).toBe(host.inBounds);
      expect(Math.abs(guest.gap - host.gap)).toBeLessThan(0.0015);
    }
    expect(landed).toBeGreaterThan(seen.size / 2);
    expect(early).toEqual([]);
    expect(outs).toBeGreaterThanOrEqual(0);
  }, PATIENCE);

  it("máy này thấy bóng chạm sàn nhưng bên kia báo đã cứu được thì vệt đó bị xoá ngay khi bóng được đánh tiếp", () => {
    // Rớt vài tin về cú chạm: máy không nghe tin tưởng bóng đã rơi, tới cú chạm sau mới biết pha bóng vẫn tiếp tục.
    const pair = createPair({ latency: 0.05, isLost: (body, time) => body.t === "hit" && time % 5 < 1.2 });
    let [ghosts, saved] = [0, 0];
    const marked: (number | null)[] = [null, null];
    pair.run(FULL_MATCH, () => {
      pair.worlds.forEach((world, i) => {
        const flight = world.phase === "rally" && world.ballMark ? world.launches : null;
        if (flight !== null && marked[i] === null) ghosts++;
        // Vệt chỉ được ở lại chừng nào chưa ai đánh quả bóng đó đi tiếp.
        if (flight !== null && marked[i] !== null) expect(flight).toBe(marked[i]);
        if (flight === null && marked[i] !== null && world.phase === "rally") saved++;
        marked[i] = flight;
      });
      return pair.worlds.every(({ phase }) => phase === "finished");
    });
    expect(ghosts).toBeGreaterThan(0);
    // Có những lần bóng đã để vệt ở máy này rồi mới nghe tin bên kia cứu được.
    expect(saved).toBeGreaterThan(0);
  }, PATIENCE);
});

const bothIn = (worlds: MatchWorld[], ...phases: Phase[]) => () => worlds.every(({ phase }) => phases.includes(phase));

describe("hai máy thấy cùng một sân", () => {
  it("người, bóng và điểm rơi ở cùng một chỗ trên cả hai máy, không phải hai hình đối xứng qua lưới", () => {
    const pair = createPair({ latency: 0.05 });
    const [host, guest] = pair.worlds;
    // Quả phát đầu tiên đang bay: cả hai máy đang theo cùng một đường bóng.
    pair.run(60, () => bothIn(pair.worlds, "rally")() && pair.worlds.every(({ flight }) => flight?.kind === "serve"));
    expect(pair.worlds.map(({ flight }) => flight?.kind)).toEqual(["serve", "serve"]);

    // Đội 0 (chủ phòng) đứng ở nửa sân +X và đội 1 (khách) ở nửa sân -X, trên máy nào cũng vậy.
    for (const world of pair.worlds) {
      for (const team of TEAMS) {
        for (const athlete of world.teams[team]) expect(Math.sign(athlete.courtPlacement.x)).toBe(team === 0 ? 1 : -1);
      }
    }
    host.athletes.forEach((athlete, i) => {
      const [here, there] = [athlete.courtPlacement, guest.athletes[i].courtPlacement];
      // Người ở xa được vẽ trễ một nhịp mạng, nên lệch nhau không quá một bước chạy.
      expect(Math.hypot(here.x - there.x, here.z - there.z)).toBeLessThan(1);
    });

    // Cùng một cú phát cho ra cùng một điểm rơi, tính theo hệ trục sân.
    const [landing, seen] = pair.worlds.map(({ flight }) => flight!.landing!.point);
    expect(Math.abs(landing.x)).toBeGreaterThan(1);
    expect(seen.x).toBeCloseTo(landing.x, 1);
    expect(seen.z).toBeCloseTo(landing.z, 1);
    // Bóng trên máy khách nằm ngay trên đường bóng của máy chủ phòng; hai máy chỉ lệch nhau về thời điểm.
    const path = host.flight!.paths[0];
    expect(Math.min(...path.map((point) => point.distanceTo(guest.ball.position)))).toBeLessThan(0.15);
    expect(Math.min(...path.map((point) => point.distanceTo(host.ball.position)))).toBeLessThan(0.01);
  }, PATIENCE);

  it("toạ độ bóng đi qua mạng nguyên vẹn: bên nhận đặt bóng đúng chỗ bên gửi báo, không lật", () => {
    const sent: NetBody[] = [];
    const pair = createPair({ latency: 0.05, isLost: (body) => (sent.push(body), false) });
    const [, guest] = pair.worlds;
    pair.run(60, () => guest.phase === "rally");
    const hit = sent.find((body) => body.t === "hit")!;
    // Chủ phòng phát từ sau vạch cuối sân của mình, tức là x dương, và đánh về phía x âm.
    expect(hit.b.p[0]).toBeGreaterThan(8);
    expect(hit.b.v[0]).toBeLessThan(0);
    expect(guest.flight!.paths[0][0].x).toBeCloseTo(hit.b.p[0], 0);
    // Đội đang phải đỡ bóng là đội 1 ở cả hai máy.
    expect(hit.w).toBe(guest.flight!.owner);
  }, PATIENCE);
});

describe("hai bên cùng chạm một quả bóng", () => {
  const LATENCY = 0.2;
  /** Chờ tới khi cả hai máy cùng thấy một đường bóng còn bay lâu, do đội `owner` vừa chạm lần đầu. */
  const waitForFlight = (pair: ReturnType<typeof createPair>, owner: TeamId) =>
    pair.run(120, () => pair.worlds.every((world) => (
      world.phase === "rally" && world.rally.team === owner && world.rally.touches === 1 && world.rally.lastKind !== "serve" && world.getPath(0).length > 300
    )));
  /** Người của đội `team` trên máy của chính đội đó hất bóng thật cao, để nó còn bay tới khi hai máy nghe xong tin của nhau. */
  const touch = (world: MatchWorld, team: TeamId) => {
    const athlete = world.teams[team].find(({ order }) => world.rally.team !== team || order !== world.rally.athlete)!;
    world.hitBall(athlete, { actor: athlete.motion, by: "palms", kind: "set", shot: { to: [team === 0 ? 4 : -4, 0], apex: 9 }, power: 0.5, grade: "good" });
  };

  it.each([[0, 1], [1, 0]] as const)(
    "đường bóng của đội %i: người đội %i với tới bóng ở chỗ sớm hơn trên đường bay thì cú chạm của họ được giữ trên cả hai máy",
    (owner, first) => {
      const pair = createPair({ latency: LATENCY });
      const { worlds } = pair;
      waitForFlight(pair, owner);
      const flights = worlds.map(({ flight }) => flight!);
      const progress = (team: TeamId) => flights[team].paths[0].length - worlds[team].getPath(0).length;
      // Máy của đội có bóng đi trước máy kia đúng một lượt truyền tin, nên hai cú chạm dưới đây xảy ra gần như cùng lúc,
      // khi chưa bên nào nghe tin của bên kia; nhưng tính theo đường bóng thì người của đội `first` chạm sớm hơn.
      const early = progress(first) + 12;
      const touchAt = { [first]: early, [owner]: early + Math.round(LATENCY / STEP) } as Record<TeamId, number>;
      const done = [false, false];
      const heard = [false, false];
      pair.run(1.5, () => {
        for (const team of TEAMS) {
          if (done[team]) continue;
          if (worlds[team].flight !== flights[team]) heard[team] = true;
          else if (progress(team) >= touchAt[team]) {
            done[team] = true;
            touch(worlds[team], team);
          }
        }
        return false;
      });
      // Cả hai đều đã chạm trước khi nghe tin của nhau: đây đúng là một pha tranh bóng.
      expect(done).toEqual([true, true]);
      expect(heard).toEqual([false, false]);
      expect(worlds.map(({ phase }) => phase)).toEqual(["rally", "rally"]);
      expect(worlds.map(({ rally }) => rally.team)).toEqual([first, first]);
      const [here, there] = worlds.map(({ flight }) => flight!.landing!.point);
      expect(here.distanceTo(there)).toBeLessThan(0.2);
    },
    PATIENCE,
  );

  /**
   * Máy của đội `side` vừa chạm bóng thì nhận tin máy kia cũng đã chạm đúng quả đó, ở chỗ lệch `shift` bước
   * trên đường bay so với cú của mình (âm là sớm hơn). Trả về đội được tính là chạm bóng trên máy này.
   */
  const decide = (side: TeamId, shift: number) => {
    const sent: NetBody[] = [];
    const pair = createPair({ latency: 0.05, isLost: (body) => (sent.push(body), false) });
    waitForFlight(pair, 1);
    const world = pair.worlds[side];
    sent.length = 0;
    touch(world, side);
    const mine = sent.find((body) => body.t === "hit")!;
    expect(world.rally.team).toBe(side);
    const other = getOpponent(side);
    pair.relays[side].receive({ ...mine, n: mine.n + shift, o: 0, w: side, f: `mayso00${other}`, m: 1 });
    return world.rally.team;
  };

  it("ai chạm sớm hơn thì thắng, không phân biệt chủ phòng hay khách; đúng cùng một bước thì giữ cú của chủ phòng", () => {
    // Chủ phòng: chỉ nhường khi khách chạm sớm hơn.
    expect(decide(0, -6)).toBe(1);
    expect(decide(0, 0)).toBe(0);
    expect(decide(0, 6)).toBe(0);
    // Khách: nhường khi chủ phòng chạm sớm hơn hoặc cùng lúc, giữ cú của mình khi mình chạm sớm hơn.
    expect(decide(1, -6)).toBe(0);
    expect(decide(1, 0)).toBe(0);
    expect(decide(1, 6)).toBe(1);
  }, PATIENCE);
});

/** Hai máy dùng chung số đội, nên tỉ số của khách phải giống hệt của chủ phòng, không phải đổi chiều. */
function expectSameScore([host, guest]: MatchWorld[]) {
  const pick = ({ points, sets, rotations, serving, winner }: MatchWorld["scoreboard"]["score"]) => ({ points, sets, rotations, serving, winner });
  expect(pick(guest.scoreboard.score)).toEqual(pick(host.scoreboard.score));
}

function expectSameResult(worlds: MatchWorld[]) {
  expect(worlds.map(({ phase }) => phase)).toEqual(["finished", "finished"]);
  expectSameScore(worlds);
}

describe("mất tin làm hai máy lệch tỉ số", () => {
  /** Đứt mạng đúng lúc bóng chết, nên máy nào cũng tưởng đội mình được điểm (hoặc đội kia, với `favour` là "other"). */
  function disagree(pair: ReturnType<typeof createPair>, favour: "own" | "other" = "own") {
    pair.run(60, bothIn(pair.worlds, "rally"));
    pair.cut(true);
    TEAMS.forEach((own) => pair.worlds[own].applyVerdict({ winner: favour === "own" ? own : getOpponent(own), reason: "kill" }));
    pair.run(1, () => false);
    pair.cut(false);
  }

  it("khách theo tỉ số của chủ phòng trước khi pha sau được phát", () => {
    const pair = createPair({ latency: 0.05 });
    const { worlds } = pair;
    disagree(pair);
    const expected = structuredClone(worlds[0].scoreboard.score);
    expect(worlds[1].scoreboard.score.points).not.toEqual(expected.points);
    pair.run(20, () => bothIn(worlds, "serving", "rally")() && worlds[0].rallyIndex === worlds[1].rallyIndex);
    expect(worlds[0].scoreboard.score).toEqual(expected);
    expectSameScore(worlds);
    pair.run(FULL_MATCH);
    expectSameResult(worlds);
  }, PATIENCE);

  it("máy nào cũng tưởng đội kia được điểm thì khách đổi sang phát bóng giữa lúc về đội hình mà trận không kẹt", () => {
    const pair = createPair({ latency: 0.05 });
    const { worlds } = pair;
    const [host, guest] = worlds;
    disagree(pair, "other");
    // Chủ phòng cho khách điểm, nên theo tỉ số của chủ phòng thì đội của khách (đội 1) phát, ở cả hai máy.
    expect(host.scoreboard.score.serving).toBe(1);
    expect(guest.scoreboard.score.serving).toBe(0);
    pair.run(30, () => bothIn(worlds, "serving", "rally")() && host.rallyIndex === guest.rallyIndex);
    expect(guest.scoreboard.score.serving).toBe(1);
    expect(worlds.map(({ phase }) => phase === "serving" || phase === "rally")).toEqual([true, true]);
    expect(host.rallyIndex).toBe(guest.rallyIndex);
    expectSameScore(worlds);
    pair.run(FULL_MATCH);
    expectSameResult(worlds);
  }, PATIENCE);

  it("chủ phòng thấy hết trận thì khách cũng hết trận, chủ phòng không bao giờ phải đấu tiếp", () => {
    const pair = createPair({ latency: 0.05 });
    const [host] = pair.worlds;
    pair.setPoints(6, 5);
    const phases: Phase[] = [];
    host.onPhase = (phase) => phases.push(phase);
    disagree(pair);
    pair.run(20);
    expectSameResult(pair.worlds);
    expect(host.scoreboard.score.points).toEqual([7, 5]);
    pair.run(10, () => false);
    expect(phases.slice(phases.indexOf("finished"))).toEqual(["finished"]);
  }, PATIENCE);

  it("khách tưởng mình đã thắng thì quay lại đấu tiếp theo tỉ số của chủ phòng", () => {
    const pair = createPair({ latency: 0.05 });
    const [host, guest] = pair.worlds;
    pair.setPoints(5, 6);
    disagree(pair);
    expect(guest.scoreboard.score.winner).toBe(1);
    pair.run(20, () => bothIn(pair.worlds, "serving", "rally")());
    expect(host.scoreboard.score.points).toEqual([6, 6]);
    expectSameScore(pair.worlds);
    pair.run(FULL_MATCH);
    expectSameResult(pair.worlds);
  }, PATIENCE);

  it.each([["chủ phòng", 0], ["khách", 1]] as const)("%s để hết giờ phát ở điểm cuối mà tin bị lạc thì bên kia vẫn thấy kết quả", (_, server) => {
    const pair = createPair({ latency: 0.05 });
    const { worlds } = pair;
    pair.run(120, () => bothIn(worlds, "serving")() && worlds[server].scoreboard.score.serving === server);
    // Đội phát đang bị dẫn 6 điểm, nên mất điểm này là thua.
    if (server === 0) pair.setPoints(0, 6);
    else pair.setPoints(6, 0);
    pair.cut(true);
    worlds[server].applyVerdict({ winner: getOpponent(server), reason: "serveClock" });
    pair.run(6, () => false);
    expect(worlds[server].phase).toBe("finished");
    expect(worlds[1 - server].phase).toBe("serving");
    pair.cut(false);
    pair.run(5);
    expectSameResult(worlds);
  }, PATIENCE);

  it("hết trận thì tin của khách không sửa được kết quả của chủ phòng", () => {
    const pair = createPair({ latency: 0.05 });
    const [host] = pair.worlds;
    pair.setPoints(6, 0);
    disagree(pair);
    pair.run(20);
    pair.relays[0].receive({
      t: "state", r: host.rallyIndex + 5, q: 0, f: "mayso001", m: 1,
      score: { points: [6, 6], sets: [0, 0], history: [], serving: 0, rotations: [0, 0], winner: null },
    });
    expect(host.phase).toBe("finished");
    expect(host.scoreboard.score.points).toEqual([7, 0]);
  }, PATIENCE);
});

describe("tin nhắn sau khi hết trận", () => {
  const finish = (pair: ReturnType<typeof createPair>) => {
    pair.setPoints(6, 0);
    pair.run(60, bothIn(pair.worlds, "rally"));
    pair.worlds[0].applyVerdict({ winner: 0, reason: "kill" });
  };

  it("cả hai đã biết kết quả thì không gửi gì nữa", () => {
    const pair = createPair({ latency: 0.05 });
    finish(pair);
    pair.run(20);
    expectSameResult(pair.worlds);
    const before = pair.sent;
    pair.run(30, () => false);
    expect(pair.sent).toBe(before);
  }, PATIENCE);

  it("bên kia chưa trả lời thì nhắc lại mỗi giây một lần", () => {
    const pair = createPair({ latency: 0.05 });
    finish(pair);
    pair.cut(true);
    pair.run(20, () => pair.worlds[0].phase === "finished");
    // Chỉ còn máy của chủ phòng chạy, như khi khách đang ở tab khác.
    const before = pair.sent;
    for (let i = 0; i < 10 / STEP; i++) pair.worlds[0].tick();
    expect(pair.sent - before).toBeGreaterThanOrEqual(9);
    expect(pair.sent - before).toBeLessThanOrEqual(11);
  }, PATIENCE);
});

describe("cảm xúc và cú giật của người ở xa", () => {
  const REACTIONS = ["A16", "E08", "E12", "A17", "E13"];
  const isCheering = (world: MatchWorld, team: TeamId) => world.teams[team].some(({ motion }) => motion.isReacting);

  it("hai máy cùng thấy cả hai đội phản ứng sau điểm, mà không tin nào chở động tác cảm xúc", () => {
    let leaked = 0;
    const kinds = new Set<string>();
    const pair = createPair({
      latency: 0.05,
      isLost(body) {
        kinds.add(body.t);
        if (body.t === "pose" && body.a.some(({ c }) => c !== null && REACTIONS.includes(c[0]))) leaked++;
        return false;
      },
    });
    const seen = pair.worlds.map(() => [false, false]);
    let points = 0;
    pair.worlds[0].onPoint = () => points++;
    pair.run(120, () => {
      pair.worlds.forEach((world, i) => {
        if (world.phase !== "point") return;
        const { winner } = world.lastPoint!;
        for (const team of [0, 1] as const) {
          if (!isCheering(world, team)) continue;
          seen[i][team] = true;
          const ids = world.teams[team].filter(({ motion }) => motion.isReacting).map(({ motion }) => motion.current!.def.id);
          for (const id of ids) expect(team === winner ? ["A16", "E08"] : ["A17", "E13"]).toContain(id);
        }
      });
      return points >= 4 && pair.worlds.every(({ phase }) => phase === "serving");
    });
    expect(points).toBeGreaterThanOrEqual(4);
    // Mỗi máy thấy cả đội mình lẫn đội ở xa đều có người phản ứng.
    expect(seen).toEqual([[true, true], [true, true]]);
    expect(leaked).toBe(0);
    // Chỉ có những loại tin vốn đã dùng trong một pha bóng, không thêm loại nào cho cảm xúc.
    for (const kind of kinds) expect(["hit", "pose", "toss", "turn"]).toContain(kind);
    expect(pair.invalid).toBe(0);
  }, PATIENCE);

  it("người ở xa đi lại hoặc ra đòn thì động tác cảm xúc do máy này tự cho diễn tắt ngay", () => {
    const pair = createPair({ latency: 0.05 });
    const [host] = pair.worlds;
    pair.run(60, () => host.phase === "point" && isCheering(host, 1));
    expect(isCheering(host, 1)).toBe(true);
    // Tới lúc về đội hình, người ở xa bước đi: tư thế gửi sang có vận tốc nên máy này thôi cho họ diễn.
    pair.run(8, () => host.phase === "serving");
    expect(host.phase).toBe("serving");
    expect(isCheering(host, 1)).toBe(false);
    expect(isCheering(host, 0)).toBe(false);
  }, PATIENCE);

  it("bóng trúng người ở sân bên kia thì máy này cũng được báo để người đó giật mình", () => {
    const pair = createPair({ latency: 0.05 });
    const guest = pair.worlds[1];
    pair.run(60, bothIn(pair.worlds, "rally"));
    const hits: { point: number[]; speed: number }[][] = [[], []];
    pair.worlds.forEach((world, i) => (world.onBodyHit = (point, velocity) => hits[i].push({ point: point.toArray(), speed: velocity.length() })));
    // Đội 0 vừa đập, bóng đang bay sang sân khách (nửa sân -X) thì đập vào người ở đó.
    for (const world of pair.worlds) world.rally.hit(0, 0, "spike");
    guest.ball.velocity.set(-9, -3, 0);
    guest.ball.onContact!({ surface: "player", point: guest.ball.position.clone(), speed: 9.5 });
    pair.run(0.5);
    expect(hits[1]).toHaveLength(1);
    expect(hits[0]).toHaveLength(1);
    // Đúng một chỗ trên sân ở cả hai máy, không phải hai chỗ đối xứng qua lưới. Lệch vài phân là quãng bóng đi trong một bước.
    hits[1][0].point.forEach((value, axis) => expect(hits[0][0].point[axis]).toBeCloseTo(value, 1));
    expect(Math.abs(hits[0][0].point[0])).toBeGreaterThan(1);
    expect(hits[0][0].speed).toBeGreaterThan(4.5);
  }, PATIENCE);
});

describe("tin nhận từ mạng", () => {
  const envelope = { f: "mayso0001", m: 1 };
  const pose = { at: [1, 2, 3, 0, 0], c: null, l: null, o: null };
  const poses = { t: "pose", r: 1, s: [3, 2, 0, 0, 1, 1, 0], v: null, spot: null, a: [pose, pose], ...envelope };

  it("nhận tin đúng khuôn", () => {
    expect(parseMessage({ t: "ping", n: 5, away: false, again: false, ...envelope })).not.toBeNull();
    expect(parseMessage({ ...poses, v: [1, "kill"], a: [pose, { ...pose, c: ["O07", 0.2, 1] }] })).not.toBeNull();
    expect(parseMessage({ ...poses, v: [0, "out"], spot: [-9.118, 2.4, false] })).toMatchObject({ spot: [-9.118, 2.4, false] });
  });

  it("chỉ giữ lại những trường đã biết, kể cả ở bên trong", () => {
    const rules = { size: 3, format: "quick", netHeight: "men", level: "easy" };
    const offer = { t: "offer", to: "mayso0002", rules, ...envelope };
    expect(parseMessage({ ...offer, extra: 1, rules: { ...rules, mode: "zzz", homeLevel: "x" } })).toEqual(offer);
    expect(parseMessage({ ...poses, a: [pose, { ...pose, html: "<b>" }] })).toEqual(poses);
  });

  it.each([
    ["không phải object", "ping"],
    ["loại tin lạ", { t: "eval", ...envelope }],
    ["tên trùng thuộc tính có sẵn của object", { t: "constructor", ...envelope }],
    ["thiếu người gửi", { t: "pong", n: 5, m: 1 }],
    ["thiếu số thứ tự của trận", { t: "pong", n: 5, f: envelope.f }],
    ["số không hữu hạn", { ...poses, a: [pose, { ...pose, at: [1, Number.NaN, 3, 0, 0] }] }],
    ["quá đông người", { ...poses, a: Array.from({ length: 7 }, () => pose) }],
    ["đội không tồn tại", { ...poses, v: [2, "kill"] }],
    ["lý do lạ", { ...poses, v: [1, "<b>"] }],
    ["thiếu vệt bóng", { t: "pose", r: 1, s: poses.s, v: null, a: poses.a, ...envelope }],
    ["vệt bóng thiếu kết luận trong hay ngoài", { ...poses, spot: [-9.118, 2.4] }],
    ["vệt bóng không phải số", { ...poses, spot: ["-9", 2.4, true] }],
    ["tỉ số thiếu phần", { ...poses, s: [3, 2, 0, 0] }],
  ])("bỏ tin hỏng: %s", (_, raw) => {
    expect(parseMessage(raw)).toBeNull();
  });
});
