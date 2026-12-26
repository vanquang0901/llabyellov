import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ATTRIBUTE_IDS, ATTRIBUTES, type Attributes } from "../attributes";
import { DEFAULT_BINDINGS, type Bindings } from "../input/bindings";
import type { ActionOption, PlayState } from "../play-state";
import { PLAYER_STYLES } from "../player-styles";
import { AttributesPanel } from "./attributes-panel";
import { KeyGuide } from "./key-guide";
import { PlayHud } from "./play-hud";
import { PowerMeter } from "./power-meter";

const OPTIONS: ActionOption[] = [
  { button: "primary", key: "F", label: "Lao cứu bóng", blockedBy: "hết sức" },
  { button: "primary", key: null, label: "Đệm bóng", blockedBy: null },
  { button: "secondary", key: "F", label: "Trượt cứu bóng", blockedBy: null },
];
const AIR_OPTIONS: ActionOption[] = [
  { button: "primary", key: null, label: "Đập bóng", blockedBy: null },
  { button: "primary", key: "T", label: "Bỏ bóng qua lưới", blockedBy: null },
  { button: "secondary", key: null, label: "Nhảy chắn", blockedBy: "chưa tới lưới" },
  { button: "secondary", key: "Q", label: "Đập chéo sân", blockedBy: null },
];
const IDLE: PlayState = {
  situation: "ground", isCrouching: false, heldKey: null, options: OPTIONS, charge: null, spin: 0, isServing: false, timing: null,
  stamina: 1, isExhausted: false, isSprinting: false, recovery: null, accuracy: null,
};
type Props = Parameters<typeof PlayHud>[0];
const render = (state: Partial<PlayState>, props: Partial<Props> = {}) =>
  renderToStaticMarkup(createElement(PlayHud, {
    state: { ...IDLE, ...state }, bindings: DEFAULT_BINDINGS, isMouseSwapped: false, feedback: null, getKeyLabel: (code) => `[${code}]`, ...props,
  }));
const toText = (html: string) => html.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
/** Chữ trong từng ô của từng dòng, kể cả ô tiêu đề. */
const getRows = (html: string) =>
  [...html.matchAll(/<tr.*?<\/tr>/g)].map(([row]) => [...row.matchAll(/<t[hd].*?<\/t[hd]>/g)].map(([cell]) => toText(cell).slice(1, -1)));

