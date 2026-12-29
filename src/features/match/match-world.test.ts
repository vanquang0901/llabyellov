import { describe, expect, it, vi } from "vitest";
import { FIXED_STEP, isInBounds } from "@/features/ball/ball-simulation";
import { readBallMark } from "@/features/gameplay/ball-mark";
import { AVERAGE_ATTRIBUTES } from "@/features/gameplay/attributes";
import { DEFAULT_LOOKS } from "@/features/player/look";
import { seededRandom } from "@/lib/random";
import type { BotLevel } from "./bot-levels";
import { buildLineup, TEAM_SIZES, type HumanSlot, type TeamSize } from "./lineup";
import { FORMATS } from "./match-rules";
import { MatchWorld, type MatchOptions } from "./match-world";

type Setup = Partial<MatchOptions> & { size?: TeamSize; human?: HumanSlot | null; levels?: readonly [BotLevel, BotLevel] };

function createWorld({ size = 3, human = null, ...options }: Setup = {}) {
  return new MatchWorld({
    format: FORMATS.quick, seed: 5, levels: ["normal", "normal"],
    lineups: [buildLineup(size, seededRandom(1), human), buildLineup(size, seededRandom(2))],
    ...options,
  });
}

function run(world: MatchWorld, seconds: number, until: () => boolean = () => false) {
  const end = world.now + seconds;
  while (world.now < end && !until()) world.tick();
  return world;
}

describe("máy đấu với máy", () => {
  it.each(TEAM_SIZES)("đội %i người đánh trọn trận mà không kẹt", (size) => {
    const world = createWorld({ size });
    let [hits, crossings, rallies] = [0, 0, 0];
    world.onHit = (_, { team }) => {
      hits++;
      if (world.flight!.owner !== team) crossings++;
    };
    world.onPoint = () => rallies++;
    // Trận 7 điểm phải hơn nhau hai điểm mới xong; hai đội ngang sức giằng co tới 20–22 thì mất gần chín phút.
    run(world, 900, () => world.phase === "finished");
    expect(world.phase).toBe("finished");
    expect(world.scoreboard.score.winner).not.toBeNull();
    // Có qua có lại chứ không phải phát là hết: mỗi pha hơn ba chạm, bóng sang lưới hơn một lần.
    expect(hits / rallies).toBeGreaterThan(3);
    expect(crossings / rallies).toBeGreaterThan(1.4);
  });

  it("cùng seed thì trận diễn ra y hệt", () => {
    const play = () => {
      const world = createWorld();
      const log: string[] = [];
      world.onHit = (hit, { team, order }) => log.push(`${world.now.toFixed(3)} ${team}${order} ${hit.kind} ${hit.point.x.toFixed(4)}`);
      run(world, 40);
      return log;
    };
    const first = play();
    expect(first.length).toBeGreaterThan(8);
    expect(play()).toEqual(first);
  });

  it("đội khó thắng đội dễ", () => {
    const world = createWorld({ levels: ["hard", "easy"] });
    run(world, 420, () => world.phase === "finished");
    expect(world.scoreboard.score.winner).toBe(0);
  });
});

describe("đứng đúng chỗ", () => {
  it.each([4, 6] as const)("đội %i người hiếm khi có hai đồng đội đứng trùng chỗ, và không bao giờ đứng lâu", (size) => {
    const world = createWorld({ size });
    let [ticks, overlaps, streak, longest] = [0, 0, 0, 0];
    run(world, 120, () => {
      if (world.phase !== "rally") return false;
      ticks++;
      const isCrowded = world.teams.some((team) => team.some(({ motion: { placement: a } }, i) =>
        team.slice(i + 1).some(({ motion: { placement: b } }) => Math.hypot(a.x - b.x, a.z - b.z) < 0.3)));
      streak = isCrowded ? streak + 1 : 0;
      longest = Math.max(longest, streak);
      if (isCrowded) overlaps++;
      return false;
    });
    expect(overlaps / ticks).toBeLessThan(0.05);
    expect(longest * FIXED_STEP).toBeLessThan(1);
  });
});

