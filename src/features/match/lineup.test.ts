import { describe, expect, it } from "vitest";
import { COURT } from "@/features/arena/dimensions";
import { ATTRIBUTE_BUDGET, AVERAGE_ATTRIBUTES, getBudget, isWithinBudget } from "@/features/gameplay/attributes";
import { BODY_TYPES, DEFAULT_LOOKS, HAIR_COLORS, parseLook } from "@/features/player/look";
import { seededRandom } from "@/lib/random";
import { getDefenceSpot, getReceiveSpot, getSlot, isFrontRow } from "./formation";
import { buildLineup, createEliteSquad, createSquad, getCallName, getDisplayName, getFit, getRoles, TEAM_SIZES } from "./lineup";
import { BOT_NAMES, isName, MAX_NAME_LENGTH } from "./names";

describe("máy tự xếp đội", () => {
  it.each(TEAM_SIZES)("đội %i người đủ vai, không trùng số áo", (size) => {
    for (let seed = 0; seed < 30; seed++) {
      const lineup = buildLineup(size, seededRandom(seed));
      expect(lineup).toHaveLength(size);
      expect(new Set(lineup.map(({ number }) => number)).size).toBe(size);
      expect(new Set(lineup.map(({ role }) => role))).toEqual(new Set(getRoles(size)));
    }
  });

  it("xếp tốt hơn hẳn so với lấy người theo thứ tự có sẵn", () => {
    for (let seed = 0; seed < 20; seed++) {
      const lineup = buildLineup(6, seededRandom(seed));
      const squad = createSquad(seededRandom(seed), null);
      const fit = lineup.reduce((sum, member) => sum + getFit(member, member.role), 0);
      const naive = lineup.reduce((sum, { role }, i) => sum + getFit(squad[i], role), 0);
      expect(fit).toBeGreaterThanOrEqual(naive);
    }
  });

  it.each(TEAM_SIZES)("đội %i người giữ đúng vai người chơi đã chọn", (size) => {
    for (const role of getRoles(size)) {
      const human = buildLineup(size, seededRandom(4), { number: 10, role, attributes: AVERAGE_ATTRIBUTES, look: DEFAULT_LOOKS.male }).filter(({ isHuman }) => isHuman);
      expect(human).toMatchObject([{ number: 10, role }]);
    }
  });

  it("để máy chọn vai thì vẫn có đúng một người chơi, số áo không ai trùng", () => {
    for (let seed = 0; seed < 30; seed++) {
      const lineup = buildLineup(6, seededRandom(seed), { number: 10, role: "auto", attributes: AVERAGE_ATTRIBUTES, look: DEFAULT_LOOKS.male });
      expect(lineup.filter(({ isHuman }) => isHuman)).toHaveLength(1);
      expect(lineup.filter(({ number }) => number === 10)).toHaveLength(1);
    }
  });
});

