import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FORMATS, Scoreboard, type FormatId } from "@/features/match/match-rules";
import { createStats, type PlayerStats } from "@/features/match/match-stats";
import { seededRandom } from "@/lib/random";
import { describeBreakdown } from "./match-reward";
import { countSets, getMatchXp, getMinSeconds, isFinishedMatch, isPlausibleStats, toSetScores, XP_RULES, type MatchReport, type SetScore } from "./match-xp";

const stats = (change: Partial<PlayerStats> = {}): PlayerStats => ({ ...createStats(), ...change });
const xp = (report: Partial<Pick<MatchReport, "mode" | "level" | "sets" | "stats">>) =>
  getMatchXp({ mode: "online", level: null, sets: [[15, 10]], stats: stats(), ...report });

describe("điểm kinh nghiệm của một trận", () => {
  it("trận càng nhiều set, set càng dài thì càng được nhiều", () => {
    const quick = xp({ sets: [[7, 3]] }).xp;
    const single = xp({ sets: [[15, 10]] }).xp;
    const full = xp({ sets: [[25, 20]] }).xp;
    const bestOf3 = xp({ sets: [[25, 20], [25, 20]] }).xp;
    const bestOf5 = xp({ sets: [[25, 20], [20, 25], [25, 20], [25, 20]] }).xp;
    expect([quick, single, full, bestOf3, bestOf5]).toEqual([20, 50, 90, 180, 360]);
    // Set giằng co kéo dài cũng được thêm.
    expect(xp({ sets: [[27, 25]] }).xp).toBeGreaterThan(full);
  });

  it("thua thì chỉ nhận một nửa số điểm của một trận thắng y hệt", () => {
    const played = stats({ touches: 20, perfects: 5, kills: 4, aces: 1 });
    const win = xp({ sets: [[25, 20], [25, 23]], stats: played });
    const loss = xp({ sets: [[20, 25], [23, 25]], stats: played });
    expect(win).toMatchObject({ isWin: true, resultPercent: 100 });
    expect(loss).toMatchObject({ isWin: false, resultPercent: 50 });
    expect(loss.base + loss.performance).toBe(win.base + win.performance);
    expect(win.xp).toBe(245);
    // Điểm lẻ thì làm tròn xuống.
    expect(loss.xp).toBe(122);
  });

  it("thành tích của người chơi cộng thêm điểm: ghi điểm, phát ăn điểm, chắn ăn điểm, chạm bóng, nhịp hoàn hảo; lỗi thì bị trừ", () => {
    const plain = xp({}).xp;
    expect(xp({ stats: stats({ kills: 1 }) }).xp - plain).toBe(XP_RULES.kill);
    expect(xp({ stats: stats({ aces: 1 }) }).xp - plain).toBe(XP_RULES.ace);
    expect(xp({ stats: stats({ blocks: 1 }) }).xp - plain).toBe(XP_RULES.block);
    expect(xp({ stats: stats({ touches: 3, perfects: 2 }) }).xp - plain).toBe(3 * XP_RULES.touch + 2 * XP_RULES.perfect);
    expect(xp({ stats: stats({ kills: 2, faults: 1 }) }).xp - plain).toBe(2 * XP_RULES.kill - XP_RULES.fault);
    expect(XP_RULES.ace).toBeGreaterThan(XP_RULES.block);
    expect(XP_RULES.block).toBeGreaterThan(XP_RULES.kill);
  });

  it("phần thành tích không âm và không vượt quá phần điểm theo độ dài trận", () => {
    const clumsy = xp({ stats: stats({ faults: 9 }) });
    expect(clumsy).toMatchObject({ base: 50, performance: 0, xp: 50 });
    const star = xp({ stats: stats({ kills: 12, aces: 3, touches: 60, perfects: 40 }) });
    expect(star).toMatchObject({ base: 50, performance: 50, xp: 100 });
  });

  it("đấu với người được trọn điểm, đấu với máy thì theo độ khó", () => {
    const played = { sets: [[25, 20]] as SetScore[], stats: stats({ kills: 5 }) };
    const online = getMatchXp({ mode: "online", level: null, ...played }).xp;
    const [easy, normal, hard] = (["easy", "normal", "hard"] as const).map((level) => getMatchXp({ mode: "solo", level, ...played }).xp);
    expect(online).toBe(120);
    expect([easy, normal, hard]).toEqual([48, 72, 96]);
  });

  it("điểm luôn là số nguyên không âm, với mọi trận hợp lệ", () => {
    const random = seededRandom(3);
    for (let i = 0; i < 300; i++) {
      const sets: SetScore[] = [[25, Math.floor(random() * 24)], [Math.floor(random() * 24), 25], [15, Math.floor(random() * 14)]];
      const played = stats({ touches: Math.floor(random() * 90), kills: Math.floor(random() * 20), faults: Math.floor(random() * 20) });
      const { xp: earned } = getMatchXp({ mode: random() < 0.5 ? "online" : "solo", level: "normal", sets, stats: played });
      expect(Number.isInteger(earned)).toBe(true);
      expect(earned).toBeGreaterThanOrEqual(0);
    }
  });

  it("giải thích cách ra con số thành một dòng", () => {
    expect(describeBreakdown(xp({ mode: "solo", level: "normal", stats: stats({ kills: 3 }) }), "normal")).toBe("Độ dài trận 50 + thành tích 18, đấu với máy vừa ×60%");
    expect(describeBreakdown(xp({ sets: [[10, 15]] }), null)).toBe("Độ dài trận 50 + thành tích 0, đấu với người ×100%, thua ×50%");
  });
});