describe("thanh lực", () => {
  type Charge = NonNullable<PlayState["charge"]>;
  const charge = (power: number, needed: number | null = null, isOutOfRange = false) =>
    render({ charge: { label: "Đập bóng", power, needed, isOutOfRange } });
  /** Riêng thanh lực, không kèm phần còn lại của HUD. */
  const meter = (state: Partial<Charge> = {}, spin = 0) =>
    renderToStaticMarkup(createElement(PowerMeter, { charge: { label: "Đập bóng", power: 0.45, needed: null, isOutOfRange: false, ...state }, spin }));
  const getValueText = (html: string) => html.match(/aria-valuetext="([^"]*)"/)![1];

  it("đổi tên mức đúng tại các mốc 30, 60 và 85%, mức cuối kèm lời báo dễ lệch", () => {
    const steps: [number, string][] = [
      [0.3, "Nhẹ"], [0.31, "Vừa"], [0.6, "Vừa"], [0.61, "Mạnh"], [0.85, "Mạnh"], [0.86, "Tối đa, dễ lệch"], [1, "Tối đa, dễ lệch"],
    ];
    for (const [power, label] of steps) {
      const percent = Math.round(power * 100);
      expect(charge(power)).toContain(`role="meter" aria-label="Lực" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}" aria-valuetext="${percent}%, ${label}"`);
    }
  });

  it("đầy lần lượt từng đoạn, không tràn và không âm", () => {
    const portions = [...charge(0.45).matchAll(/scaleX\(([^)]+)\)/g)].map(([, value]) => Number(value));
    expect(portions.slice(0, 4).map((value) => Number(value.toFixed(3)))).toEqual([1, 0.5, 0, 0]);
  });

  it("mức lực hiện bằng cả màu lẫn hình: phần đã đầy đổi màu theo mức và đoạn sau cao hơn đoạn trước", () => {
    const getFills = (power: number) => [...meter({ power }).matchAll(/origin-left (bg-[\w-]+)/g)].map(([, fill]) => fill);
    const fills = [0.2, 0.5, 0.7, 0.95].map((power) => getFills(power));
    for (const own of fills) expect(new Set(own).size).toBe(1);
    expect(new Set(fills.map(([fill]) => fill)).size).toBe(4);
    const heights = [...meter().matchAll(/last:mr-0 h-(?:\[(\d+)%\]|full)/g)].map(([, percent]) => (percent ? Number(percent) : 100));
    expect(heights).toHaveLength(4);
    expect(heights).toEqual([...heights].sort((a, b) => a - b));
    expect(new Set(heights).size).toBe(4);
  });

  it("chỉ vạch mốc lực vừa đủ khi lực quyết định tầm bóng", () => {
    expect(charge(0.2)).not.toContain("left:");
    const html = charge(0.2, 0.5);
    expect(html.match(/left:/g)).toHaveLength(1);
    expect(html).toContain("left:50%");
    expect(html).toContain("vừa đủ là 50%");
  });

  it("chỗ ngắm quá tầm thì ghi quá tầm và vạch mốc ở cuối thanh, không hứa là đủ lực", () => {
    for (const needed of [1, null]) {
      const html = charge(0.4, needed, true);
      expect(toText(html)).toContain("|Đập bóng|Quá tầm|40%|");
      expect(html).toContain("left:100%");
      expect(html).toContain('aria-valuetext="40%, Vừa, quá tầm');
      expect(html).not.toContain("vừa đủ là");
    }
    const enough = charge(0.4, 1);
    expect(enough).toContain("vừa đủ là 100%");
    expect(enough).toContain("left:100%");
    expect(enough).not.toContain("Quá tầm");
  });

  it("là một dải nhỏ: chỉ còn tên đòn và con số, phần còn lại nói bằng hình và bằng lời cho trình đọc màn hình", () => {
    expect(toText(meter())).toBe("|Đập bóng|45%|");
    expect(toText(meter({ power: 0.95, needed: 0.5 }, 0.25))).toBe("|Đập bóng|25|95%|");
    expect(getValueText(meter({ power: 0.95, needed: 0.5 }, 0.25))).toBe("95%, Tối đa, dễ lệch, vừa đủ là 50%, xoáy lên 25%");
    expect(getValueText(meter({ isOutOfRange: true }, -0.4))).toBe("45%, Vừa, quá tầm, hết lực cũng không tới chỗ ngắm, xoáy xuống 40%");
    // Rộng tối đa 15rem, cao 2,75rem.
    expect(meter()).toMatch(/^<div class="h-11 w-full max-w-60 /);
  });

  it("vùng dễ lệch luôn có sọc chéo, kể cả khi đã đầy, và chỉ đoạn cuối có", () => {
    for (const power of [0.1, 1]) {
      const segments = meter({ power }).match(/<div class="relative mr-0\.5 .*?<\/div>(<div class="absolute inset-0 bg-\[repeating-linear-gradient[^>]*><\/div>)?<\/div>/g)!;
      expect(segments.map((segment) => segment.includes("repeating-linear-gradient"))).toEqual([false, false, false, true]);
    }
  });

  it("xoáy là mũi tên chỉ chiều kèm con số, chỉ hiện khi có xoáy, và chỗ của nó luôn chừa sẵn", () => {
    const getSpin = (spin: number) => meter({}, spin).match(/<span aria-hidden="true" class="ml-auto flex w-9 [^>]*>(.*?)<\/span>/)![1];
    expect(getSpin(0)).toBe("");
    expect(getSpin(0.004)).toBe("");
    expect(getSpin(0.25)).toMatch(/^<svg[^>]*class="size-2 fill-current "[^>]*>.*<\/svg>25$/);
    expect(getSpin(-0.4)).toMatch(/^<svg[^>]*rotate-180[^>]*>.*<\/svg>40$/);
    expect(getValueText(meter())).not.toContain("xoáy");
  });
});