describe("ngoại hình của đội", () => {
  it.each(TEAM_SIZES)("đội %i người: cùng seed thì ngoại hình y hệt, khác seed thì khác người", (size) => {
    const looks = (seed: number) => buildLineup(size, seededRandom(seed)).map(({ look }) => look);
    expect(looks(11)).toEqual(looks(11));
    expect(looks(11)).not.toEqual(looks(12));
    // Mỗi ngoại hình đều hợp lệ: hàm sửa lỗi không phải sửa gì.
    for (const look of looks(11)) expect(parseLook(look)).toEqual(look);
  });

  it("cả đội cùng là nam hoặc cùng là nữ, theo nhân vật của người chơi nếu có", () => {
    for (const body of BODY_TYPES) {
      for (let seed = 0; seed < 20; seed++) {
        const human = { number: 10, role: "auto" as const, attributes: AVERAGE_ATTRIBUTES, look: DEFAULT_LOOKS[body] };
        const bodies = [buildLineup(6, seededRandom(seed), human), buildLineup(6, seededRandom(seed), null, body)].flat().map(({ look }) => look.body);
        expect(new Set(bodies)).toEqual(new Set([body]));
      }
    }
    expect(new Set(buildLineup(6, seededRandom(1)).map(({ look }) => look.body))).toEqual(new Set(["male"]));
  });

  it("màu tóc hiếm như bạch kim, đỏ đồng: mỗi đội nhiều nhất một cầu thủ máy", () => {
    const rare = new Set(HAIR_COLORS.filter(({ odds = 1 }) => odds < 0.5).map(({ color }) => color));
    expect(rare.size).toBeGreaterThan(0);
    const human = { number: 10, role: "auto" as const, attributes: AVERAGE_ATTRIBUTES, look: DEFAULT_LOOKS.male };
    let seen = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const random = seededRandom(seed);
      for (const size of TEAM_SIZES) {
        for (const lineup of [buildLineup(size, random, human), buildLineup(size, random)]) {
          const colors = lineup.filter(({ isHuman }) => !isHuman).map(({ look }) => look.hairColor).filter((color) => rare.has(color));
          expect(new Set(colors).size, `seed ${seed}, đội ${size} người`).toBe(colors.length);
          seen += colors.length;
        }
      }
    }
    // Vẫn có người mang màu hiếm chứ không bị loại hẳn.
    expect(seen).toBeGreaterThan(50);
  });

  it("đồng đội máy mỗi người một vẻ chứ không phải một khuôn", () => {
    for (const body of BODY_TYPES) {
      const looks = Array.from({ length: 12 }, (_, seed) => buildLineup(6, seededRandom(seed), null, body)).flat().map(({ look }) => JSON.stringify(look));
      expect(new Set(looks).size).toBeGreaterThan(looks.length * 0.6);
    }
  });

  it("người chơi giữ nguyên ngoại hình đã chọn, và việc thêm ngoại hình không làm đổi cách xếp đội", () => {
    const look = { ...DEFAULT_LOOKS.female, hair: "bob" as const, hairColor: "#a8402c" };
    const lineup = buildLineup(4, seededRandom(6), { number: 10, role: "setter", attributes: AVERAGE_ATTRIBUTES, look });
    expect(lineup.find(({ isHuman }) => isHuman)?.look).toEqual(look);
    const strip = (body: "male" | "female") => buildLineup(6, seededRandom(6), null, body).map(({ number, role, attributes }) => ({ number, role, attributes }));
    expect(strip("female")).toEqual(strip("male"));
  });

  it("người chơi chọn số áo nào thì máy nhường số đó, kể cả số ngoài khoảng của máy", () => {
    for (const number of [1, 7, 20, 99]) {
      for (let seed = 0; seed < 40; seed++) {
        const lineup = buildLineup(6, seededRandom(seed), { number, role: "auto", attributes: AVERAGE_ATTRIBUTES, look: DEFAULT_LOOKS.male });
        expect(lineup.filter((member) => member.number === number)).toMatchObject([{ isHuman: true }]);
        expect(new Set(lineup.map((member) => member.number)).size).toBe(6);
      }
    }
  });
});

