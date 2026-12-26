import { describe, expect, it } from "vitest";
import { COURT } from "@/features/arena/dimensions";
import { FIXED_STEP } from "@/features/ball/ball-simulation";
import { seededRandom } from "@/lib/random";
import { isEliteLevel, type BotLevel } from "./bot-levels";
import { findReflex, getRunSeconds, HIGH_DIG, PASS } from "./bot-planning";
import { SETTER_SPOT, type Spot } from "./formation";
import { buildLineup, type TeamSize } from "./lineup";
import { FORMATS } from "./match-rules";
import { MatchWorld } from "./match-world";
import { turnPoint } from "./sides";

/** Người kịp nhất còn dư hơn chừng này giây so với đường bóng mà bóng vẫn rơi thì là "bỏ bóng trước mặt". */
const REACHABLE = 0.25;
const MAX_TOUCHES = 3;

/**
 * Cho hai đội máy cùng cấp đấu trọn một set rồi đếm những quả bóng rơi trong sân của đội thua dù có người kịp chạy tới:
 * lúc đường bóng bắt đầu, người đó (không phải người vừa chạm bóng) chạy thường tới chỗ rơi vẫn còn dư thời gian. Bóng
 * rơi sau lần chạm thứ ba không tính, vì khi đó luật không cho ai trong đội chạm nữa.
 */
function playSet(level: BotLevel, size: TeamSize, seed: number) {
  const isElite = isEliteLevel(level);
  const world = new MatchWorld({
    format: FORMATS.full, seed, levels: [level, level],
    lineups: [buildLineup(size, seededRandom(seed * 7 + 1), null, "male", isElite), buildLineup(size, seededRandom(seed * 7 + 2), null, "male", isElite)],
  });
  let [points, dropped, hits, flightId] = [0, 0, 0, -1];
  let start: { at: number; spots: Spot[][] } = { at: 0, spots: [[], []] };
  world.onHit = () => hits++;
  world.onPoint = ({ winner }) => {
    points++;
    const landing = world.flight?.landing;
    if (!landing) return;
    const loser = winner === 0 ? 1 : 0;
    const { x, z } = landing.point;
    const isOnLosersCourt = Math.abs(x) <= COURT.length / 2 && Math.abs(z) <= COURT.width / 2 && (x >= 0 ? 0 : 1) === loser;
    const { rally } = world;
    const touches = rally.team === loser ? rally.touches : 0;
    if (!isOnLosersCourt || touches >= MAX_TOUCHES) return;
    const spot = turnPoint({ x, z }, loser);
    const spare = world.bots[loser].bots
      .filter(({ athlete }) => rally.team !== loser || athlete.order !== rally.athlete)
      .map((bot) => world.now - start.at - getRunSeconds(start.spots[loser][bot.athlete.order], spot, bot.pace));
    if (Math.max(...spare) > REACHABLE) dropped++;
  };
  // Hai đội Hell giằng co rất lâu, nên giới hạn thời gian phải rộng; hết giờ thì tính trên những điểm đã đánh.
  while (world.now < 3000 && world.phase !== "finished") {
    world.tick();
    if (world.flight && world.flight.id !== flightId) {
      flightId = world.flight.id;
      start = { at: world.now, spots: world.teams.map((team) => team.map(({ motion: { placement } }) => ({ x: placement.x, z: placement.z }))) };
    }
  }
  return { points, dropped, hits };
}

/**
 * Trước khi máy được dạy lại (không giao một quả bóng cho hai người, không bỏ cuộc, chạy nước rút, chuyền theo chỗ
 * người đập kịp tới, đội hình dịch theo bóng), cũng phép đo này cho ra: Dễ 17–24%, Vừa 6–14%, Khó 6–22% số điểm. Các
 * ngưỡng dưới đây thấp hơn hẳn những con số đó và cao hơn mức đo được hiện nay, để máy chơi kém đi thì bài test báo.
 */
const LIMITS: Record<BotLevel, number> = { easy: 0.12, normal: 0.07, hard: 0.05, hell: 0.06 };

