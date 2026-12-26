import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FORMATS, Scoreboard, type FormatId } from "@/features/match/match-rules";
import { createStats, type PlayerStats } from "@/features/match/match-stats";
import { seededRandom } from "@/lib/random";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { RecordOutcome } from "./account";
import { describeBreakdown, IDLE_NOTE, MatchReward } from "./match-reward";
import { countSets, getMatchXp, getMinSeconds, isFinishedMatch, isPlausibleStats, toSetScores, XP_RULES, type MatchReport, type SetScore } from "./match-xp";

/** Mốc so sánh: người chơi chạm bóng đúng một lần, vừa đủ để trận được tính điểm. */
const stats = (change: Partial<PlayerStats> = {}): PlayerStats => ({ ...createStats(), touches: 1, ...change });
const xp = (report: Partial<Pick<MatchReport, "mode" | "level" | "sets" | "stats">>) =>
  getMatchXp({ mode: "online", level: null, sets: [[15, 10]], stats: stats(), ...report });

describe("điểm kinh nghiệm của một trận", () => {
  it("trận càng nhiều set, set càng dài thì càng được nhiều", () => {
    const quick = xp({ sets: [[7, 3]] }).xp;
    const single = xp({ sets: [[15, 10]] }).xp;
    const full = xp({ sets: [[25, 20]] }).xp;
    const bestOf3 = xp({ sets: [[25, 20], [25, 20]] }).xp;
    const bestOf5 = xp({ sets: [[25, 20], [20, 25], [25, 20], [25, 20]] }).xp;
    expect([quick, single, full, bestOf3, bestOf5]).toEqual([21, 51, 91, 181, 361]);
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
    expect(xp({ stats: stats({ touches: 4, perfects: 2 }) }).xp - plain).toBe(3 * XP_RULES.touch + 2 * XP_RULES.perfect);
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
    const [easy, normal, hard, hell] = (["easy", "normal", "hard", "hell"] as const).map((level) => getMatchXp({ mode: "solo", level, ...played }).xp);
    expect(online).toBe(121);
    expect([easy, normal, hard]).toEqual([48, 72, 96]);
    // Thắng được máy cấp Hell thì đáng điểm như thắng một người thật.
    expect(hell).toBe(online);
  });

  it("cả trận không chạm bóng lần nào thì không có điểm, dù thắng hay thua; chạm một lần là được tính", () => {
    const idle = createStats();
    expect(XP_RULES.minTouches).toBe(1);
    expect(xp({ sets: [[0, 7]], stats: idle })).toMatchObject({ isIdle: true, isWin: false, xp: 0 });
    // Đồng đội máy gánh cả trận thì người đứng yên cũng không được gì.
    expect(xp({ sets: [[25, 20], [25, 20]], stats: idle })).toMatchObject({ isIdle: true, isWin: true, xp: 0 });
    expect(xp({ mode: "solo", level: "hard", sets: [[15, 10]], stats: idle }).xp).toBe(0);
    expect(xp({ sets: [[0, 7]], stats: stats() })).toMatchObject({ isIdle: false, xp: 7 });
    expect(xp({ sets: [[25, 20], [25, 20]], stats: stats() })).toMatchObject({ isIdle: false, xp: 181 });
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
    expect(describeBreakdown(xp({ mode: "solo", level: "normal", stats: stats({ kills: 3 }) }), "normal")).toBe("Độ dài trận 50 + thành tích 19, đấu với máy vừa ×60%");
    expect(describeBreakdown(xp({ sets: [[10, 15]] }), null)).toBe("Độ dài trận 50 + thành tích 1, đấu với người ×100%, thua ×50%");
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
  const files = readdirSync(folder).filter((name) => name.endsWith(".sql")).sort().map((name) => readFileSync(`${folder}/${name}`, "utf8"));
  /** Bản mới nhất của hàm `record_match`: migration sau thay nguyên hàm của migration trước. */
  const sql = files.join("\n").split(/create (?:or replace )?function public\.record_match\(/).at(-1)!.split("\n$$;")[0];
  /** Giá trị của hằng số `c_...` trong bản đó. */
  const read = (name: string) => {
    const values = [...sql.matchAll(new RegExp(`\\b${name} constant integer := (\\d+);`, "g"))].map(([, value]) => Number(value));
    expect(values, name).toHaveLength(1);
    return values[0];
  };

  it("có ít nhất một migration định nghĩa hàm, và bản mới nhất là một hàm trọn vẹn", () => {
    expect(files.join("\n")).toMatch(/create (?:or replace )?function public\.record_match\(/);
    expect(sql).toContain("returns jsonb");
    expect(sql).toContain("security definer");
    expect(sql.trimEnd().endsWith("end;")).toBe(true);
  });

  it("dùng đúng các hằng số của công thức phía ứng dụng", () => {
    const { perPoint, kill, ace, block, touch, perfect, fault, modePercent, lossPercent, minTouches, maxSetPoints, maxTouchesPerPoint, minSecondsPerPoint } = XP_RULES;
    expect({
      perPoint: read("c_per_point"), kill: read("c_kill"), ace: read("c_ace"), block: read("c_block"), touch: read("c_touch"),
      perfect: read("c_perfect"), fault: read("c_fault"), lossPercent: read("c_loss_percent"), minTouches: read("c_min_touches"), maxSetPoints: read("c_max_set_points"),
      maxTouchesPerPoint: read("c_max_touches_per_point"), minSecondsPerPoint: read("c_min_seconds_per_point"),
    }).toEqual({ perPoint, kill, ace, block, touch, perfect, fault, lossPercent, minTouches, maxSetPoints, maxTouchesPerPoint, minSecondsPerPoint });
    // Mọi hằng số của công thức đều đã được so, không sót cái nào mới thêm.
    expect(sql.match(/\bc_\w+ constant integer := /g)).toHaveLength(Object.keys(XP_RULES).length - 1 + Object.keys(modePercent).length);
    expect({
      online: read("c_online_percent"), hell: read("c_hell_percent"), hard: read("c_hard_percent"), normal: read("c_normal_percent"), easy: read("c_easy_percent"),
    }).toEqual(modePercent);
  });

  it("biết đúng các thể thức của game", () => {
    for (const [id, { points, setsToWin, decidingPoints }] of Object.entries(FORMATS)) {
      expect(sql).toContain(`when '${id}' then v_points := ${points}; v_sets_to_win := ${setsToWin}; v_deciding := ${decidingPoints};`);
    }
    expect(sql.match(/when '\w+' then v_points := /g)).toHaveLength(Object.keys(FORMATS).length);
  });
});

describe("phần điểm kinh nghiệm trong bảng kết quả", () => {
  const show = (outcome: RecordOutcome | "saving", played: PlayerStats = stats({ kills: 2 }), sets: SetScore[] = [[15, 10]]) => {
    const breakdown = getMatchXp({ mode: "solo", level: "normal", sets, stats: played });
    const html = renderToStaticMarkup(createElement(MatchReward, { reward: { id: "m", breakdown, level: "normal", stats: played, outcome }, onRetry: () => {} }));
    return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  };
  const saved = (xp: number): RecordOutcome => ({ status: "saved", xp, totalXp: 90 + xp, previousXp: 90, isNew: true });

  it("ghi được thì hiện điểm vừa nhận, cách tính và cấp mới nếu lên cấp", () => {
    const text = show(saved(37));
    expect(text).toContain("+37 điểm kinh nghiệm");
    expect(text).toContain("Lên cấp 2!");
    expect(text).toContain("Độ dài trận 50 + thành tích 13, đấu với máy vừa ×60%");
    expect(show(saved(5))).not.toContain("Lên cấp");
  });

  it("không chạm bóng lần nào thì báo rõ là trận không có điểm, thay cho dòng +0", () => {
    const text = show(saved(0), createStats(), [[0, 7]]);
    expect(text).toContain(IDLE_NOTE);
    expect(text).not.toContain("+0");
    expect(text).not.toContain("Độ dài trận");
    // Khách cũng thấy đúng lý do, không phải lời mời đăng nhập để nhận 0 điểm.
    const guest = show({ status: "guest" }, createStats(), [[0, 7]]);
    expect(guest).toContain(IDLE_NOTE);
    expect(guest).not.toContain("Đăng nhập");
  });

  it("máy chủ còn dùng luật cũ và vẫn cấp điểm thì hiện đúng số máy chủ đã cộng", () => {
    const text = show(saved(4), createStats(), [[0, 7]]);
    expect(text).toContain("+4 điểm kinh nghiệm");
    expect(text).not.toContain(IDLE_NOTE);
  });

  it("khách thấy trận đáng bao nhiêu điểm và lời mời đăng nhập; máy chủ từ chối hay lỗi mạng thì có lời báo riêng", () => {
    expect(show({ status: "guest" })).toMatch(/Trận này đáng 37 điểm kinh nghiệm .* Đăng nhập hoặc tạo tài khoản/);
    expect(show({ status: "rejected", reason: "too_soon" })).toContain("kết thúc quá sát trận trước");
    expect(show({ status: "rejected", reason: "invalid" })).toContain("Máy chủ không nhận kết quả");
    expect(show({ status: "failed" })).toMatch(/Chưa ghi được 37 điểm kinh nghiệm của trận này\. Thử lại/);
    expect(show("saving")).toContain("Đang ghi điểm kinh nghiệm");
  });
});