describe("tên cầu thủ", () => {
  /** Số áo, vai trò và kiểu tóc của đội bốn người seed 1. */
  const PINNED = ["16 setter crew", "4 outside crew", "3 middle crew", "13 opposite swept"];
  const human = { number: 7, role: "auto", attributes: AVERAGE_ATTRIBUTES, look: DEFAULT_LOOKS.female } as const;

  it("cầu thủ máy nào cũng có tên theo dáng người của đội, trong một đội không ai trùng tên", () => {
    for (const body of BODY_TYPES) {
      for (const size of TEAM_SIZES) {
        for (let seed = 1; seed <= 200; seed++) {
          const names = buildLineup(size, seededRandom(seed), null, body).map(({ name }) => name);
          expect(names.every((name) => BOT_NAMES[body].includes(name))).toBe(true);
          expect(new Set(names).size).toBe(size);
        }
      }
    }
  });

  it("người chơi chưa đặt tên; trên màn hình họ là \"Bạn\", đồng đội hiện tên, ai không có tên thì gọi theo số áo", () => {
    const lineup = buildLineup(6, seededRandom(3), human);
    const own = lineup.find(({ isHuman }) => isHuman)!;
    expect(own.name).toBe("");
    expect(getDisplayName(own)).toBe("Bạn");
    const mates = lineup.filter(({ isHuman }) => !isHuman);
    expect(mates.map(getDisplayName)).toEqual(mates.map(({ name }) => name));
    expect(new Set(mates.map(({ name }) => name)).size).toBe(5);
    expect(mates.every(({ name }) => BOT_NAMES.female.includes(name))).toBe(true);
    expect(getDisplayName({ isHuman: false, name: "", number: 12 })).toBe("Số 12");
    // Nhãn trên đầu người của cả hai đội: máy gọi theo tên, người chơi ở máy bên kia là "Đối thủ".
    expect(mates.map((mate) => getCallName(mate, false))).toEqual(mates.map(({ name }) => name));
    expect(mates.map((mate) => getCallName(mate, true))).toEqual(mates.map(({ name }) => name));
    expect(getCallName(own, true)).toBe("Đối thủ");
    // Nhân vật của mình mà đang để máy giữ (đã đổi sang người khác) thì gọi theo số áo.
    expect(getCallName(own, false)).toBe(`Số ${own.number}`);
    expect(getCallName({ isHuman: false, name: "", number: 12 }, true)).toBe("Số 12");
  });

  it("cùng một seed thì tên không đổi, và đặt tên không làm đổi số áo, vai trò, chỉ số hay ngoại hình", () => {
    const [first, again] = [buildLineup(6, seededRandom(11), human), buildLineup(6, seededRandom(11), human)];
    expect(again).toEqual(first);
    // Ghim lại đội hình của seed 1 như trước khi có tên: ai đổi là do đặt tên đã rút thêm số ngẫu nhiên.
    expect(buildLineup(4, seededRandom(1)).map(({ number, role, look }) => `${number} ${role} ${look.hair}`)).toEqual(PINNED);
  });

  it("qua nhiều đội thì tên dùng trải khắp danh sách, không dồn vào vài tên", () => {
    const used = new Set(Array.from({ length: 200 }, (_, seed) => buildLineup(6, seededRandom(seed + 1), null, "male")).flat().map(({ name }) => name));
    expect(used.size).toBe(BOT_NAMES.male.length);
  });

  it("mọi tên trong danh sách đều ngắn, không trùng và qua được bộ lọc tên của tin nhắn mạng", () => {
    for (const body of BODY_TYPES) {
      expect(new Set(BOT_NAMES[body]).size).toBe(BOT_NAMES[body].length);
      expect(BOT_NAMES[body].length).toBeGreaterThanOrEqual(12);
      for (const name of BOT_NAMES[body]) {
        expect(isName(name)).toBe(true);
        expect(name.length).toBeGreaterThan(0);
        expect(name.length).toBeLessThanOrEqual(6);
      }
    }
    expect(MAX_NAME_LENGTH).toBeGreaterThanOrEqual(6);
  });
});

describe("đội hình", () => {
  it.each(TEAM_SIZES)("đội %i người xoay đủ một vòng thì ai cũng được phát", (size) => {
    for (let order = 0; order < size; order++) {
      const slots = Array.from({ length: size }, (_, rotation) => getSlot(order, rotation, size));
      expect(new Set(slots).size).toBe(size);
    }
    expect(getSlot(1, 1, size)).toBe(0);
  });

  it.each(TEAM_SIZES)("đội %i người không ai đứng chồng lên nhau hay ra ngoài sân ở mọi vòng xoay", (size) => {
    const lineup = buildLineup(size, seededRandom(1));
    for (let rotation = 0; rotation < size; rotation++) {
      for (const getSpot of [getReceiveSpot, getDefenceSpot]) {
        const spots = lineup.map(({ role }, order) => getSpot({ role, slot: getSlot(order, rotation, size) }, size));
        spots.forEach((spot, i) => {
          expect(spot.x).toBeGreaterThan(0.4);
          expect(spot.x).toBeLessThan(COURT.length / 2);
          expect(Math.abs(spot.z)).toBeLessThan(COURT.width / 2);
          for (const other of spots.slice(i + 1)) expect(Math.hypot(spot.x - other.x, spot.z - other.z)).toBeGreaterThan(0.9);
        });
      }
    }
  });

  it("đội sáu người luôn có đúng ba người hàng trước", () => {
    expect(Array.from({ length: 6 }, (_, slot) => isFrontRow(slot, 6)).filter(Boolean)).toHaveLength(3);
  });
});