describe("máy không bỏ bóng trước mặt", () => {
  it.each(Object.entries(LIMITS) as [BotLevel, number][])("cấp %s: bóng rơi trong sân dù có người kịp tới chiếm dưới %f số điểm", async (level, limit) => {
    const sets = ([2, 4] as const).map((size) => playSet(level, size, size + 13));
    const [points, dropped] = [sets.reduce((sum, set) => sum + set.points, 0), sets.reduce((sum, set) => sum + set.dropped, 0)];
    if (process.env.BOT_QUALITY_LOG) (await import("node:fs")).appendFileSync(process.env.BOT_QUALITY_LOG, `${level} ${JSON.stringify(sets)}\n`);
    // Mỗi set 25 điểm phải hơn nhau hai điểm, nên hai set có ít nhất chừng này điểm để tính tỉ lệ.
    expect(points).toBeGreaterThan(60);
    expect(dropped / points).toBeLessThan(limit);
  }, 120_000);

  it("cấp càng cao thì pha bóng càng dài: bóng khó hơn mới ghi được điểm", () => {
    const [easy, hard] = (["easy", "hard"] as const).map((level) => playSet(level, 4, 17));
    expect(hard.hits / hard.points).toBeGreaterThan(easy.hits / easy.points);
  }, 120_000);
});

/** Dựng một trận giữa hai cấp; cấp Hell thì đội đó được tuyển theo kiểu tinh nhuệ như trong game. */
function createMatch(levels: readonly [BotLevel, BotLevel], size: TeamSize, seed: number) {
  return new MatchWorld({
    format: FORMATS.full, seed, levels,
    lineups: [buildLineup(size, seededRandom(seed * 7 + 1), null, "male", isEliteLevel(levels[0])), buildLineup(size, seededRandom(seed * 7 + 2), null, "male", isEliteLevel(levels[1]))],
  });
}

describe("cấp Hell", () => {
  it.each([[3, 0], [4, 1], [6, 0]] as const)("đội %i người: Hell thắng đội Khó cách biệt, dù đứng ở bên sân nào", (size, side) => {
    const levels: [BotLevel, BotLevel] = side === 0 ? ["hell", "hard"] : ["hard", "hell"];
    const world = createMatch(levels, size, size + 3);
    while (world.now < 3000 && world.phase !== "finished") world.tick();
    const { winner, points } = world.scoreboard.score;
    expect(winner).toBe(side);
    expect(points[side] - points[1 - side]).toBeGreaterThan(8);
  }, 120_000);

  it("mỗi lần đồng đội lên đập là có người đứng bọc ngay sau lưng, phòng khi bóng bị chắn bật lại", () => {
    const world = createMatch(["hell", "hell"], 4, 17);
    let [attacks, covered] = [0, 0];
    world.onHit = ({ kind }, hitter) => {
      if (kind !== "spike" && kind !== "tip") return;
      attacks++;
      const { x, z } = hitter.motion.placement;
      const isCovered = world.teams[hitter.team].some((mate) => {
        const { placement } = mate.motion;
        return mate !== hitter && placement.x > x + 0.5 && Math.hypot(placement.x - x, placement.z - z) < 3.6;
      });
      if (isCovered) covered++;
    };
    while (world.now < 600 && world.phase !== "finished") world.tick();
    expect(attacks).toBeGreaterThan(40);
    expect(covered / attacks).toBeGreaterThan(0.9);
  }, 120_000);

  it("trong pha bóng, đội Hell di chuyển nhiều hơn hẳn đội Dễ: người không có bóng vẫn dịch theo bóng để giữ chỗ trống", () => {
    const getMovingShare = (level: BotLevel) => {
      const world = createMatch([level, level], 4, 17);
      let [samples, moving] = [0, 0];
      for (let tick = 0; world.now < 600 && world.phase !== "finished"; tick++) {
        world.tick();
        if (tick % 24 !== 0 || world.phase !== "rally" || world.isBallDead) continue;
        for (const { motion: { velocity } } of world.athletes) {
          samples++;
          if (Math.hypot(velocity.x, velocity.z) > 0.3) moving++;
        }
      }
      return moving / samples;
    };
    const [easy, hell] = [getMovingShare("easy"), getMovingShare("hell")];
    expect(hell).toBeGreaterThan(0.55);
    expect(hell).toBeGreaterThan(easy + 0.08);
  }, 120_000);
});

/** Cú đập tới sau đường chuyền hai bay dưới chừng này giây là đập sau một đường chuyền nhanh; chuyền thường bay từ 0,9 giây. */
const QUICK_SET_SECONDS = 0.85;

/**
 * Một set giữa hai đội cùng cấp: số lần chạm mỗi điểm, số cú bỏ nhỏ, cú đập bay bao lâu thì tới sàn, bao nhiêu cú đập
 * gặp tay chắn đang ở trên không (`blocked`), bao nhiêu cú tới sau một đường chuyền nhanh (`quick`) và trong số đó bao
 * nhiêu cú gặp tay chắn (`quickBlocked`).
 */
