import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AVERAGE_ATTRIBUTES } from "@/features/gameplay/attributes";
import { AWAY_KIT, DEFAULT_LOOKS, getColorDistance, HOME_KIT, KIT_COLORS } from "@/features/player/look";
import { seededRandom } from "@/lib/random";
import { getWornKits, type Match, type MatchHud as Hud } from "./create-match";
import { buildLineup } from "./lineup";
import { MatchHud } from "./match-hud";
import { FORMATS } from "./match-rules";
import { MatchWorld } from "./match-world";

/** Bảng điểm của một trận vừa bắt đầu, có người chơi ở đội nhà. */
function createHud(change: Partial<Hud> = {}, isServer = false): Hud {
  const world = new MatchWorld({
    format: FORMATS.quick, seed: 5, levels: ["normal", "normal"], firstServer: 1,
    lineups: [buildLineup(3, seededRandom(1), { number: 10, role: "outside", attributes: AVERAGE_ATTRIBUTES, look: DEFAULT_LOOKS.male }), buildLineup(3, seededRandom(2))],
  });
  return {
    phase: "setup", score: world.scoreboard.score, jerseys: [HOME_KIT.jersey, AWAY_KIT.jersey], matchPoint: null, lastPoint: null, server: { team: 1, number: 7 }, serveRemaining: null,
    human: { isServer, isCalled: false, play: world.human!.control.getState() }, feedback: null, ...change,
  };
}

const render = (hud: Hud, canPause?: boolean) =>
  renderToStaticMarkup(createElement(MatchHud, {
    match: { subscribe: () => () => {}, getHud: () => hud } as unknown as Match, names: ["Đội mình", "Đội máy"], hasSets: false, toolbar: null, canPause,
  }));
/** Chữ nằm trong vùng thông báo mà trình đọc màn hình tự đọc lên. */
const getStatus = (html: string) => /<p role="status"[^>]*>(.*?)<\/p>/.exec(html)?.[1] ?? null;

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