describe("nhịp trận đấu", () => {
  it("bắt đầu bằng cú phát của đội phát trước, từ sau vạch cuối sân", () => {
    for (const firstServer of [0, 1] as const) {
      const world = createWorld({ firstServer });
      let servedFrom: number | null = null;
      world.onHit = (hit, { team }) => {
        expect(hit.kind).toBe("serve");
        expect(team).toBe(firstServer);
        servedFrom = world.server.courtPlacement.x;
      };
      run(world, 12, () => servedFrom !== null);
      expect(Math.abs(servedFrom!)).toBeGreaterThan(6.5);
      expect(Math.sign(servedFrom!)).toBe(firstServer === 0 ? 1 : -1);
    }
  });

  it("sau mỗi điểm, đội vừa giành quyền phát xoay một vị trí", () => {
    const world = createWorld({ firstServer: 0 });
    const servers: string[] = [];
    world.onPhase = (phase) => {
      if (phase === "serving") servers.push(`${world.server.team}${world.server.order}`);
    };
    run(world, 420, () => world.phase === "finished");
    expect(servers[0]).toBe("00");
    // Lần đầu đội khách phát thì họ đã xoay một vị trí, nên người phát là người thứ hai.
    expect(servers.find((id) => id.startsWith("1"))).toBe("11");
  });

  it("không cho phát trước khi trọng tài ra hiệu", () => {
    const world = createWorld({ firstServer: 0 });
    expect(world.phase).toBe("setup");
    expect(world.server.isHeldBy()).toBe(false);
    run(world, 6, () => world.phase === "serving");
    expect(world.server.isHeldBy()).toBe(true);
  });
});

describe("có người chơi trong đội", () => {
  const human: HumanSlot = { number: 10, role: "setter", attributes: AVERAGE_ATTRIBUTES, look: DEFAULT_LOOKS.male };

  it("người chơi đứng yên khi tới lượt phát thì trận chờ, trừ khi có đồng hồ phát bóng", () => {
    const patient = run(createWorld({ human, firstServer: 0 }), 40);
    expect(patient.human?.order).toBe(0);
    expect(patient.phase).toBe("serving");

    const timed = createWorld({ human, firstServer: 0, serveSeconds: 8 });
    let reason = "";
    timed.onPoint = (point) => {
      reason = `${point.winner} ${point.reason}`;
    };
    run(timed, 20, () => reason !== "");
    expect(reason).toBe("1 serveClock");
  });

  it("người chơi không bấm gì thì trận vẫn chạy tiếp và máy không giành quyền điều khiển họ", () => {
    const world = createWorld({ human, firstServer: 1, size: 4 });
    const hits: boolean[] = [];
    world.onHit = (_, athlete) => hits.push(athlete === world.human);
    run(world, 90, () => world.phase === "serving" && world.server === world.human);
    expect(hits.length).toBeGreaterThan(3);
    expect(hits).not.toContain(true);
  });

  it("sau mỗi điểm máy đưa người chơi về đúng chỗ trong đội hình, pha nào cũng vậy", () => {
    const world = createWorld({ human, firstServer: 1, size: 4 });
    let setups = 0;
    world.onPhase = (phase) => {
      if (phase === "serving") {
        setups++;
        expect(world.isInPlace(world.human!)).toBe(true);
      }
    };
    run(world, 120, () => world.phase === "serving" && world.server === world.human);
    expect(setups).toBeGreaterThan(2);
  });

  it("bóng bay tới gần người chơi thì đồng đội nhường và báo cho họ", () => {
    const world = createWorld({ human: { number: 10, role: "outside", attributes: AVERAGE_ATTRIBUTES, look: DEFAULT_LOOKS.male }, firstServer: 1, size: 2 });
    const team = world.bots.find(({ team }) => team === 0)!;
    run(world, 120, () => team.calledHuman !== null);
    expect(team.calledHuman).toBe(world.human);
  });

  it("điểm rơi chỉ hiện với bóng người khác đánh sang sân mình, trong 1,5 giây", () => {
    const world = createWorld({ human, firstServer: 1 });
    let [hitAt, shown] = [0, 0];
    world.onHit = () => {
      hitAt ||= world.now;
    };
    run(world, 14, () => {
      if (world.visibleLanding) {
        shown = Math.max(shown, world.now - world.flight!.hintFrom);
        expect(world.visibleLanding.point.x).toBeGreaterThan(0);
      }
      return hitAt > 0 && world.now - hitAt > 2;
    });
    expect(hitAt).toBeGreaterThan(0);
    expect(shown).toBeGreaterThan(0.5);
    expect(shown).toBeLessThanOrEqual(1.5);
  });

  it("vòng báo điểm rơi đã tắt thì bóng sượt người đội mình không làm hiện lại, chỉ đối thủ chạm mới hiện lại", () => {
    const graze = (world: MatchWorld) => world.ball.onContact!({ surface: "player", point: world.ball.position.clone(), speed: 5 });
    const world = createWorld({ human, firstServer: 1 });
    run(world, 14, () => world.phase === "rally" && world.visibleLanding !== null);
    expect(world.rally.team).toBe(1);
    // Coi như đã quá 1,5 giây từ cú chạm của đối thủ.
    world.flight!.hintFrom = world.now - 2;
    expect(world.visibleLanding).toBeNull();
    graze(world);
    expect(world.rally).toMatchObject({ team: 0, lastKind: "body" });
    expect(world.flight!.hintFrom).toBeLessThan(world.now - 1.5);
    expect(world.visibleLanding).toBeNull();

    // Bóng đội mình đánh sang trúng người đối thủ thì đó là một cú chạm mới của họ.
    world.flight!.hintFrom = world.now - 2;
    graze(world);
    expect(world.rally.team).toBe(1);
    expect(world.flight!.hintFrom).toBe(world.now);
  });
});

