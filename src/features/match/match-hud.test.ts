import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BALL_MARK_RADIUS } from "@/features/ball/ball-simulation";
import { AVERAGE_ATTRIBUTES } from "@/features/gameplay/attributes";
import { readBallMark, type MarkFacing } from "@/features/gameplay/ball-mark";
import { AWAY_KIT, DEFAULT_LOOKS, getColorDistance, HOME_KIT, KIT_COLORS } from "@/features/player/look";
import { seededRandom } from "@/lib/random";
import { getWornKits, type Match, type MatchHud as Hud } from "./create-match";
import { buildLineup } from "./lineup";
import { MatchHud } from "./match-hud";
import { MatchResult } from "./match-result";
import { FORMATS } from "./match-rules";
import { MatchWorld } from "./match-world";

/** Bảng điểm của một trận vừa bắt đầu, có người chơi ở đội nhà. */
function createHud(change: Partial<Hud> = {}, isServer = false): Hud {
  const world = new MatchWorld({
    format: FORMATS.quick, seed: 5, levels: ["normal", "normal"], firstServer: 1,
    lineups: [buildLineup(3, seededRandom(1), { number: 10, role: "outside", attributes: AVERAGE_ATTRIBUTES, look: DEFAULT_LOOKS.male }), buildLineup(3, seededRandom(2))],
  });
  return {
    phase: "setup", home: 0, score: world.scoreboard.score, jerseys: [HOME_KIT.jersey, AWAY_KIT.jersey], matchPoint: null, lastPoint: null, server: { team: 1, number: 7 }, serveRemaining: null,
    ballMark: null, markFacing: { x: -1, z: 0 }, human: { isServer, isCalled: false, play: world.human!.control.getState() }, feedback: null, ...change,
  };
}

const render = (hud: Hud, canPause?: boolean) =>
  renderToStaticMarkup(createElement(MatchHud, {
    match: { subscribe: () => () => {}, getHud: () => hud } as unknown as Match, names: ["Đội mình", "Đội máy"], hasSets: false, toolbar: null, canPause,
  }));
/** Chữ nằm trong vùng thông báo mà trình đọc màn hình tự đọc lên. */
const getStatus = (html: string) => /<p role="status"[^>]*>(.*?)<\/p>/.exec(html)?.[1] ?? null;

