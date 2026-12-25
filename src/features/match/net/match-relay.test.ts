import { describe, expect, it } from "vitest";
import { seededRandom } from "@/lib/random";
import { buildLineup } from "../lineup";
import { FORMATS } from "../match-rules";
import { MatchWorld, type Phase } from "../match-world";
import { getOpponent, type TeamId } from "../sides";
import { MatchRelay } from "./match-relay";
import { parseMessage, type NetBody } from "./messages";

const STEP = 1 / 240;
/** Mô phỏng cả trận mất vài giây, máy đang bận thì lâu hơn mức chờ mặc định. */
const PATIENCE = 60_000;

/** Hai máy nối với nhau bằng đường truyền giả: trễ, rung, giữ đúng thứ tự và có thể làm rơi tin. */
function createPair({ latency, isLost = () => false }: { latency: number; isLost?: (body: NetBody, time: number) => boolean }) {
  const lineups = [buildLineup(3, seededRandom(1)), buildLineup(3, seededRandom(2))];
  const random = seededRandom(9);
  const worlds = [0, 1].map((own) => new MatchWorld({
    format: FORMATS.quick, lineups: [lineups[own], lineups[1 - own]], levels: ["normal", "normal"],
    seed: 50 + own, firstServer: own as TeamId, serveSeconds: 8, remote: 1,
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
    /** Đặt tỉ số cho cả hai máy, tính theo chủ phòng. */
    setPoints(host: number, guest: number) {
      worlds[0].scoreboard.score.points = [host, guest];
      worlds[1].scoreboard.score.points = [guest, host];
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

const mirror = ([own, other]: readonly number[]) => [other, own];

describe("hai máy cùng một trận", () => {
  it.each([0.02, 0.15])("trễ %s giây mỗi chiều vẫn ra cùng một kết quả", (latency) => {
    const pair = createPair({ latency });
    pair.run(400);
    expectSameResult(pair.worlds);
    expect(pair.invalid).toBe(0);
    // Bóng chờ đúng nhịp nên phần lớn cú chạm không làm bóng nhảy cóc trên màn hình bên kia.
    const sorted = pair.corrections.toSorted((a, b) => a - b);
    expect(sorted[Math.floor(sorted.length / 2)]).toBeLessThan(0.25);
  }, PATIENCE);

  it("rớt tin về cú chạm và phán quyết thì trận vẫn đi tiếp và tỉ số tự khớp lại", () => {
    const isLost = (body: NetBody, time: number) => (time > 6 && time < 24 && body.t !== "pose") || (body.t === "pose" && body.v !== null && time < 60);
    const pair = createPair({ latency: 0.05, isLost });
    pair.run(400);
    expectSameResult(pair.worlds);
  }, PATIENCE);

  it("mất hẳn mạng vài giây giữa trận rồi nối lại vẫn ra cùng một kết quả", () => {
    const pair = createPair({ latency: 0.05, isLost: (_, time) => time % 40 > 12 && time % 40 < 19 });
    pair.run(400);
    expectSameResult(pair.worlds);
  }, PATIENCE);
});

const bothIn = (worlds: MatchWorld[], ...phases: Phase[]) => () => worlds.every(({ phase }) => phases.includes(phase));

/** Tỉ số của khách, đổi về cách nhìn của chủ phòng, phải giống hệt của chủ phòng. */
function expectSameScore([host, guest]: MatchWorld[]) {
  const { points, sets, rotations, serving, winner } = guest.scoreboard.score;
  expect({ points: mirror(points), sets: mirror(sets), rotations: mirror(rotations), serving: getOpponent(serving), winner: winner === null ? null : getOpponent(winner) })
    .toEqual({
      points: host.scoreboard.score.points, sets: host.scoreboard.score.sets, rotations: host.scoreboard.score.rotations,
      serving: host.scoreboard.score.serving, winner: host.scoreboard.score.winner,
    });
}

function expectSameResult(worlds: MatchWorld[]) {
  expect(worlds.map(({ phase }) => phase)).toEqual(["finished", "finished"]);
  expectSameScore(worlds);
}

describe("mất tin làm hai máy lệch tỉ số", () => {
  /** Đứt mạng đúng lúc bóng chết, nên máy nào cũng tưởng đội mình được điểm. */
  function disagree(pair: ReturnType<typeof createPair>, winner: TeamId = 0) {
    pair.run(60, bothIn(pair.worlds, "rally"));
    pair.cut(true);
    for (const world of pair.worlds) world.applyVerdict({ winner, reason: "kill" });
    pair.run(1, () => false);
    pair.cut(false);
  }

  it("khách theo tỉ số của chủ phòng trước khi pha sau được phát", () => {
    const pair = createPair({ latency: 0.05 });
    const { worlds } = pair;
    disagree(pair);
    const expected = structuredClone(worlds[0].scoreboard.score);
    expect(mirror(worlds[1].scoreboard.score.points)).not.toEqual(expected.points);
    pair.run(20, () => bothIn(worlds, "serving", "rally")() && worlds[0].rallyIndex === worlds[1].rallyIndex);
    expect(worlds[0].scoreboard.score).toEqual(expected);
    expectSameScore(worlds);
    pair.run(400);
    expectSameResult(worlds);
  }, PATIENCE);

  it("máy nào cũng tưởng đội kia được điểm thì khách đổi sang phát bóng giữa lúc về đội hình mà trận không kẹt", () => {
    const pair = createPair({ latency: 0.05 });
    const { worlds } = pair;
    const [host, guest] = worlds;
    disagree(pair, 1);
    // Chủ phòng cho khách điểm, nên theo tỉ số của chủ phòng thì đội của khách phát.
    expect(host.scoreboard.score.serving).toBe(1);
    pair.run(30, () => bothIn(worlds, "serving", "rally")() && host.rallyIndex === guest.rallyIndex);
    expect(guest.scoreboard.score.serving).toBe(0);
    expect(worlds.map(({ phase }) => phase === "serving" || phase === "rally")).toEqual([true, true]);
    expect(host.rallyIndex).toBe(guest.rallyIndex);
    expectSameScore(worlds);
    pair.run(400);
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
    expect(guest.scoreboard.score.winner).toBe(0);
    pair.run(20, () => bothIn(pair.worlds, "serving", "rally")());
    expect(host.scoreboard.score.points).toEqual([6, 6]);
    expectSameScore(pair.worlds);
    pair.run(400);
    expectSameResult(pair.worlds);
  }, PATIENCE);

  it.each([["chủ phòng", 0], ["khách", 1]] as const)("%s để hết giờ phát ở điểm cuối mà tin bị lạc thì bên kia vẫn thấy kết quả", (_, server) => {
    const pair = createPair({ latency: 0.05 });
    const { worlds } = pair;
    pair.run(120, () => bothIn(worlds, "serving")() && worlds[server].scoreboard.score.serving === 0);
    // Đội phát đang bị dẫn 6 điểm, nên mất điểm này là thua.
    if (server === 0) pair.setPoints(0, 6);
    else pair.setPoints(6, 0);
    pair.cut(true);
    worlds[server].applyVerdict({ winner: 1, reason: "serveClock" });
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
    // Mỗi máy thấy đội mình (0) lẫn đội ở xa (1) đều có người phản ứng.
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
    const [host, guest] = pair.worlds;
    pair.run(60, bothIn(pair.worlds, "rally"));
    const hits: { point: number[]; speed: number }[][] = [[], []];
    pair.worlds.forEach((world, i) => (world.onBodyHit = (point, velocity) => hits[i].push({ point: point.toArray(), speed: velocity.length() })));
    // Bóng đang bay sang sân khách thì đập vào người ở đó.
    host.rally.hit(0, 0, "spike");
    guest.rally.hit(1, 0, "spike");
    guest.ball.velocity.set(9, -3, 0);
    guest.ball.onContact!({ surface: "player", point: guest.ball.position.clone(), speed: 9.5 });
    pair.run(0.5);
    expect(hits[1]).toHaveLength(1);
    expect(hits[0]).toHaveLength(1);
    // Cùng một chỗ, nhìn từ hai phía lưới.
    expect(hits[0][0].point[0]).toBeCloseTo(-hits[1][0].point[0], 1);
    expect(hits[0][0].speed).toBeGreaterThan(4.5);
  }, PATIENCE);
});

describe("tin nhận từ mạng", () => {
  const envelope = { f: "mayso0001", m: 1 };
  const pose = { at: [1, 2, 3, 0, 0], c: null, l: null, o: null };
  const poses = { t: "pose", r: 1, s: [3, 2, 0, 0, 1, 1, 0], v: null, a: [pose, pose], ...envelope };

  it("nhận tin đúng khuôn", () => {
    expect(parseMessage({ t: "ping", n: 5, away: false, again: false, ...envelope })).not.toBeNull();
    expect(parseMessage({ ...poses, v: [1, "kill"], a: [pose, { ...pose, c: ["O07", 0.2, 1] }] })).not.toBeNull();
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
    ["tỉ số thiếu phần", { ...poses, s: [3, 2, 0, 0] }],
  ])("bỏ tin hỏng: %s", (_, raw) => {
    expect(parseMessage(raw)).toBeNull();
  });
});