describe("đội tinh nhuệ của cấp Hell", () => {
  const human = { number: 10, role: "auto" as const, attributes: AVERAGE_ATTRIBUTES, look: DEFAULT_LOOKS.male };

  it("cầu thủ nào cũng dùng hết đúng số điểm người chơi được dùng: tổng 520, không chỉ số nào hơn chỉ số thấp nhất quá 20 điểm", () => {
    for (let seed = 0; seed < 60; seed++) {
      for (const { attributes } of createEliteSquad(seededRandom(seed), null)) {
        const { used, lowest, highest } = getBudget(attributes);
        expect(used).toBe(ATTRIBUTE_BUDGET.total);
        expect(highest - lowest).toBeLessThanOrEqual(ATTRIBUTE_BUDGET.spread);
        expect(isWithinBudget(attributes)).toBe(true);
      }
    }
  });

  it("mỗi người mỗi khác, không ai trùng số áo và không ai lấy số của người chơi", () => {
    for (let seed = 0; seed < 30; seed++) {
      const squad = createEliteSquad(seededRandom(seed), 7);
      expect(new Set(squad.map(({ number }) => number)).size).toBe(squad.length);
      expect(squad.map(({ number }) => number)).not.toContain(7);
      expect(new Set(squad.map(({ attributes }) => JSON.stringify(attributes))).size).toBeGreaterThan(squad.length / 2);
    }
  });

  it.each(TEAM_SIZES)("đội %i người: đủ vai, mọi cầu thủ máy đều đúng 520 điểm, còn người chơi giữ nguyên chỉ số của mình", (size) => {
    for (let seed = 0; seed < 20; seed++) {
      for (const lineup of [buildLineup(size, seededRandom(seed), null, "male", true), buildLineup(size, seededRandom(seed), human, "male", true)]) {
        expect(lineup).toHaveLength(size);
        expect(new Set(lineup.map(({ role }) => role))).toEqual(new Set(getRoles(size)));
        expect(new Set(lineup.map(({ number }) => number)).size).toBe(size);
        for (const member of lineup) {
          if (member.isHuman) expect(member.attributes).toEqual(AVERAGE_ATTRIBUTES);
          else expect(getBudget(member.attributes).used).toBe(ATTRIBUTE_BUDGET.total);
        }
      }
    }
  });

  it("ai vào vai nào thì dồn điểm đúng vào những mặt vai đó cần, nên hợp vai hơn hẳn một người chia đều điểm", () => {
    const even = { number: 1, attributes: Object.fromEntries(Object.keys(AVERAGE_ATTRIBUTES).map((id) => [id, 0.65])) as typeof AVERAGE_ATTRIBUTES };
    for (let seed = 0; seed < 20; seed++) {
      for (const member of buildLineup(6, seededRandom(seed), null, "male", true)) expect(getFit(member, member.role)).toBeGreaterThan(getFit(even, member.role) + 0.02);
    }
  });

  it("cùng seed thì ra cùng một đội, và không đụng tới cách tuyển của các cấp còn lại", () => {
    const strip = (isElite: boolean) => buildLineup(6, seededRandom(9), null, "male", isElite).map(({ number, role, attributes }) => ({ number, role, attributes }));
    expect(strip(true)).toEqual(strip(true));
    expect(strip(false)).toEqual(buildLineup(6, seededRandom(9)).map(({ number, role, attributes }) => ({ number, role, attributes })));
    expect(strip(true)).not.toEqual(strip(false));
  });
});