describe("soi vệt bóng sát vạch", () => {
  const EDGE = 9;
  const getPanel = (html: string) => /<figure role="status".*?<\/figure>/.exec(html)?.[0] ?? null;
  const getCircle = (panel: string) => /<circle cx="([^"]+)" cy="([^"]+)" r="([^"]+)"/.exec(panel)!.slice(1).map(Number);

  it("bóng rơi sát vạch thì hiện hình vệt bóng nhìn từ trên xuống, đúng cỡ, kèm kết luận trong hay ngoài", () => {
    const inside = getPanel(render(createHud({ phase: "point", ballMark: readBallMark({ x: -EDGE - 0.05, z: 2 }, 3) })))!;
    expect(inside).toContain("Trong sân: vệt bóng chạm vạch");
    expect(getCircle(inside)).toEqual([-EDGE - 0.05, 2, BALL_MARK_RADIUS]);
    const outside = getPanel(render(createHud({ phase: "point", ballMark: readBallMark({ x: -EDGE - 0.19, z: 2 }, 3) })))!;
    expect(outside).toContain("Ngoài sân: vệt bóng cách vạch 12 cm");
    // Hai kết luận hai màu khác nhau, và vạch sân rộng đúng 5 cm so với vệt.
    const getColor = (panel: string) => /stroke="(#[0-9a-f]{6})"/.exec(panel)![1];
    expect(getColor(inside)).not.toBe(getColor(outside));
    expect(inside).toContain(`<rect x="${-EDGE + 0.05}"`);
  });

  it("bóng rơi hẳn trong sân, xa vạch, hoặc chưa có bóng nào rơi thì không hiện khung", () => {
    expect(getPanel(render(createHud({ phase: "point", ballMark: readBallMark({ x: -5, z: 1 }, 3) })))).toBeNull();
    expect(getPanel(render(createHud()))).toBeNull();
  });

  it("bóng ra ngoài thì xa vạch tới đâu cũng báo vệt bóng; xa quá thì chỉ có lời, không cần hình soi", () => {
    const far = getPanel(render(createHud({ phase: "point", ballMark: readBallMark({ x: -EDGE - 2, z: 1 }, 3) })))!;
    expect(far).toContain("Vệt bóng");
    expect(far).toContain("Ngoài sân: vệt bóng cách vạch 1,9 m");
    expect(far).not.toContain("<svg");
    const near = getPanel(render(createHud({ phase: "point", ballMark: readBallMark({ x: -EDGE - 0.4, z: 1 }, 3) })))!;
    expect(near).toContain("Ngoài sân: vệt bóng cách vạch 33 cm");
    expect(near).toContain("<svg");
  });

  describe("đội mình mất điểm vì lỗi của mình", () => {
    const out = readBallMark({ x: -EDGE - 0.19, z: 2 }, 3);
    const lost = (change: Partial<NonNullable<Hud["lastPoint"]>> = {}) =>
      ({ winner: 1, reason: "out", scorer: null, culprit: { number: 7, name: "Huy", isYou: false }, isSetOver: false, ...change }) as NonNullable<Hud["lastPoint"]>;
    const show = (change: Partial<Hud>) => getPanel(render(createHud({ phase: "point", ballMark: out, ...change })));

    it("khung báo \"Bóng lỗi\" và ai lỗi thay cho \"Vệt bóng\"; vệt chỉ còn là dòng chú thích", () => {
      const panel = show({ lastPoint: lost() })!;
      expect(panel).toContain("Bóng lỗi");
      expect(panel).toContain("Huy (số 7): đánh bóng ra ngoài");
      expect(panel).not.toContain(">Vệt bóng<");
      expect(panel).toContain("Ngoài sân: vệt bóng cách vạch 12 cm");
      // Chính người chơi lỗi thì gọi là "Bạn"; đồng đội chưa có tên thì gọi theo số áo, không lặp lại số.
      expect(show({ lastPoint: lost({ culprit: { number: 10, name: "Số 10", isYou: true } }) })).toContain("Bạn: đánh bóng ra ngoài");
      expect(show({ lastPoint: lost({ culprit: { number: 4, name: "Số 4", isYou: false } }) })).toContain("Số 4: đánh bóng ra ngoài");
      // Không quy được cho ai, như bóng tự bật vào người rồi ra ngoài, thì báo theo đội.
      expect(show({ lastPoint: lost({ culprit: null }) })).toContain("Đội mình: đánh bóng ra ngoài");
    });

    it("lỗi nào cũng báo, kể cả khi vệt bóng nằm trong sân và xa vạch: phát hỏng vào lưới, để bóng rơi trên sân mình", () => {
      const own = readBallMark({ x: 4, z: 1 }, 3);
      const fault = show({ ballMark: own, lastPoint: lost({ reason: "serveFault", culprit: { number: 10, name: "Số 10", isYou: true } }) })!;
      expect(fault).toContain("Bóng lỗi");
      expect(fault).toContain("Bạn: phát bóng hỏng");
      // Vệt nằm giữa sân mình thì không có gì để soi.
      expect(fault).not.toContain("<svg");
      expect(fault).not.toContain("Trong sân");
      expect(show({ ballMark: own, lastPoint: lost({ reason: "dropped" }) })).toContain("Huy (số 7): để bóng rơi trên sân mình");
    });

    it("đối thủ đánh hỏng, đối thủ ghi điểm, hay đang ngồi xem trận thì vẫn là \"Vệt bóng\" để hai đội xác nhận", () => {
      const theirs = show({ lastPoint: lost({ winner: 0 }) })!;
      expect(theirs).toContain(">Vệt bóng<");
      expect(theirs).not.toContain("Bóng lỗi");
      expect(show({ lastPoint: lost({ reason: "kill", culprit: null, scorer: 3 }) })).toContain(">Vệt bóng<");
      expect(show({ lastPoint: lost(), human: null })).toContain(">Vệt bóng<");
      // Máy của đội 1: đội 0 thắng điểm vì đội 1 đánh ra ngoài thì đó là lỗi của đội mình.
      expect(show({ home: 1, lastPoint: lost({ winner: 0 }) })).toContain("Bóng lỗi");
    });
  });

  it("khung soi xoay theo hướng camera đang nhìn: phía camera nhìn tới nằm trên, bên phải của camera nằm bên phải, vệt bóng ở giữa khung", () => {
    const mark = readBallMark({ x: EDGE + 0.02, z: -1.5 }, 3);
    const getTurn = (panel: string) => /transform="matrix\(([^)]+)\)"/.exec(panel)![1].split(" ").map(Number);
    /** Một điểm trên sân nằm ở đâu trong khung: x dương là bên phải, y dương là phía dưới. */
    const place = (facing: MarkFacing, point: { x: number; z: number }) => {
      const panel = getPanel(render(createHud({ phase: "point", ballMark: mark, markFacing: facing })))!;
      expect(panel).toContain("Trong sân: vệt bóng chạm vạch");
      const [a, b, c, d, e, f] = getTurn(panel);
      return { x: a * point.x + c * point.z + e, y: b * point.x + d * point.z + f };
    };
    for (const facing of [{ x: -1, z: 0 }, { x: 1, z: 0 }, { x: 0, z: -1 }, { x: 0, z: 1 }] as MarkFacing[]) {
      const centre = place(facing, mark);
      expect(Math.abs(centre.x) + Math.abs(centre.y)).toBeCloseTo(0, 6);
      // Đi thêm 10 cm về phía camera đang nhìn thì lên trên 10 cm, không lệch ngang.
      const ahead = place(facing, { x: mark.x + 0.1 * facing.x, z: mark.z + 0.1 * facing.z });
      expect(ahead.x).toBeCloseTo(0, 6);
      expect(ahead.y).toBeCloseTo(-0.1, 6);
    }
    // Đứng cuối nửa sân +X nhìn về lưới thì biên −Z ở bên phải; góc truyền hình nhìn về −Z thì nửa sân +X ở bên phải.
    expect(place({ x: -1, z: 0 }, { x: mark.x, z: mark.z - 0.1 }).x).toBeCloseTo(0.1, 6);
    expect(place({ x: 0, z: -1 }, { x: mark.x + 0.1, z: mark.z }).x).toBeCloseTo(0.1, 6);
  });
});