describe("kiểm một bản ghi trận trước khi gửi", () => {
  it("tỉ số phải là một trận đã đánh xong theo đúng thể thức", () => {
    expect(isFinishedMatch("quick", [[7, 5]])).toBe(true);
    expect(isFinishedMatch("quick", [[9, 7]])).toBe(true);
    expect(isFinishedMatch("single", [[13, 15]])).toBe(true);
    expect(isFinishedMatch("bestOf3", [[25, 20], [18, 25], [15, 11]])).toBe(true);
    expect(isFinishedMatch("bestOf5", [[25, 20], [25, 20], [25, 20]])).toBe(true);
    expect(isFinishedMatch("bestOf5", [[25, 20], [20, 25], [25, 20], [20, 25], [17, 15]])).toBe(true);

    // Chưa đủ điểm, không hơn hai điểm, hoặc đã quá mốc mà hơn nhiều hơn hai điểm.
    expect(isFinishedMatch("quick", [[6, 4]])).toBe(false);
    expect(isFinishedMatch("quick", [[7, 6]])).toBe(false);
    expect(isFinishedMatch("quick", [[10, 7]])).toBe(false);
    // Thiếu set, thừa set, hoặc set quyết định không đánh tới 15.
    expect(isFinishedMatch("bestOf3", [[25, 20]])).toBe(false);
    expect(isFinishedMatch("bestOf3", [[25, 20], [25, 20], [25, 20]])).toBe(false);
    expect(isFinishedMatch("bestOf3", [[25, 20], [18, 25], [25, 11]])).toBe(false);
    expect(isFinishedMatch("quick", [])).toBe(false);
    // Điểm lẻ, điểm âm, set dài tới mức không thể có.
    expect(isFinishedMatch("quick", [[7.5, 5]])).toBe(false);
    expect(isFinishedMatch("quick", [[7, -1]])).toBe(false);
    expect(isFinishedMatch("quick", [[101, 99]])).toBe(false);
  });

  it("mọi trận do bảng điểm của game sinh ra đều hợp lệ", () => {
    const random = seededRandom(11);
    for (const format of Object.keys(FORMATS) as FormatId[]) {
      for (let i = 0; i < 40; i++) {
        const board = new Scoreboard(FORMATS[format]);
        while (board.score.winner === null) if (board.award(random() < 0.5 ? 0 : 1).isSetOver && board.score.winner === null) board.startNextSet();
        for (const home of [0, 1] as const) {
          const sets = toSetScores(board.score.history, home);
          expect(isFinishedMatch(format, sets)).toBe(true);
          expect(countSets(sets)[0] > countSets(sets)[1]).toBe(board.score.winner === home);
        }
      }
    }
  });

  it("điểm các set được lật theo đội của người chơi", () => {
    expect(toSetScores([[25, 20], [18, 25]], 0)).toEqual([[25, 20], [18, 25]]);
    expect(toSetScores([[25, 20], [18, 25]], 1)).toEqual([[20, 25], [25, 18]]);
  });

  it("thành tích phải khớp nổi với tỉ số", () => {
    const sets: SetScore[] = [[15, 10]];
    expect(isPlausibleStats({ sets, stats: stats({ touches: 40, perfects: 40, kills: 10, aces: 3, blocks: 2, faults: 10 }) })).toBe(true);
    // Ghi nhiều điểm hơn cả đội, lỗi nhiều hơn số điểm đối phương có, chạm bóng nhiều tới vô lý.
    expect(isPlausibleStats({ sets, stats: stats({ kills: 14, aces: 2 }) })).toBe(false);
    expect(isPlausibleStats({ sets, stats: stats({ faults: 11 }) })).toBe(false);
    expect(isPlausibleStats({ sets, stats: stats({ touches: 25 * XP_RULES.maxTouchesPerPoint + 1 }) })).toBe(false);
    expect(isPlausibleStats({ sets, stats: stats({ touches: 3, perfects: 4 }) })).toBe(false);
    expect(isPlausibleStats({ sets, stats: stats({ kills: -1 }) })).toBe(false);
    expect(isPlausibleStats({ sets, stats: stats({ kills: 1.5 }) })).toBe(false);
  });

  it("trận càng dài thì càng phải cách trận trước lâu", () => {
    expect(getMinSeconds([[7, 5]])).toBe(12 * XP_RULES.minSecondsPerPoint);
    expect(getMinSeconds([[25, 20], [25, 20]])).toBe(90 * XP_RULES.minSecondsPerPoint);
  });
});

