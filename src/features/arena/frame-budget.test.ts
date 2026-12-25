import { describe, expect, it } from "vitest";
import { createAutoQuality, createFrameCap, type AutoQuality } from "./frame-budget";

const STEPS = 6;
const FAST = 1000 / 60;
type Change = { at: number; step: number };

/**
 * Đồng hồ giả: máy vẽ mỗi khung hình mất `getFrameMs(bậc, giây)` ms. Trả về các lần đổi bậc kèm thời điểm (giây).
 */
function play(auto: AutoQuality, seconds: number, getFrameMs: (step: number, time: number) => number, startAt = 0) {
  const changes: Change[] = [];
  let time = startAt * 1000;
  while (time < (startAt + seconds) * 1000) {
    const ms = getFrameMs(auto.step, time / 1000);
    time += ms;
    const before = auto.step;
    if (auto.sample(ms) !== before) changes.push({ at: time / 1000, step: auto.step });
  }
  return changes;
}
const steps = (changes: Change[]) => changes.map(({ step }) => step);

describe("chế độ đồ hoạ tự động", () => {
  it("máy giữ được 60 khung hình/giây thì ở nguyên bậc cao nhất, màn hình 120 Hz cũng vậy", () => {
    for (const frameMs of [FAST, 1000 / 120, 1000 / 144]) {
      const auto = createAutoQuality({ stepCount: STEPS });
      expect(play(auto, 300, () => frameMs)).toEqual([]);
      expect(auto.step).toBe(0);
    }
  });

  it("chậm kéo dài thì hạ từng bậc một, mỗi lần đều chờ đo lại, và dừng ở bậc đầu tiên chạy êm", () => {
    const auto = createAutoQuality({ stepCount: STEPS });
    // Mỗi bậc nhẹ hơn 6 ms: bậc 3 là bậc đầu tiên xuống dưới 16,7 ms.
    const changes = play(auto, 30, (step) => 34 - step * 6);
    expect(steps(changes)).toEqual([1, 2, 3]);
    const gaps = changes.map(({ at }, i) => at - (changes[i - 1]?.at ?? 0));
    // Chờ ổn định 1,5 giây rồi ba đợt đo 1 giây; lần đầu còn chờ thêm 3 giây vẽ đều.
    expect(gaps[0]).toBeGreaterThan(7.4);
    for (const gap of gaps) expect(gap).toBeGreaterThan(4.4);
    expect(changes.at(-1)!.at).toBeLessThan(19);
    expect(auto.step).toBe(3);
  });

  it("cảnh vừa dựng còn khựng vì tải dữ liệu và biên dịch shader, rồi chạy 120 khung hình/giây: không hạ bậc", () => {
    const smooth = 1000 / 120;
    // Sáu giây đầu cứ ba khung hình lại có một khung hình dài 50–200 ms.
    const loading = (frame: number) => (frame % 3 === 0 ? 50 + ((frame * 37) % 151) : smooth);
    let frame = 0;
    const auto = createAutoQuality({ stepCount: STEPS });
    expect(play(auto, 66, (_step, time) => (time < 6 ? loading(frame++) : smooth))).toEqual([]);

    // Mấy giây đầu khung hình nào cũng chậm (mã chưa kịp tối ưu) rồi mới nhanh.
    const cold = createAutoQuality({ stepCount: STEPS });
    expect(play(cold, 66, (_step, time) => (time < 6 ? 30 : smooth))).toEqual([]);
  });

  it("đang chơi mà thỉnh thoảng khựng một khung hình thì không hạ bậc, dù khựng đều đặn suốt mười phút", () => {
    const auto = createAutoQuality({ stepCount: STEPS });
    let frame = 0;
    // Cứ 12 khung hình có một khung hình 80 ms: tính trung bình chỉ còn 46 khung hình/giây, nhưng máy vẫn vẽ kịp 60.
    expect(play(auto, 600, () => (frame++ % 12 === 7 ? 80 : FAST))).toEqual([]);
  });

  it("máy chậm thật thì vẫn hạ bậc sau vài giây đầu, kể cả khi nó vừa chậm vừa khựng liên tục", () => {
    const steady = createAutoQuality({ stepCount: STEPS });
    const changes = play(steady, 40, (step) => (step < 2 ? 26 : FAST));
    expect(steps(changes)).toEqual([1, 2]);
    expect(changes[0].at).toBeLessThan(9);

    // Không lúc nào vẽ đều: hết hạn chờ thì vẫn xét, và các khung hình khựng không che mất nhịp chậm.
    const rough = createAutoQuality({ stepCount: STEPS });
    let frame = 0;
    const jerky = play(rough, 40, (step) => (frame++ % 10 === 0 ? 140 : step < 2 ? 26 : FAST));
    expect(steps(jerky)).toEqual([1, 2]);
    expect(jerky[0].at).toBeGreaterThan(15);
    expect(jerky[0].at).toBeLessThan(21);
  });

  it("một lần khựng, một giây chậm lẻ loi hay lúc đổi tab không làm đổi bậc", () => {
    const auto = createAutoQuality({ stepCount: STEPS });
    const hiccups = play(auto, 120, (_step, time) => {
      const second = Math.floor(time);
      if (second % 10 === 5) return 30; // cứ 10 giây có một giây chậm
      if (second % 7 === 3 && time - second < 0.02) return 180; // thỉnh thoảng khựng một khung hình
      if (second === 60 && time - second < 0.02) return 45_000; // rời tab 45 giây
      return FAST;
    });
    expect(hiccups).toEqual([]);
  });

  it("máy quá chậm, khung hình nào cũng lâu hơn một phần tư giây, vẫn được hạ bậc", () => {
    const auto = createAutoQuality({ stepCount: STEPS });
    play(auto, 30, (step) => (step < 2 ? 400 : FAST));
    expect(auto.step).toBe(2);
  });

  it("máy nhẹ tải trở lại thì lên từng bậc, mỗi bậc sau ít nhất 30 giây êm", () => {
    const auto = createAutoQuality({ stepCount: STEPS });
    const settled = play(auto, 20, (step) => 34 - step * 6).at(-1)!;
    expect(settled.step).toBe(3);
    const changes = play(auto, 200, () => FAST, 20);
    expect(steps(changes)).toEqual([2, 1, 0]);
    const times = [settled.at, ...changes.map(({ at }) => at)];
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeGreaterThan(30);
    expect(play(auto, 300, () => FAST, 220)).toEqual([]);
  });

  it("bậc trên không kham nổi thì mỗi lần thử lại cách nhau gấp đôi, không nhấp nhô qua lại", () => {
    const auto = createAutoQuality({ stepCount: STEPS });
    // Bậc 0 và 1 quá nặng, từ bậc 2 trở đi chạy êm.
    const machine = (step: number) => (step < 2 ? 24 : FAST);
    const changes = play(auto, 3600, machine);
    expect(auto.step).toBe(2);
    const attempts = changes.filter(({ step }) => step === 1).map(({ at }) => at);
    // Hai lần đầu là lúc hạ từ bậc 0; các lần sau là thử lên rồi phải quay lại.
    const waits = attempts.slice(1).map((at, i) => at - attempts[i]);
    expect(waits.length).toBeGreaterThanOrEqual(6);
    // 30 giây, rồi gấp đôi dần tới trần 10 phút; cộng thêm vài giây đo để nhận ra lần thử hỏng.
    waits.forEach((wait, i) => {
      const expected = Math.min(600, 30 * 2 ** i);
      expect(wait).toBeGreaterThan(expected);
      expect(wait).toBeLessThan(expected + 12);
    });
    // Cả giờ chơi chỉ có chưa tới một phút nằm ở bậc quá nặng.
    let heavy = 0;
    changes.forEach(({ at, step }, i) => {
      if (step < 2) heavy += (changes[i + 1]?.at ?? 3600) - at;
    });
    expect(heavy).toBeLessThan(60);
    expect(changes.length).toBeLessThanOrEqual(22);
  });

  it("tải nặng cứ cách quãng lại tới: mỗi lần lên bậc rồi phải quay lại đều là thử hỏng, nên đổi bậc thưa dần chứ không lặp mãi", () => {
    const loads: ((step: number, time: number) => number)[] = [
      // Sáu giây nặng cứ mỗi 45 giây: tải nặng tới sau khi lên bậc được hơn 10 giây.
      (step, time) => (step === 0 && time % 45 < 6 ? 24 : FAST),
      (step, time) => (step <= 1 && time % 20 < 5 ? 24 : FAST),
    ];
    for (const load of loads) {
      const changes = play(createAutoQuality({ stepCount: STEPS }), 1800, load);
      const perTenMinutes = [0, 1, 2].map((part) => changes.filter(({ at }) => Math.floor(at / 600) === part).length);
      expect(perTenMinutes[0]).toBeLessThanOrEqual(10);
      expect(perTenMinutes[1]).toBeLessThanOrEqual(2);
      expect(perTenMinutes[2]).toBeLessThanOrEqual(2);
    }
  });

  it("lên bậc thành công thì lần thử sau không bị phạt chờ lâu", () => {
    const auto = createAutoQuality({ stepCount: STEPS, step: 3 });
    const changes = play(auto, 120, () => FAST);
    expect(steps(changes)).toEqual([2, 1, 0]);
    expect(changes[2].at - changes[1].at).toBeLessThan(35);
  });

  it("màn hình tự giới hạn dưới 60 Hz: hạ bậc không nhanh hơn nên trả lại bậc cao nhất và ở yên đó", () => {
    for (const frameMs of [1000 / 30, 1000 / 50, 1000 / 48]) {
      const auto = createAutoQuality({ stepCount: STEPS });
      const changes = play(auto, 600, () => frameMs);
      expect(steps(changes)).toEqual([1, 2, 3, 4, 5, 0]);
      expect(changes.at(-1)!.at).toBeLessThan(35);
      expect(auto.step).toBe(0);
      expect(auto.budgetMs).toBeCloseTo(frameMs, 3);
    }
  });

  it("mức cho phép đã học ở cảnh trước được dùng lại: màn hình 50 Hz không phải hạ hết bậc lần nữa", () => {
    const first = createAutoQuality({ stepCount: STEPS });
    play(first, 60, () => 20);
    expect(first.budgetMs).toBeCloseTo(20, 3);

    const next = createAutoQuality({ stepCount: STEPS, budgetMs: first.budgetMs });
    expect(play(next, 300, () => 20)).toEqual([]);
    // Mức cho phép không bao giờ gắt hơn 60 khung hình/giây, dù được giao số nhỏ hơn.
    expect(createAutoQuality({ stepCount: STEPS, budgetMs: 5 }).budgetMs).toBeCloseTo(FAST, 6);
  });

  it("máy yếu tới mức bậc thấp nhất vẫn dưới 60: dừng ở bậc giữ được nhịp tốt nhất của máy", () => {
    const auto = createAutoQuality({ stepCount: STEPS });
    // Bậc cuối 24 ms, mỗi bậc lên thêm 4 ms.
    const changes = play(auto, 1800, (step) => 44 - step * 4);
    expect(steps(changes.slice(0, 5))).toEqual([1, 2, 3, 4, 5]);
    expect(auto.budgetMs).toBeCloseTo(24, 3);
    // Bậc 4 (28 ms) chậm hơn mức của máy quá 15 % nên mọi lần thử lên đều bị trả về.
    expect(auto.step).toBe(5);
    expect(changes.length).toBeLessThanOrEqual(5 + 2 * 7);
  });

  it("mức cho phép đã nới được siết lại khi máy chạy nhanh hơn, nhưng không đòi hơn 60 khung hình/giây", () => {
    const auto = createAutoQuality({ stepCount: STEPS });
    play(auto, 40, () => 1000 / 30);
    expect(auto.budgetMs).toBeCloseTo(1000 / 30, 3);
    play(auto, 10, () => 1000 / 120);
    expect(auto.budgetMs).toBeCloseTo(FAST, 6);
    // Giờ 30 khung hình/giây lại là chậm.
    expect(steps(play(auto, 7, () => 1000 / 30))).toEqual([1]);
  });

  it("cùng một dãy khung hình thì luôn cho cùng một dãy bậc", () => {
    const noisy = (step: number, time: number) => (step < 2 ? 22 : 15) + 6 * Math.sin(time * 1.7) + (Math.floor(time * 13) % 5);
    const [first, second] = [0, 1].map(() => play(createAutoQuality({ stepCount: STEPS }), 900, noisy));
    expect(first.length).toBeGreaterThan(0);
    expect(second).toEqual(first);
  });

  it("nhịp cần giữ là 30 khung hình/giây: máy vẽ đều 33 ms thì ở nguyên bậc cao nhất, chậm hơn hẳn thì mới hạ", () => {
    const SLOW = 1000 / 30;
    const steady = createAutoQuality({ stepCount: STEPS, targetFps: 30 });
    expect(steady.budgetMs).toBeCloseTo(SLOW, 6);
    expect(play(steady, 300, () => SLOW)).toEqual([]);
    expect(steady.budgetMs).toBeCloseTo(SLOW, 3);
    // Cùng nhịp đó mà không khai nhịp cần giữ thì bị coi là chậm so với 60 khung hình/giây.
    expect(steps(play(createAutoQuality({ stepCount: STEPS }), 20, () => SLOW)).length).toBeGreaterThan(0);

    // Máy chỉ đạt 30 khung hình/giây từ bậc 3: hạ tới đó rồi dừng (chưa tới lúc thử lên lại).
    const weak = createAutoQuality({ stepCount: STEPS, targetFps: 30 });
    expect(steps(play(weak, 40, (step) => (step >= 3 ? SLOW : 48)))).toEqual([1, 2, 3]);
    // Máy chạy nhanh hơn nhịp cần giữ thì mức cho phép vẫn không gắt hơn nhịp đó.
    const quick = createAutoQuality({ stepCount: STEPS, targetFps: 30, budgetMs: 5 });
    play(quick, 30, () => FAST);
    expect(quick.budgetMs).toBeCloseTo(SLOW, 6);
  });

  it("bắt đầu từ bậc được giao và không ra ngoài khoảng bậc", () => {
    expect(createAutoQuality({ stepCount: STEPS, step: 4 }).step).toBe(4);
    expect(createAutoQuality({ stepCount: STEPS, step: 99 }).step).toBe(STEPS - 1);
    expect(createAutoQuality({ stepCount: STEPS, step: -3 }).step).toBe(0);
    const only = createAutoQuality({ stepCount: 1 });
    expect(play(only, 60, () => 40)).toEqual([]);
  });
});