describe("chấm màu hai đội trên bảng điểm", () => {
  /** Màu nền của các chấm, theo thứ tự trên bảng điểm: đội nhà rồi đội khách. */
  const getDots = (html: string) => [...html.matchAll(/<span class="([^"]*rounded-full[^"]*)" style="background-color:(#[0-9a-f]{6})"/g)];

  it.each(KIT_COLORS)("đội nhà mặc áo $label: mỗi chấm đúng màu áo đội đó đang mặc trên sân, kể cả khi đội khách phải đổi áo", ({ kit }) => {
    const worn = getWornKits([kit, AWAY_KIT]);
    expect(worn[0]).toBe(kit);
    expect(getColorDistance(worn[0].jersey, worn[1].jersey)).toBeGreaterThanOrEqual(230);
    const dots = getDots(render(createHud({ jerseys: [worn[0].jersey, worn[1].jersey] })));
    expect(dots.map(([, , color]) => color)).toEqual([worn[0].jersey, worn[1].jersey]);
  });

  it("áo đỏ hay cam thì đội máy chuyển sang xanh dương, và bảng điểm đổi theo chứ không giữ xanh cho đội nhà, đỏ cho đội khách", () => {
    for (const home of [KIT_COLORS[1].kit, KIT_COLORS[7].kit]) {
      const [, away] = getWornKits([home, AWAY_KIT]);
      expect(away).toBe(HOME_KIT);
    }
  });

  it("chấm nào cũng có viền sáng, nên áo đen vẫn thấy được trên nền bảng điểm tối", () => {
    const dots = getDots(render(createHud({ jerseys: ["#23262e", "#f4f5f7"] })));
    expect(dots).toHaveLength(2);
    for (const [, classes] of dots) expect(classes).toMatch(/\bring-1 ring-white\/80\b/);
  });
});