describe("bảng hành động", () => {
  it("xếp cột không phím lên đầu và ghi lý do ngay dưới đòn bị chặn", () => {
    expect(getRows(render({}))).toEqual([
      ["Trên sàn", "Không phím", "[KeyF]"],
      ["Chuột trái", "Đệm bóng", "Lao cứu bóng|hết sức"],
      ["Chuột phải", "Xoay góc nhìn", "Trượt cứu bóng"],
    ]);
  });

  it("đổi tên nút khi đảo chuột nhưng giữ nguyên đòn của nút chính", () => {
    const rows = getRows(render({}, { isMouseSwapped: true }));
    expect(rows[1].slice(0, 2)).toEqual(["Chuột phải", "Đệm bóng"]);
    expect(rows[2][0]).toBe("Chuột trái");
  });

  it("dùng phím người chơi đã gán, kể cả khi bỏ trống", () => {
    const bindings: Bindings = { ...DEFAULT_BINDINGS, skillF: ["KeyV"] };
    expect(getRows(render({}, { bindings }))[0][2]).toBe("[KeyV]");
    expect(getRows(render({}, { bindings: { ...bindings, skillF: [] } }))[0][2]).toBe("Chưa gán");
  });

  it("cả bảng bị chặn vì một lý do thì chỉ hiện lý do ở cột đang giữ, cột khác vẫn có cho trình đọc màn hình", () => {
    const [html] = render({ heldKey: "F", options: OPTIONS.map((option) => ({ ...option, blockedBy: "đang hồi" })) }).match(/<table.*<\/table>/)!;
    expect(html.match(/<span class="sr-only">đang hồi/g)).toHaveLength(1);
    expect(html.match(/đang hồi/g)).toHaveLength(3);
  });

  it("phím không có đòn riêng cho một nút thì ô đó ghi đòn không phím sẽ ra, chữ mờ, khớp với gợi ý màn hình hẹp", () => {
    const html = render({ situation: "air", heldKey: "T", options: AIR_OPTIONS });
    expect(getRows(html)).toEqual([
      ["Đang nhảy", "Không phím", "[KeyQ]", "[KeyT]"],
      ["Chuột trái", "Đập bóng", "Đập bóng", "Bỏ bóng qua lưới"],
      ["Chuột phải", "Nhảy chắn|chưa tới lưới", "Đập chéo sân", "Nhảy chắn|chưa tới lưới"],
    ]);
    expect(toText(html.match(/<dl.*?<\/dl>/)![0])).toBe("|Chuột trái|Bỏ bóng qua lưới|Chuột phải|Nhảy chắn| · chưa tới lưới|");
    // Ô mượn đòn ở cột không giữ thì mờ và không nhắc lại lý do; ô của chính phím đó thì không mờ.
    const cells = render({ situation: "air", options: AIR_OPTIONS }).match(/<td.*?<\/td>/g)!;
    expect(cells[1]).toContain("text-white/60");
    expect(cells[2]).not.toContain("text-white/60");
    expect(toText(cells[5])).toBe("|Nhảy chắn|");
  });

  it("nút không có đòn nào, kể cả đòn không phím, thì vẫn để trống", () => {
    const options: ActionOption[] = [...OPTIONS, { button: "primary", key: "Q", label: "Chuyền cao tay", blockedBy: null }];
    expect(getRows(render({ options }))[2]).toEqual(["Chuột phải", "Xoay góc nhìn", "–", "Trượt cứu bóng"]);
  });

  it("giữ phím không có trong bảng thì cột không phím vẫn sáng", () => {
    const [, keyless, skill] = render({ heldKey: "Space" }).match(/<th scope="col".*?<\/th>/g) ?? [];
    expect(keyless).toContain("text-amber-300");
    expect(skill).not.toContain("bg-amber-300");
  });
});

describe("gợi ý trên màn hình hẹp", () => {
  const getHints = (state: Partial<PlayState>, props?: Partial<Props>) => toText(render(state, props).match(/<dl.*?<\/dl>/)![0]);

  it("nói đòn của từng nút theo phím đang giữ, kèm lý do nếu chưa dùng được", () => {
    expect(getHints({})).toBe("|Chuột trái|Đệm bóng|");
    expect(getHints({ heldKey: "F" })).toBe("|Chuột trái|Lao cứu bóng| · hết sức|Chuột phải|Trượt cứu bóng|");
  });

  it("đảo chuột thì đổi tên nút", () => {
    expect(getHints({}, { isMouseSwapped: true })).toBe("|Chuột phải|Đệm bóng|");
  });
});