describe("vệt bóng trên sàn", () => {
  it("bóng chạm sàn thì để lại vệt đúng chỗ đó, trong hay ngoài khớp với phán quyết; vệt ở lại tới lượt phát sau mới xoá", () => {
    // Máy mức Dễ đánh hỏng nhiều, nên có cả bóng trong sân lẫn bóng ngoài sân để soi.
    const world = createWorld({ size: 4, levels: ["easy", "easy"], format: FORMATS.full });
    let [landings, kept] = [0, 0];
    expect(world.ballMark).toBeNull();
    world.onContact = ({ isLanding, point, inBounds }) => {
      if (!isLanding) return;
      landings++;
      expect(world.ballMark).toEqual(readBallMark(point, world.now));
      expect(world.ballMark!.inBounds).toBe(inBounds);
      expect(world.ballMark!.inBounds).toBe(isInBounds(point));
    };
    world.onPoint = ({ reason }) => {
      // Bóng rơi ngoài sân thì vệt trên sàn cũng phải nói là ngoài sân.
      if (reason === "out") expect(world.ballMark?.inBounds).toBe(false);
    };
    world.onPhase = (phase) => {
      if (phase === "serving") expect(world.ballMark).toBeNull();
      if (phase === "setup" && world.ballMark) kept++;
    };
    run(world, 240);
    expect(landings).toBeGreaterThan(10);
    // Hết pha bóng, lúc hai đội về chỗ, vệt vẫn còn đó để xem lại.
    expect(kept).toBeGreaterThan(10);
  });
});