describe("máy của đội 1, tức là khách khi đấu qua mạng", () => {
  const NAMES = ["Đội mình", "Đối thủ"] as const;
  const show = (hud: Hud) => renderToStaticMarkup(createElement(MatchHud, {
    match: { subscribe: () => () => {}, getHud: () => hud } as unknown as Match, names: NAMES, hasSets: true, toolbar: null,
  }));
  const getDots = (html: string) => [...html.matchAll(/rounded-full[^"]*" style="background-color:(#[0-9a-f]{6})"/g)].map(([, color]) => color);
  const getPoints = (html: string) => [...html.matchAll(/font-extrabold tabular-nums">(\d+)</g)].map(([, points]) => Number(points));
  /** Tỉ số và màu áo xếp theo số đội, giống hệt trên máy của chủ phòng: đội 0 áo xanh được 3 điểm, đội 1 áo đỏ được 5. */
  const shared = (change: Partial<Hud> = {}) => {
    const hud = createHud(change);
    return { ...hud, score: { ...hud.score, points: [3, 5], sets: [1, 0], serving: 0 }, jerseys: [HOME_KIT.jersey, AWAY_KIT.jersey] } as Hud;
  };

  it("đội mình vẫn đứng bên trái bảng điểm, với đúng điểm, số set và màu áo của đội 1", () => {
    const [host, guest] = [show(shared({ home: 0 })), show(shared({ home: 1 }))];
    expect(getDots(host)).toEqual([HOME_KIT.jersey, AWAY_KIT.jersey]);
    expect(getPoints(host)).toEqual([3, 5]);
    // Cùng một trận, cùng màu áo cho mỗi đội; chỉ đổi bên nào đứng trước.
    expect(getDots(guest)).toEqual([AWAY_KIT.jersey, HOME_KIT.jersey]);
    expect(getPoints(guest)).toEqual([5, 3]);
    expect(guest.indexOf("Đội mình")).toBeLessThan(guest.indexOf("Đối thủ"));
    expect(guest).toMatch(/aria-label="0 set".*aria-label="1 set"/);
    // Đội 0 đang phát, với khách đó là đối thủ: nhãn "Phát" nằm sau tên đối thủ.
    expect(guest.indexOf("Phát")).toBeGreaterThan(guest.indexOf("Đối thủ"));
  });

  it("thông báo gọi tên đội theo đội của máy này", () => {
    const serving = { phase: "serving", server: { team: 0, number: 7 } } as const;
    expect(getStatus(show(shared({ home: 1, ...serving })))).toBe("Đối thủ phát bóng, số 7");
    expect(getStatus(show(shared({ home: 0, ...serving })))).toBe("Đội mình phát bóng, số 7");
    const point = { phase: "point", lastPoint: { winner: 1, reason: "out", scorer: null, culprit: null, isSetOver: false } } as const;
    expect(getStatus(show(shared({ home: 1, ...point })))).toBe("Điểm cho đội mình · Đối thủ: đánh bóng ra ngoài");
    expect(getStatus(show(shared({ home: 0, ...point })))).toBe("Điểm cho đối thủ · Đội mình: đánh bóng ra ngoài");
    // Biết ai đánh hỏng thì báo luôn số áo, như báo số áo người ghi điểm.
    const blamed = { ...point, lastPoint: { ...point.lastPoint, culprit: { number: 7, name: "Huy", isYou: false } } };
    expect(getStatus(show(shared({ home: 1, ...blamed })))).toBe("Điểm cho đội mình · Đối thủ: đánh bóng ra ngoài (số 7)");
    expect(show(shared({ home: 1, matchPoint: 1 }))).toContain("Điểm quyết định của đội mình");
    expect(show(shared({ home: 1, matchPoint: 0 }))).toContain("Điểm quyết định của đối thủ");
  });

  it("hết set thì đọc điểm của đội mình trước", () => {
    const hud = shared({ home: 1, phase: "setBreak" });
    expect(getStatus(show({ ...hud, score: { ...hud.score, history: [[25, 21]] } }))).toBe("Hết set 1: 21–25");
  });

  it("bảng kết quả: đội 1 thắng thì máy của đội 1 báo thắng, máy của đội 0 báo thua, đội mình đứng dòng trên", () => {
    const result = (home: 0 | 1) => {
      const hud = shared({ home, phase: "finished" });
      const final = { ...hud, score: { ...hud.score, winner: 1, sets: [1, 2], history: [[25, 20], [18, 25], [11, 15]] } } as Hud;
      return renderToStaticMarkup(createElement(MatchResult, {
        match: { getHud: () => final } as unknown as Match, names: NAMES, hasHuman: true, rematch: "ready", onRematch: () => {}, onLeave: () => {},
        reward: null, onRetryReward: () => {},
      }));
    };
    const getRows = (html: string) => [...html.matchAll(/<tr>(.*?)<\/tr>/g)].map(([, row]) => row.replace(/<[^>]+>/g, " ").trim().split(/\s+/).join(" "));
    expect(result(1)).toContain("Bạn thắng trận!");
    expect(result(1)).toContain("Set: 2–1");
    expect(getRows(result(1))).toEqual(["Đội mình 20 25 15", "Đối thủ 25 18 11"]);
    expect(result(0)).toContain("Bạn thua trận");
    expect(result(0)).toContain("Set: 1–2");
    expect(getRows(result(0))).toEqual(["Đội mình 25 18 11", "Đối thủ 20 25 15"]);
  });
});

describe("lời nhắc phím đầu trận", () => {
  it("trận tạm dừng được thì nhắc cả phím tạm dừng", () => {
    expect(getStatus(render(createHud()))).toMatch(/Tab đổi người · Esc tạm dừng$/);
  });

  it("trận qua mạng không tạm dừng được nên không nhắc phím tạm dừng", () => {
    const status = getStatus(render(createHud(), false));
    expect(status).toMatch(/Tab đổi người$/);
    expect(status).not.toContain("tạm dừng");
  });
});

describe("đồng hồ phát bóng", () => {
  it("hiện bên cạnh nhưng nằm ngoài vùng thông báo, nên câu thông báo không đổi theo từng giây", () => {
    const texts = [7.2, 6.2, 0.4].map((serveRemaining) => {
      const html = render(createHud({ phase: "serving", serveRemaining }));
      expect(html).toContain(`· còn ${Math.ceil(serveRemaining)} giây`);
      return getStatus(html);
    });
    expect(texts).toEqual(Array(3).fill("Đội máy phát bóng, số 7"));
  });

  it("người chơi phát bóng thì câu hướng dẫn cũng không kèm đồng hồ", () => {
    const html = render(createHud({ phase: "serving", serveRemaining: 2.5, server: { team: 0, number: 10 } }, true));
    expect(getStatus(html)).toBe("Bạn phát bóng: giữ chuột trái lấy lực, thả ra để tung");
    expect(html).toContain("· còn 3 giây");
  });

  it("không tính giờ thì không có đồng hồ", () => {
    const html = render(createHud({ phase: "serving" }));
    expect(getStatus(html)).toBe("Đội máy phát bóng, số 7");
    expect(html).not.toContain("còn");
  });
});