function watchAttacks(level: BotLevel, size: TeamSize, seed: number) {
  const world = createMatch([level, level], size, seed);
  let [hits, points, tips, spikes, seconds, blocked, quick, quickBlocked] = [0, 0, 0, 0, 0, 0, 0, 0];
  const touchedAt = [-Infinity, -Infinity];
  world.onHit = ({ kind }, { team }) => {
    hits++;
    const sinceSet = world.now - touchedAt[team];
    touchedAt[team] = world.now;
    if (kind === "tip") tips++;
    if (kind !== "spike") return;
    spikes++;
    seconds += world.flight!.paths[0].length * FIXED_STEP;
    const isBlocked = world.teams[1 - team].some(({ control }) => control.isJumping);
    if (isBlocked) blocked++;
    if (sinceSet >= QUICK_SET_SECONDS) return;
    quick++;
    if (isBlocked) quickBlocked++;
  };
  world.onPoint = () => points++;
  while (world.now < 3000 && world.phase !== "finished") world.tick();
  return { touches: hits / points, tips, spikes, flight: seconds / spikes, blocked, quick, quickBlocked };
}

/**
 * Trước khi Hell biết đọc đường bóng, người đập chọn chỗ sân đang trống: gặp tay chắn thì né sang góc hẹp, bóng phải đi
 * chậm mới qua được lưới, và hàng thủ Hell cứu được gần hết. Hai đội Hell khi đó đánh trung bình 19 chạm mỗi điểm ở đội
 * 4 người và 33 chạm ở đội 6 người. Ngưỡng dưới đây nằm giữa con số cũ và mức đo được hiện nay (khoảng 8 và 11 chạm).
 */
describe("cấp Hell dứt điểm", () => {
  it.each([[4, 12], [6, 20]] as const)("đội %i người: hai đội Hell đấu nhau, mỗi điểm trung bình dưới %i lần chạm", (size, limit) => {
    expect(watchAttacks("hell", size, size + 13).touches).toBeLessThan(limit);
  }, 120_000);

  it("cú đập của Hell cắm xuống sàn nhanh hơn hẳn cú đập của Khó, và Hell không bỏ nhỏ", () => {
    const [hell, hard] = (["hell", "hard"] as const).map((level) => watchAttacks(level, 4, 17));
    expect(hell.spikes).toBeGreaterThan(40);
    expect(hell.flight).toBeLessThan(hard.flight - 0.05);
    expect(hell.tips).toBe(0);
  }, 120_000);
});

/**
 * Đường chuyền thường bay hơn một giây, đủ cho hàng chắn dựng xong. Bài chuyền nhanh đưa bóng tới tay người đập sau
 * chừng 0,7 giây, hàng chắn không kịp nhảy lên. Chỉ làn đập gần chuyền hai mới nằm trong tầm của đường chuyền này, nên
 * đội càng ít người thì càng ít dịp dùng.
 */
describe("bài chuyền nhanh của cấp Hell", () => {
  it.each([[3, 16, 0.05], [4, 17, 0.08], [6, 19, 1 / 6]] as const)("đội %i người: có chuyền nhanh, và gần như không cú đập nào sau đó gặp tay chắn", (size, seed, share) => {
    const { spikes, quick, quickBlocked } = watchAttacks("hell", size, seed);
    expect(spikes).toBeGreaterThan(40);
    expect(quick / spikes).toBeGreaterThan(share);
    expect(quickBlocked / quick).toBeLessThan(0.1);
  }, 120_000);

  it("sân 2 người, và các cấp dưới Hell, không chơi bài này", () => {
    for (const { spikes, quick } of [watchAttacks("hell", 2, 15), watchAttacks("hard", 6, 19)]) {
      expect(spikes).toBeGreaterThan(40);
      expect(quick / spikes).toBeLessThan(0.03);
    }
  }, 120_000);
});

/**
 * Ở sân 2 người, cả hai cùng lùi sâu thì không ai kịp lên chắn: cấp nào cú đập cũng không gặp tay chắn và ăn điểm
 * khoảng 80%, riêng Hell biết đọc đường bóng thì tới 91%. Đội Hell vì vậy cử một người giữ lưới.
 */
describe("giữ lưới ở sân 2 người", () => {
  it("Hell: phần lớn cú đập của đối phương gặp tay chắn", () => {
    const { spikes, blocked } = watchAttacks("hell", 2, 15);
    expect(spikes).toBeGreaterThan(40);
    expect(blocked / spikes).toBeGreaterThan(0.6);
  }, 120_000);

  it("cấp Khó vẫn để cả hai lùi sâu, không ai lên chắn", () => {
    const { spikes, blocked } = watchAttacks("hard", 2, 15);
    expect(spikes).toBeGreaterThan(40);
    expect(blocked / spikes).toBeLessThan(0.05);
  }, 120_000);
});