describe("hướng dẫn phím", () => {
  it("chỉ nhắc phím đổi người khi có đồng đội, và phím nào cũng có tên", () => {
    const [alone, team] = [false, true].map((canSwitch) => toText(renderToStaticMarkup(createElement(KeyGuide, { canSwitch }))));
    expect(alone).not.toContain("Đổi sang đồng đội");
    expect(team).toContain("|Tab|Đổi sang đồng đội");
    expect(team).toContain("|W|A|S|D|Di chuyển");
    expect(team).toContain("kèm A hoặc D để lao");
  });

  it("trận không tạm dừng được thì không nhắc phím tạm dừng", () => {
    const [normal, online] = [undefined, false].map((canPause) => toText(renderToStaticMarkup(createElement(KeyGuide, { canSwitch: true, canPause }))));
    expect(normal).toContain("|Esc|P|Tạm dừng|");
    expect(online).not.toContain("Tạm dừng");
    expect(online).toContain("|C|Đổi góc nhìn|");
  });
});

describe("tình trạng người chơi", () => {
  it("nhắc bấm đúng nút khi bóng phát đang rơi", () => {
    expect(toText(render({ isServing: true }))).toContain("Bấm chuột trái khi bóng rơi tới tay");
    expect(toText(render({ isServing: true }, { isMouseSwapped: true }))).toContain("Bấm chuột phải khi bóng rơi tới tay");
  });

  it("báo hết sức bằng chữ, kể cả khi vẫn giữ phím chạy", () => {
    const html = render({ stamina: 0.08, isExhausted: true, isSprinting: true });
    expect(html).toContain('aria-valuetext="8%, hết sức"');
    expect(html).not.toContain("Đang nước rút");
  });

  it("ô giữa mỗi lúc chỉ hiện một thứ: thanh lực, rồi lời nhắc phát bóng, rồi thời gian hồi", () => {
    const state = { charge: { label: "Phát cao tay", power: 0.5, needed: null, isOutOfRange: false }, isServing: true, recovery: 0.5 };
    const getShown = (html: string) => ["Phát cao tay", "Bấm chuột trái", "Chưa đánh được"].filter((text) => html.includes(text));
    expect(getShown(render(state))).toEqual(["Phát cao tay"]);
    expect(getShown(render({ ...state, charge: null }))).toEqual(["Bấm chuột trái"]);
    expect(getShown(render({ ...state, charge: null, isServing: false }))).toEqual(["Chưa đánh được"]);
  });

  it("phần hiện ra hay mất đi không làm dải HUD cao thêm: ô giữa cao bằng thanh lực, ô độ chính xác cao bằng thanh thể lực", () => {
    const html = render({ charge: { label: "Đập bóng", power: 0.5, needed: 0.4, isOutOfRange: false }, accuracy: { radius: 1.25, chance: 0.42 } });
    const getClass = (pattern: RegExp) => html.match(pattern)![1].split(" ");
    const slot = getClass(/<div class="([^"]*)"><div class="[^"]*max-w-60/);
    expect(slot).toContain("h-11");
    expect(getClass(/<div class="([^"]*max-w-60[^"]*)"/)).toContain("h-11");
    expect(getClass(/<dl class="([^"]*)"><dt[^>]*>Lệch/)).toContain("h-11");
    expect(getClass(/<div class="([^"]*)"><p[^>]*><span[^>]*>Thể lực/)).toContain("h-11");
    // Đủ rộng thì ô độ chính xác nổi phía trên thanh thể lực chứ không chen vào hàng.
    expect(getClass(/<div class="([^"]*)"><dl/)).toEqual(expect.arrayContaining(["@3xl:absolute", "@3xl:bottom-full"]));
    expect(html).not.toMatch(/@6xl:grid-cols|h-27|h-28/);
  });

  it("chỉ hiện độ chính xác khi đang ngắm và thời gian hồi khi chưa hồi xong", () => {
    expect(toText(render({}))).not.toMatch(/Lệch|Chưa đánh được/);
    expect(toText(render({ accuracy: { radius: 1.25, chance: 0.42 }, recovery: 0.5 }))).toMatch(/Chưa đánh được.*Lệch khi đúng nhịp\|1,3 m\|Vào sân\|42%/);
  });

  it("bán kính lệch là của cú đúng nhịp, nên không ghi như một mức lệch tối đa", () => {
    expect(toText(render({ accuracy: { radius: 0.45, chance: 0.9 } }))).not.toContain("Lệch tới");
  });

  it("ghi kết quả canh giờ kèm lý do hụt", () => {
    const timing = { id: 1, label: "Đập bóng", result: "miss", reason: "far", error: null } as const;
    expect(toText(render({ timing }, { feedback: { id: 1, name: "ace" } }))).toMatch(/Ace!.*Hụt\| \|Đập bóng: đứng xa bóng/);
  });

  it("đòn bị luật chặn thì nhắc đúng lý do, không gọi là hụt", () => {
    const timing = { id: 2, label: "Nhảy chắn", result: "miss", reason: "blocked", error: null, note: "Libero không được chắn" } as const;
    const text = toText(render({ timing }));
    expect(text).toContain("Chưa được| |Libero không được chắn");
    expect(text).not.toContain("Hụt");
  });
});