describe("thể lực trong trận", () => {
  it("bóng trong cuộc thì ai chạy, nhảy, ra đòn đều vơi dần và không hồi lại; có đội ghi điểm là cả hai đội đầy lại ngay", () => {
    const world = createWorld({ size: 4, levels: ["hard", "hard"], format: FORMATS.full });
    const read = () => world.athletes.map(({ control }) => control.stamina.value);
    let [points, lowest, wasLive] = [0, 1, false];
    /** Mức thể lực thấp nhất của từng pha bóng. */
    const lows: number[] = [];
    let low = 1;
    let before = read();
    world.onPoint = () => {
      points++;
      lows.push(low);
      low = 1;
      expect(read()).toEqual(world.athletes.map(() => 1));
    };
    run(world, 200, () => {
      const now = read();
      const isLive = world.phase === "rally" && !world.isBallDead;
      if (isLive && wasLive) {
        now.forEach((value, i) => expect(value).toBeLessThanOrEqual(before[i]));
        lowest = Math.min(lowest, ...now);
        low = Math.min(low, ...now);
      }
      [wasLive, before] = [isLive, now];
      return false;
    });
    expect(points).toBeGreaterThan(8);
    // Pha bóng dài thì có người mất hơn một phần tư thể lực, đủ để chậm chân thấy rõ.
    expect(lowest).toBeLessThan(0.75);
    // Hai đội máy mức Khó giằng co vài chục chạm thì có người cạn sức, nhưng đó phải là chuyện hiếm: phần lớn các pha
    // bóng kết thúc khi ai cũng còn sức.
    expect(lows.filter((value) => value > 0.1).length).toBeGreaterThan(lows.length * 0.8);
  });

  it("đội máy đã mệt thì nhận ra đường bóng chậm hơn: cùng một quả phát, đội cạn thể lực bắt đầu chạy đón muộn hơn đội còn khoẻ", () => {
    const getDelay = (stamina: number) => {
      const world = createWorld({ size: 3, firstServer: 0 });
      let servedAt = Infinity;
      world.onHit = (hit) => {
        if (hit.kind === "serve") servedAt = Math.min(servedAt, world.now);
      };
      const receivers = world.bots[1].bots;
      run(world, 30, () => {
        for (const { control } of world.teams[1]) control.stamina.value = stamina;
        return servedAt < Infinity && receivers.some(({ job }) => job !== null && job.kind !== "go");
      });
      expect(servedAt).toBeLessThan(Infinity);
      return world.now - servedAt;
    };
    const [fresh, spent] = [1, 0].map(getDelay);
    expect(fresh).toBeGreaterThan(0.15);
    expect(spent).toBeGreaterThan(fresh * 1.3);
  });
});

describe("ai mắc lỗi", () => {
  it("đội mất điểm vì lỗi thì pha bóng ghi lại người mắc lỗi: người của đội thua đã chạm bóng sau cùng; điểm do đối phương ghi thì không ai lỗi", () => {
    // Máy mức Dễ đánh hỏng nhiều kiểu: ra ngoài, phát hỏng, để rơi trên sân mình. Lỗi thưa, nên đấu tới khi gom đủ vài lần.
    const world = createWorld({ size: 4, levels: ["easy", "easy"], format: FORMATS.bestOf5 });
    const isFaultReason = (reason: string) => !["kill", "ace", "block"].includes(reason);
    const countFaults = () => [...seen].filter(([reason]) => isFaultReason(reason)).reduce((sum, [, count]) => sum + count, 0);
    const seen = new Map<string, number>();
    let named = 0;
    let last: { team: number; order: number } | null = null;
    world.onHit = (_, athlete) => (last = athlete);
    // Ghi điểm xong là bảng điểm đã xoay sang người phát kế tiếp, nên phải nhớ người phát của chính pha này.
    let server = world.server;
    world.onPhase = (phase) => {
      if (phase === "serving") server = world.server;
    };
    world.onPoint = ({ winner, reason, scorer, culprit }) => {
      seen.set(reason, (seen.get(reason) ?? 0) + 1);
      if (reason === "kill" || reason === "ace" || reason === "block") {
        expect(culprit).toBeNull();
        return expect(scorer?.team).toBe(winner);
      }
      expect(scorer).toBeNull();
      if (!culprit) return;
      named++;
      expect(culprit.team).toBe(1 - winner);
      // Phát hỏng hay quá giờ thì lỗi của người phát; còn lại là người vừa chạm bóng, nếu người đó thuộc đội thua.
      if (reason === "serveFault" || reason === "serveClock") expect(culprit).toBe(server);
      else if (last?.team === culprit.team) expect(culprit.order).toBe(last.order);
    };
    run(world, 3000, () => countFaults() >= 6 || world.phase === "finished");
    const faults = countFaults();
    expect(faults).toBeGreaterThan(4);
    expect(new Set([...seen.keys()].filter(isFaultReason)).size).toBeGreaterThan(1);
    // Gần như lỗi nào cũng quy được cho một người.
    expect(named).toBeGreaterThan(faults * 0.8);
  }, 30_000);
});