/**
 * Một trận giữa hai cấp, chỉ xét những cú đập trong sân của đội `attack` không gặp tay chắn mà lúc bóng rời tay đập đã
 * có người bên kia đứng nguyên chỗ cũng với tới: có bao nhiêu cú như thế (`straight`), bao nhiêu cú bên kia chạm được
 * (`dug`) và bao nhiêu cú không ai vung tay (`idle`).
 */
function watchDigs(levels: readonly [BotLevel, BotLevel], attack: 0 | 1, size: TeamSize, seed: number) {
  const world = createMatch(levels, size, seed);
  let [straight, dug, idle] = [0, 0, 0];
  let open: { team: 0 | 1; flight: number } | null = null;
  const close = (isDug: boolean) => {
    if (!open) return;
    const { team, flight } = open;
    if (isDug) dug++;
    else if (!world.bots[team].bots.some(({ triedFlight }) => triedFlight === flight)) idle++;
    open = null;
  };
  world.onHit = ({ kind }, { team }) => {
    close(team === open?.team);
    const landing = world.flight?.landing?.point;
    if (kind !== "spike" || team !== attack || !landing || Math.abs(landing.x) > COURT.length / 2 || Math.abs(landing.z) > COURT.width / 2) return;
    const other = team === 0 ? 1 : 0;
    const defenders = world.teams[other];
    if (defenders.some(({ control }) => control.isJumping)) return;
    const path = world.getPath(other);
    const canReach = ({ control, motion: { placement } }: (typeof defenders)[number]) =>
      [PASS, HIGH_DIG].some((skill) => findReflex(control.tune(skill), path, world.now, placement, SETTER_SPOT));
    if (!defenders.some(canReach)) return;
    straight++;
    open = { team: other, flight: world.flight!.id };
  };
  world.onPoint = () => close(false);
  while (world.now < 3000 && world.phase !== "finished") world.tick();
  return { straight, dug, idle };
}

/** Mỗi trận chỉ có chừng mười cú đập đi qua tầm tay một người đứng yên, nên gộp ba cỡ đội cho đủ mẫu. Đội thứ hai là đội đập. */
async function poolDigs(levels: readonly [BotLevel, BotLevel]) {
  const sets = ([3, 4, 6] as const).map((size) => watchDigs(levels, 1, size, 21));
  const sum = (key: keyof (typeof sets)[number]) => sets.reduce((total, set) => total + set[key], 0);
  if (process.env.BOT_QUALITY_LOG) (await import("node:fs")).appendFileSync(process.env.BOT_QUALITY_LOG, `${levels[1]}->${levels[0]} ${JSON.stringify(sets)}\n`);
  return { straight: sum("straight"), dug: sum("dug"), idle: sum("idle") };
}

/**
 * Cú đập của Hell tới tầm tay người đỡ sau chừng 0,2 giây, sớm hơn lúc cả đội Khó nhận ra hướng bóng (0,22–0,28 giây).
 * Trước khi có cú đỡ phản xạ, bóng bay thẳng vào người mà đội Khó chỉ đỡ được chừng một phần mười, còn lại phần lớn là
 * đứng im không kịp vung tay. Cấp Vừa trước cú đập của cấp Khó cũng vậy: đứng im khoảng 80% số lần.
 */
describe("đỡ bằng phản xạ cú đập bay thẳng vào người", () => {
  it("cấp Khó đỡ được một phần đáng kể cú đập của Hell, và không còn đứng im nhìn bóng", async () => {
    const { straight, dug, idle } = await poolDigs(["hard", "hell"]);
    expect(straight).toBeGreaterThan(25);
    expect(dug / straight).toBeGreaterThan(0.2);
    expect(idle / straight).toBeLessThan(0.1);
  }, 120_000);

  it("cấp Vừa trước cú đập của cấp Khó: phần lớn số lần có đưa tay ra, nhưng vẫn có lúc bị bất ngờ đứng im", async () => {
    const { straight, idle } = await poolDigs(["normal", "hard"]);
    expect(straight).toBeGreaterThan(25);
    expect(idle / straight).toBeLessThan(0.55);
    expect(idle / straight).toBeGreaterThan(0.15);
  }, 120_000);

  it("hàng thủ Hell đỡ được phần lớn những cú đập như thế của chính đội Hell", async () => {
    const { straight, dug, idle } = watchDigs(["hell", "hell"], 1, 4, 21);
    if (process.env.BOT_QUALITY_LOG) (await import("node:fs")).appendFileSync(process.env.BOT_QUALITY_LOG, `hell->hell 4 21 ${JSON.stringify({ straight, dug, idle })}\n`);
    expect(straight).toBeGreaterThan(15);
    expect(dug / straight).toBeGreaterThan(0.5);
  }, 120_000);
});