describe("trần khung hình", () => {
  /** Số khung hình được vẽ trong `seconds` giây trên màn hình `hz`, đồng hồ lệch tối đa `jitter` ms. */
  const count = (hz: number, seconds: number, jitter = 0) => {
    const cap = createFrameCap(60);
    let drawn = 0;
    const times: number[] = [];
    for (let i = 0; i < hz * seconds; i++) {
      const now = (i * 1000) / hz + jitter * Math.sin(i * 12.9898);
      if (!cap.shouldRun(now)) continue;
      drawn++;
      times.push(now);
    }
    return { drawn, times };
  };

  it("màn hình 60 Hz không mất khung hình nào dù đồng hồ lệch", () => {
    expect(count(60, 10).drawn).toBe(600);
    expect(count(60, 10, 1.5).drawn).toBe(600);
    expect(count(50, 10, 1).drawn).toBe(500);
    expect(count(30, 10).drawn).toBe(300);
  });

  it("màn hình nhanh hơn thì trung bình vẫn 60 khung hình/giây, không có khoảng trống dài", () => {
    for (const hz of [90, 120, 144, 165, 240]) {
      const { drawn, times } = count(hz, 10, 0.5);
      expect(drawn).toBeGreaterThanOrEqual(595);
      expect(drawn).toBeLessThanOrEqual(605);
      const gaps = times.slice(1).map((time, i) => time - times[i]);
      expect(Math.max(...gaps)).toBeLessThan(1000 / 60 + 1000 / hz + 1);
    }
  });

  it("quay lại sau khi rời tab thì bắt nhịp lại, không vẽ dồn", () => {
    const cap = createFrameCap(60);
    for (let i = 0; i < 120; i++) cap.shouldRun((i * 1000) / 120);
    const resume = 60_000;
    const drawn = Array.from({ length: 12 }, (_, i) => cap.shouldRun(resume + (i * 1000) / 120));
    expect(drawn).toEqual([true, false, true, false, true, false, true, false, true, false, true, false]);
  });
});
