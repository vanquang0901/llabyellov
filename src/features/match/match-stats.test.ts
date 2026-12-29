import { describe, expect, it } from "vitest";
import { AVERAGE_ATTRIBUTES } from "@/features/gameplay/attributes";
import { DEFAULT_LOOKS } from "@/features/player/look";
import type { HitKind } from "@/features/vfx/events";
import { seededRandom } from "@/lib/random";
import type { Athlete } from "./athlete";
import { buildLineup, type CourtRole, type TeamSize } from "./lineup";
import { FORMATS } from "./match-rules";
import { createStats } from "./match-stats";
import { MatchWorld, type MatchOptions } from "./match-world";

type Setup = Partial<MatchOptions> & { size?: TeamSize; role?: CourtRole; hasHuman?: boolean };

function createWorld({ size = 2, role = "outside", hasHuman = true, ...options }: Setup = {}) {
  const human = hasHuman ? { number: 10, role, attributes: AVERAGE_ATTRIBUTES, look: DEFAULT_LOOKS.male } : null;
  return new MatchWorld({
    format: FORMATS.single, seed: 5, levels: ["normal", "normal"], firstServer: 1,
    lineups: [buildLineup(size, seededRandom(1), human), buildLineup(size, seededRandom(2))],
    ...options,
  });
}

/** Đội ba người, người chơi là chuyền hai thì chính họ phát quả đầu tiên. */
const createServer = () => createWorld({ size: 3, role: "setter", firstServer: 0 });

function run(world: MatchWorld, seconds: number, until: () => boolean = () => false) {
  const end = world.now + seconds;
  while (world.now < end && !until()) world.tick();
  return world;
}

/** Chờ tới lúc đối phương phát bóng sang, tức là pha bóng đang diễn ra và đội mình được chạm. */
const awaitRally = (world: MatchWorld) => run(world, 30, () => world.phase === "rally" && world.flight?.owner === 0);
const awaitServe = (world: MatchWorld) => run(world, 30, () => world.phase === "serving");
const hit = (world: MatchWorld, athlete: Athlete, kind: HitKind = "spike", grade: "perfect" | "good" = "perfect") =>
  world.hitBall(athlete, { actor: athlete.motion, by: "rightPalm", kind, shot: { to: [-6, 0], speed: 18 }, power: 0.7, grade });