describe("bảng chỉ số", () => {
  it("có đủ thanh trượt và đánh dấu kiểu đang chọn", () => {
    const html = renderToStaticMarkup(createElement(AttributesPanel, { value: PLAYER_STYLES.balanced.attributes, onChange: () => {} }));
    for (const id of ATTRIBUTE_IDS) expect(html).toContain(ATTRIBUTES[id].note);
    expect(html.match(/type="range"/g)).toHaveLength(8);
    expect(html.match(/aria-pressed="true"[^>]*>Cân bằng/g)).toHaveLength(1);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
  });

  it("báo số điểm đã dùng, còn lại và khoảng còn kéo được của từng chỉ số", () => {
    const toText = (attributes: Attributes) => renderToStaticMarkup(createElement(AttributesPanel, { value: attributes, onChange: () => {} })).replace(/<!-- -->/g, "");
    const full = toText(PLAYER_STYLES.balanced.attributes);
    expect(full).toContain("Đã dùng 520/520 điểm");
    expect(full).toContain("Đã hết điểm");
    // Hết điểm thì chỉ còn kéo xuống được, tới mức thấp hơn các chỉ số khác 20 điểm.
    expect(full.match(/được 45–65/g)).toHaveLength(8);

    const spare = toText({ ...PLAYER_STYLES.balanced.attributes, defense: 0.55 });
    expect(spare).toContain("Đã dùng 510/520 điểm");
    expect(spare).toContain("Còn 10 điểm");
    // Bảy chỉ số còn lại được lên tới 75: vừa hết 10 điểm dư, vừa đúng mức hơn chỉ số thấp nhất 20 điểm.
    expect(spare.match(/được 45–75/g)).toHaveLength(7);
    expect(spare.match(/được 45–75|được 45–65/g)).toHaveLength(8);
  });

  it("kéo thanh trượt quá giới hạn thì chỉ số dừng ở mức còn được phép", () => {
    const changes: Attributes[] = [];
    const tree = AttributesPanel({ value: { ...PLAYER_STYLES.balanced.attributes, defense: 0.55 }, onChange: (next) => changes.push(next) });
    const sliders: { props: { id: string; onChange: (event: { target: { value: string } }) => void } }[] = [];
    const visit = (node: unknown) => {
      if (Array.isArray(node)) return node.forEach(visit);
      if (typeof node !== "object" || node === null || !("props" in node)) return;
      const { props, type } = node as { type: unknown; props: { children?: unknown; id: string; onChange: never } };
      if (type === "input") sliders.push({ props });
      visit(props.children);
    };
    visit(tree);
    sliders.find(({ props }) => props.id === "attribute-power")!.props.onChange({ target: { value: "100" } });
    sliders.find(({ props }) => props.id === "attribute-defense")!.props.onChange({ target: { value: "0" } });
    expect(changes[0].power).toBe(0.75);
    expect(changes[1].defense).toBe(0.45);
  });
});