describe("hàm cấp điểm trên máy chủ", () => {
  const folder = `${process.cwd()}/supabase/migrations`;
  const sql = readdirSync(folder).filter((name) => name.endsWith(".sql")).sort().map((name) => readFileSync(`${folder}/${name}`, "utf8")).join("\n");
  /** Giá trị cuối cùng được gán cho hằng số `c_...` trong các file migration. */
  const read = (name: string) => {
    const values = [...sql.matchAll(new RegExp(`\\b${name} constant integer := (\\d+);`, "g"))].map(([, value]) => Number(value));
    expect(values.length, name).toBeGreaterThan(0);
    return values.at(-1);
  };

  it("dùng đúng các hằng số của công thức phía ứng dụng", () => {
    const { perPoint, kill, ace, block, touch, perfect, fault, modePercent, lossPercent, maxSetPoints, maxTouchesPerPoint, minSecondsPerPoint } = XP_RULES;
    expect({
      perPoint: read("c_per_point"), kill: read("c_kill"), ace: read("c_ace"), block: read("c_block"), touch: read("c_touch"),
      perfect: read("c_perfect"), fault: read("c_fault"), lossPercent: read("c_loss_percent"), maxSetPoints: read("c_max_set_points"),
      maxTouchesPerPoint: read("c_max_touches_per_point"), minSecondsPerPoint: read("c_min_seconds_per_point"),
    }).toEqual({ perPoint, kill, ace, block, touch, perfect, fault, lossPercent, maxSetPoints, maxTouchesPerPoint, minSecondsPerPoint });
    expect({ online: read("c_online_percent"), hard: read("c_hard_percent"), normal: read("c_normal_percent"), easy: read("c_easy_percent") }).toEqual(modePercent);
  });

  it("biết đúng các thể thức của game", () => {
    for (const [id, { points, setsToWin, decidingPoints }] of Object.entries(FORMATS)) {
      expect(sql).toContain(`when '${id}' then v_points := ${points}; v_sets_to_win := ${setsToWin}; v_deciding := ${decidingPoints};`);
    }
    expect(sql.match(/when '\w+' then v_points := /g)).toHaveLength(Object.keys(FORMATS).length);
  });
});