describe("thành tích của người chơi trong trận", () => {
  it("cú chạm của người chơi được đếm, nhịp hoàn hảo đếm riêng; đồng đội máy chạm thì không tính", () => {
    const world = awaitRally(createWorld());
    const human = world.human!;
    const mate = world.teams[0].find((athlete) => athlete !== human)!;
    hit(world, human, "receive");
    expect(world.stats).toEqual({ ...createStats(), touches: 1, perfects: 1 });
    hit(world, mate, "set");
    hit(world, human, "spike", "good");
    expect(world.stats).toEqual({ ...createStats(), touches: 2, perfects: 1 });
  });

  it("bóng người chơi đánh chạm sàn đối phương là một điểm ghi được, kể cả khi đã đổi sang điều khiển người khác", () => {
    const world = awaitRally(createWorld());
    const human = world.human!;
    hit(world, human);
    expect(world.switchHuman()).not.toBe(human);
    world.applyVerdict({ winner: 0, reason: "kill" });
    expect(world.lastPoint?.scorer).toBe(human);
    expect(world.stats).toMatchObject({ kills: 1, aces: 0, blocks: 0, faults: 0 });
  });

  it("phát ăn điểm và chắn ăn điểm được đếm riêng", () => {
    const serving = awaitServe(createServer());
    const { control } = serving.human!;
    expect(serving.server).toBe(serving.human);
    // Phát thật: giữ chuột lấy lực, thả để tung, bấm lần nữa khi bóng rơi tới tay.
    control.press("primary");
    control.charge!.power = 0.5;
    control.release("primary");
    let hasPressed = false;
    run(serving, 3, () => {
      if (!hasPressed && control.serveHitAt !== null && serving.now >= control.serveHitAt) {
        hasPressed = true;
        control.press("primary");
      }
      return serving.phase === "rally";
    });
    expect(serving.phase).toBe("rally");
    serving.applyVerdict({ winner: 0, reason: "ace" });
    expect(serving.stats).toMatchObject({ touches: 1, kills: 0, aces: 1, blocks: 0 });

    const blocking = awaitRally(createWorld());
    hit(blocking, blocking.human!, "block");
    blocking.applyVerdict({ winner: 0, reason: "block" });
    expect(blocking.stats).toMatchObject({ kills: 0, aces: 0, blocks: 1 });
  });

  it("điểm do đồng đội máy ghi thì không tính cho người chơi, dù người chơi có chạm bóng trước đó", () => {
    const world = awaitRally(createWorld());
    const human = world.human!;
    const mate = world.teams[0].find((athlete) => athlete !== human)!;
    hit(world, human, "receive");
    hit(world, mate);
    world.applyVerdict({ winner: 0, reason: "kill" });
    expect(world.lastPoint?.scorer).toBe(mate);
    expect(world.stats).toMatchObject({ touches: 1, kills: 0, faults: 0 });
  });

  it("người chơi đánh hỏng làm đội mất điểm thì tính một lỗi; đồng đội đánh hỏng thì không", () => {
    const world = awaitRally(createWorld());
    const human = world.human!;
    hit(world, human);
    world.applyVerdict({ winner: 1, reason: "out" });
    expect(world.lastPoint?.culprit).toBe(human);
    expect(world.stats).toMatchObject({ touches: 1, kills: 0, faults: 1 });

    // Pha sau, đồng đội đánh ra ngoài: lỗi của họ, không phải của người chơi.
    awaitRally(world);
    const mate = world.teams[0].find((athlete) => athlete !== world.human)!;
    hit(world, mate);
    world.applyVerdict({ winner: 1, reason: "out" });
    expect(world.lastPoint?.culprit).toBe(mate);
    expect(world.stats).toMatchObject({ touches: 1, faults: 1 });
  });

  it("chạm bóng hai lần liền là lỗi: cú chạm phạm luật không được đếm, lỗi thì có", () => {
    const world = awaitRally(createWorld());
    const human = world.human!;
    hit(world, human, "receive");
    hit(world, human, "set");
    expect(world.lastPoint).toMatchObject({ winner: 1, reason: "double", culprit: human });
    expect(world.stats).toMatchObject({ touches: 1, faults: 1 });
  });

  it("tới lượt phát mà để quá giờ thì lỗi thuộc về người chơi nếu họ là người cầm bóng phát", () => {
    const world = awaitServe(createServer());
    const { server } = world;
    expect(server).toBe(world.human);
    world.applyVerdict({ winner: 1, reason: "serveClock" });
    expect(world.lastPoint?.culprit).toBe(server);
    expect(world.stats).toMatchObject({ touches: 0, faults: 1 });

    // Người phát là đồng đội máy thì lỗi đó không tính cho người chơi.
    const other = awaitServe(createServer());
    other.switchHuman();
    expect(other.server).not.toBe(other.human);
    other.applyVerdict({ winner: 1, reason: "serveClock" });
    expect(other.stats.faults).toBe(0);
  });

  it("điểm của pha trước không lẫn sang pha sau", () => {
    const world = awaitRally(createWorld());
    const human = world.human!;
    hit(world, human);
    world.applyVerdict({ winner: 0, reason: "kill" });
    // Pha kế tiếp người chơi không chạm bóng, đồng đội ghi điểm.
    run(world, 30, () => world.phase === "rally");
    const mate = world.teams[0].find((athlete) => athlete !== world.human)!;
    hit(world, mate);
    world.applyVerdict({ winner: 0, reason: "kill" });
    expect(world.stats).toMatchObject({ touches: 1, kills: 1 });
  });

  it("trận chỉ có máy thì không có thành tích nào", () => {
    const world = createWorld({ format: FORMATS.quick, hasHuman: false });
    run(world, 900, () => world.phase === "finished");
    expect(world.phase).toBe("finished");
    expect(world.human).toBeNull();
    expect(world.stats).toEqual(createStats());
  });
});