describe("ai chạm bóng trước", () => {
  it("mỗi bước vật lý, đội ở bên lưới đang có bóng được ra đòn trước, nên hai người cùng với tới bóng thì người ở bên đó chạm trước", () => {
    const world = createWorld({ size: 4 });
    const order: number[] = [];
    let near = 0;
    for (const { team, control } of world.athletes) {
      const tick = control.tick.bind(control);
      control.tick = (time) => {
        // Bên có bóng tính ngay trước khi người đầu tiên ra đòn, vì đầu bước bóng có thể vừa được trao cho người phát.
        if (order.length === 0) near = world.ball.position.x >= 0 ? 0 : 1;
        order.push(team);
        tick(time);
      };
    }
    const sides = new Set<number>();
    run(world, 40, () => {
      order.length = 0;
      world.tick();
      expect(order).toEqual([...Array(4).fill(near), ...Array(4).fill(1 - near)]);
      sides.add(near);
      return false;
    });
    // Bóng đã ở cả hai bên lưới trong lúc thử.
    expect(sides.size).toBe(2);
  });
});

describe("cảm xúc sau mỗi điểm", () => {
  const CELEBRATE = ["A16", "E08"];
  const DISAPPOINTED = ["A17", "E13"];
  const VICTORY = ["E12", "A16"];
  const getReaction = ({ motion }: MatchWorld["athletes"][number]) => (motion.isReacting ? motion.current!.def.id : null);

  it("đội thắng điểm ăn mừng, đội thua thất vọng, mỗi người bắt đầu một lúc khác nhau", () => {
    const world = createWorld({ size: 4 });
    let [points, shown, staggered] = [0, 0, 0];
    let startedAt = new Map<number, number>();
    world.onPhase = (phase) => {
      if (phase === "point") startedAt = new Map();
      if (phase !== "setup" || points === 0) return;
      // Người đang ngã hoặc đang chạy dở thì bỏ qua, nhưng phần lớn hai đội đều có phản ứng.
      shown += startedAt.size;
      if (new Set(startedAt.values()).size > 1) staggered++;
    };
    world.onPoint = () => points++;
    // Chắn trúng không còn là ăn điểm ngay nên pha bóng dài hơn: cho đủ thời gian để đánh xong sáu điểm.
    run(world, 180, () => {
      if (world.phase !== "point") return points >= 6 && world.phase === "serving";
      world.athletes.forEach((athlete, i) => {
        const id = getReaction(athlete);
        if (!id) return;
        expect(athlete.team === world.lastPoint!.winner ? CELEBRATE : DISAPPOINTED).toContain(id);
        if (!startedAt.has(i)) startedAt.set(i, world.now);
      });
      return false;
    });
    expect(points).toBeGreaterThanOrEqual(6);
    expect(shown / (points * world.athletes.length)).toBeGreaterThan(0.6);
    expect(staggered).toBe(points);
  });

  it("không làm chậm trận đấu: công bố điểm, về đội hình và cho phát vẫn đúng giờ như khi không có cảm xúc", () => {
    const timeline = (isCheering: boolean) => {
      const world = createWorld({ size: 3 });
      // Tắt hẳn phần cảm xúc để có mốc so sánh.
      if (!isCheering) for (const { motion } of world.athletes) motion.react = () => {};
      const log: string[] = [];
      world.onPhase = (phase) => {
        log.push(`${phase} ${world.now.toFixed(3)}`);
        // Lúc trọng tài cho phát thì không còn ai đang ăn mừng hay ủ rũ.
        if (phase === "serving") expect(world.athletes.filter(({ motion }) => motion.isReacting)).toEqual([]);
      };
      run(world, 75);
      return log.filter((entry) => !entry.startsWith("rally"));
    };
    const cheering = timeline(true);
    expect(cheering.filter((entry) => entry.startsWith("serving")).length).toBeGreaterThan(3);
    // Pha đầu tiên chưa có điểm nào nên hai dòng thời gian phải trùng khít tới lúc có điểm đầu tiên và lần về đội hình sau đó.
    const still = timeline(false);
    const firstSetup = cheering.findIndex((entry, i) => i > 0 && entry.startsWith("setup"));
    expect(cheering.slice(0, firstSetup + 1)).toEqual(still.slice(0, firstSetup + 1));
    // Mỗi lần công bố điểm kéo dài đúng 2,6 giây rồi cả đội về chỗ, lần nào cũng kịp cho phát trong 4,5 giây.
    const times = cheering.map((entry) => ({ phase: entry.split(" ")[0], at: Number(entry.split(" ")[1]) }));
    times.forEach(({ phase, at }, i) => {
      const next = times.at(i + 1);
      if (!next) return;
      if (phase === "point") expect(next.at - at).toBeCloseTo(2.6, 2);
      if (phase === "setup") expect(next.at - at).toBeLessThanOrEqual(4.5 + FIXED_STEP);
    });
  });

  it("vừa có lệnh về đội hình là thôi ăn mừng để đi ngay", () => {
    const world = createWorld({ size: 6 });
    let wasReacting: boolean[] = [];
    world.onPhase = (phase) => {
      if (phase === "point") return;
      wasReacting = world.athletes.map(({ motion }) => motion.isReacting);
    };
    run(world, 30, () => world.phase === "point");
    run(world, 2.5);
    expect(world.athletes.some(({ motion }) => motion.isReacting)).toBe(true);
    run(world, 5, () => world.phase === "setup");
    expect(world.phase).toBe("setup");
    expect(wasReacting).not.toContain(true);
  });

  it("hết trận thì đội thắng mừng chiến thắng, đội thua thất vọng, và trận vẫn kết thúc đúng lúc", () => {
    const world = createWorld({ size: 3 });
    const seen: (string | null)[] = world.athletes.map(() => null);
    const asked = world.athletes.map(({ motion }) => vi.spyOn(motion, "react"));
    let lastPointAt = 0;
    world.onPoint = () => (lastPointAt = world.now);
    run(world, 420, () => {
      if (world.lastPoint?.result.isMatchOver) world.athletes.forEach((athlete, i) => (seen[i] ??= getReaction(athlete)));
      return world.phase === "finished";
    });
    expect(world.phase).toBe("finished");
    expect(world.now - lastPointAt).toBeCloseTo(2.6, 1);
    const { winner } = world.lastPoint!;
    world.athletes.forEach(({ team }, i) => {
      // Lời gọi cuối cùng của mỗi người là cho điểm kết thúc trận.
      expect(asked[i].mock.lastCall?.[0]).toBe(team === winner ? "victory" : "disappointed");
      if (seen[i]) expect(team === winner ? VICTORY : DISAPPOINTED).toContain(seen[i]);
    });
    expect(seen.filter(Boolean).length).toBeGreaterThanOrEqual(4);
    // Bảng kết quả đã hiện mà đội thắng vẫn còn mừng: động tác chiến thắng dài hơn phần công bố điểm.
    expect(world.teams[winner].some(({ motion }) => motion.isReacting)).toBe(true);
  });

  it("người chơi đang giữ phím đi, cúi người hoặc đang lấy lực thì không bị bắt diễn cảm xúc; đứng yên thì có, và đi là cắt ngay", () => {
    const human: HumanSlot = { number: 10, role: "setter", attributes: AVERAGE_ATTRIBUTES, look: DEFAULT_LOOKS.male };
    const idle = { x: 0, z: 0, isSprinting: false, isCrouching: false };
    const afterPoint = (stick: typeof idle, seconds = 2) => {
      const world = createWorld({ human, firstServer: 1, size: 3 });
      run(world, 60, () => world.phase === "point");
      const end = world.now + seconds;
      let hasReacted = false;
      while (world.now < end) {
        world.steer(stick);
        world.tick();
        hasReacted ||= world.human!.motion.isReacting;
      }
      return { world, hasReacted };
    };
    expect(afterPoint({ ...idle, z: 1 }).hasReacted).toBe(false);
    expect(afterPoint({ ...idle, isCrouching: true }).hasReacted).toBe(false);

    const { world, hasReacted } = afterPoint(idle, 1.2);
    expect(hasReacted).toBe(true);
    expect(world.human!.motion.isReacting).toBe(true);
    world.steer({ ...idle, x: -1 });
    run(world, 0.05);
    expect(world.human!.motion.isReacting).toBe(false);
    expect(world.human!.motion.velocity.length()).toBeGreaterThan(0);
  });
});
