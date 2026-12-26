import { ATTRIBUTE_BUDGET, ATTRIBUTE_IDS, type AttributeId, type Attributes } from "@/features/gameplay/attributes";
import type { Role } from "@/features/player/clip-types";
import { HAIR_COLORS, randomLook, type BodyType, type Look } from "@/features/player/look";
import { seededRandom } from "@/lib/random";
import { BOT_NAMES } from "./names";

export const TEAM_SIZES = [2, 3, 4, 6] as const;
export type TeamSize = (typeof TEAM_SIZES)[number];
/** Libero chỉ được vào sân thay người, mà ở đây không có thay người. */
export type CourtRole = Exclude<Role, "libero">;

export const ROLE_LABELS: Record<CourtRole, string> = {
  setter: "Chuyền hai", outside: "Chủ công", middle: "Phụ công", opposite: "Đối chuyền",
};

export type Profile = { number: number; attributes: Attributes };
/** `name` là tên gọi của cầu thủ máy; người chơi chưa đặt tên nên để rỗng. */
export type Member = Profile & { role: CourtRole; isHuman: boolean; look: Look; name: string };

/** Tên hiện trên màn hình: người chơi là "Bạn", ai chưa có tên thì gọi theo số áo. */
export const getDisplayName = ({ isHuman, name, number }: Pick<Member, "isHuman" | "name" | "number">) =>
  isHuman ? "Bạn" : name || `Số ${number}`;

/**
 * Tên gọi một người không phải nhân vật mình đang điều khiển: nhãn trên đầu và lời báo ai mắc lỗi.
 * Người chơi ở máy bên kia chưa có tên nên gọi là "Đối thủ"; máy thì gọi theo tên, chưa có tên thì theo số áo.
 */
export const getCallName = ({ isHuman, name, number }: Pick<Member, "isHuman" | "name" | "number">, isRemote: boolean) =>
  isHuman && isRemote ? "Đối thủ" : name || `Số ${number}`;

/** Vai trò theo thứ tự phát bóng. Đội sáu người xếp các cặp cùng vai đối diện nhau để hàng trước luôn đủ người. */
const ROTATIONS: Record<TeamSize, readonly CourtRole[]> = {
  2: ["setter", "outside"],
  3: ["setter", "outside", "opposite"],
  4: ["setter", "outside", "middle", "opposite"],
  6: ["setter", "outside", "middle", "opposite", "outside", "middle"],
};

/** Mỗi vai trò cần gì. Ít người thì ai cũng phải đỡ bước một nên phần đó luôn có trọng số. */
const NEEDS: Record<CourtRole, Partial<Attributes>> = {
  setter: { technique: 1, accuracy: 0.6, speed: 0.4, defense: 0.2 },
  outside: { power: 0.6, defense: 0.6, stamina: 0.3, accuracy: 0.2 },
  middle: { jump: 0.9, reaction: 0.5, power: 0.4 },
  opposite: { power: 0.9, jump: 0.4, accuracy: 0.3 },
};

/** Mỗi câu lạc bộ có chừng này người để chọn ra đội hình. */
const SQUAD_SIZE = 9;

export const getRoles = (size: TeamSize): CourtRole[] => [...new Set(ROTATIONS[size])];

export function getFit({ attributes }: Profile, role: CourtRole) {
  let [sum, total] = [0, 0];
  for (const [name, weight] of Object.entries(NEEDS[role]) as [AttributeId, number][]) {
    sum += weight * attributes[name];
    total += weight;
  }
  return sum / total;
}

/** Tuyển ngẫu nhiên một danh sách cầu thủ máy, ai cũng có một hai mặt nổi trội. */
export function createSquad(random: () => number, reserved: number | null): Profile[] {
  const numbers = Array.from({ length: 20 }, (_, i) => i + 1).filter((number) => number !== reserved);
  return Array.from({ length: SQUAD_SIZE }, () => {
    const [number] = numbers.splice(Math.floor(random() * numbers.length), 1);
    const strong = Math.floor(random() * ATTRIBUTE_IDS.length);
    const attributes = Object.fromEntries(
      ATTRIBUTE_IDS.map((name, i) => [name, Math.min(1, 0.4 + random() * 0.35 + (i === strong ? 0.25 : 0))]),
    ) as Attributes;
    return { number, attributes };
  });
}

/**
 * Cầu thủ hạng tinh nhuệ lệch khỏi mức đều (65 điểm mỗi chỉ số) bao nhiêu điểm theo vai: cộng trừ luôn bằng nhau nên
 * tổng vẫn đúng `ATTRIBUTE_BUDGET.total`, và chỗ cao nhất hơn chỗ thấp nhất không quá 18 điểm, còn chừa 2 điểm cho
 * phần xê dịch riêng của từng người.
 */
const ELITE_BUILDS: Record<CourtRole, Partial<Record<AttributeId, number>>> = {
  setter: { technique: 8, accuracy: 8, speed: 6, reaction: 2, power: -10, jump: -6, stamina: -4, defense: -4 },
  outside: { power: 8, defense: 6, jump: 6, speed: 2, technique: -8, stamina: -6, accuracy: -4, reaction: -4 },
  middle: { jump: 10, reaction: 6, power: 6, defense: 2, speed: -8, stamina: -8, accuracy: -4, technique: -4 },
  opposite: { power: 10, jump: 8, accuracy: 4, defense: -8, stamina: -6, speed: -4, technique: -4 },
};
/** Câu lạc bộ tinh nhuệ tuyển đủ người cho mọi vai, vai nào cũng có người dự bị. */
const ELITE_SQUAD: readonly CourtRole[] = ["setter", "outside", "middle", "opposite", "outside", "middle", "setter", "opposite", "outside"];

/**
 * Danh sách cầu thủ máy hạng tinh nhuệ: ai cũng dùng hết đúng số điểm người chơi được dùng (`ATTRIBUTE_BUDGET`: tổng 520,
 * chỉ số cao nhất hơn chỉ số thấp nhất không quá 20) và dồn điểm vào đúng những mặt vai của mình cần.
 */
export function createEliteSquad(random: () => number, reserved: number | null): Profile[] {
  const numbers = Array.from({ length: 20 }, (_, i) => i + 1).filter((number) => number !== reserved);
  const even = ATTRIBUTE_BUDGET.total / ATTRIBUTE_IDS.length;
  return ELITE_SQUAD.map((role) => {
    const [number] = numbers.splice(Math.floor(random() * numbers.length), 1);
    const points = ATTRIBUTE_IDS.map((name) => even + (ELITE_BUILDS[role][name] ?? 0));
    // Mỗi người xê dịch một chút cho khỏi giống hệt nhau: chuyển từng điểm giữa hai chỉ số, nên tổng không đổi.
    for (let i = 0; i < 6; i++) {
      const [from, to] = [Math.floor(random() * points.length), Math.floor(random() * points.length)];
      const moved = points.map((value, at) => value + (at === to ? 1 : 0) - (at === from ? 1 : 0));
      if (Math.max(...moved) - Math.min(...moved) <= ATTRIBUTE_BUDGET.spread) points.splice(0, points.length, ...moved);
    }
    return { number, attributes: Object.fromEntries(ATTRIBUTE_IDS.map((name, i) => [name, points[i] / 100])) as Attributes };
  });
}

/** Thử mọi cách xếp và giữ cách có tổng độ hợp cao nhất; chỉ có vài nghìn khả năng nên chạy tức thì. */
function assign(squad: Profile[], roles: readonly CourtRole[]): Profile[] {
  // Cặp cùng vai đổi chỗ cho nhau vẫn là một đội hình, nên bảng quy hoạch theo tập người đã dùng là đủ.
  const best = new Map<number, { fit: number; players: number[] }>([[0, { fit: 0, players: [] }]]);
  let layer = [...best.keys()];
  for (const role of roles) {
    const next: number[] = [];
    for (const used of layer) {
      const current = best.get(used)!;
      squad.forEach((profile, i) => {
        if (used & (1 << i)) return;
        const key = used | (1 << i);
        const fit = current.fit + getFit(profile, role);
        const known = best.get(key);
        if (known && known.fit >= fit) return;
        if (!known) next.push(key);
        best.set(key, { fit, players: [...current.players, i] });
      });
    }
    layer = next;
  }
  const top = layer.map((key) => best.get(key)!).reduce((a, b) => (b.fit > a.fit ? b : a));
  return top.players.map((i) => squad[i]);
}

export type HumanSlot = { number: number; role: CourtRole | "auto"; attributes: Attributes; look: Look };

/**
 * Ngoại hình của một cầu thủ máy. Suy ra từ chính số áo và chỉ số của người đó chứ không rút thêm số
 * ngẫu nhiên, nên cùng một seed thì cả đội luôn trông y như cũ và việc xếp đội không bị ảnh hưởng.
 */
function getBotLook(profile: Profile, body: BodyType, attempt = 0) {
  return randomLook(seededRandom(getSeed(profile, attempt)), body);
}

/** Số riêng của một cầu thủ máy, tính từ số áo và chỉ số; `salt` khác nhau cho ra những số không liên quan nhau. */
function getSeed({ number, attributes }: Profile, salt = 0) {
  return ATTRIBUTE_IDS.reduce((sum, name, i) => sum + Math.round(attributes[name] * 1e4) * (i + 3), number * 7919 + salt * 104729);
}

/** Màu tóc có `odds` dưới mức này là màu hiếm: mỗi đội chỉ nên có một cầu thủ máy mang nó. */
const RARE_ODDS = 0.5;
const RETRIES = 8;

const isRareHair = (color: string) => (HAIR_COLORS.find((swatch) => swatch.color === color)?.odds ?? 1) < RARE_ODDS;

/**
 * Hai, ba người cùng nhuộm một màu hiếm thì cả đội trông như mặc đồng phục tóc. Người sau trùng màu
 * hiếm với người trước thì rút lại màu tóc, vẫn chỉ từ số áo và chỉ số của chính họ.
 */
function spreadRareHair(lineup: Member[], body: BodyType): Member[] {
  const taken = new Set<string>();
  return lineup.map((member) => {
    if (member.isHuman) return member;
    let { hairColor } = member.look;
    for (let attempt = 1; attempt <= RETRIES && taken.has(hairColor); attempt++) hairColor = getBotLook(member, body, attempt).hairColor;
    if (isRareHair(hairColor)) taken.add(hairColor);
    return hairColor === member.look.hairColor ? member : { ...member, look: { ...member.look, hairColor } };
  });
}

/** Khác mọi `attempt` của `getBotLook`, để tên không đi kèm cố định với một kiểu tóc. */
const NAME_SALT = 97;

/**
 * Đặt tên cho cầu thủ máy. Cũng như ngoại hình, tên suy ra từ số áo và chỉ số chứ không rút thêm số
 * ngẫu nhiên. Trùng tên với người đứng trước trong đội thì lấy tên kế tiếp trong danh sách.
 */
function nameBots(lineup: Member[], body: BodyType): Member[] {
  const names = BOT_NAMES[body];
  const taken = new Set<string>();
  return lineup.map((member) => {
    if (member.isHuman) return member;
    let index = Math.floor(seededRandom(getSeed(member, NAME_SALT))() * names.length);
    while (taken.has(names[index])) index = (index + 1) % names.length;
    taken.add(names[index]);
    return { ...member, name: names[index] };
  });
}

/**
 * Máy tự xếp đội: chọn người hợp nhất cho từng vai trò rồi xếp theo thứ tự phát
 * bóng. Có người chơi thì họ giữ vai đã chọn, để tự động thì vào vai máy đang yếu nhất,
 * và máy nhường số áo cho họ. Cả đội cùng là nam hoặc cùng là nữ theo `body`, mặc định theo người chơi.
 * Mỗi cầu thủ máy có một tên riêng trong đội. `isElite` thì tuyển từ `createEliteSquad` thay cho danh sách ngẫu nhiên.
 */
export function buildLineup(
  size: TeamSize, random: () => number, human: HumanSlot | null = null, body: BodyType = human?.look.body ?? "male", isElite = false,
): Member[] {
  const roles = ROTATIONS[size];
  const squad = (isElite ? createEliteSquad : createSquad)(random, human?.number ?? null);
  const picks = assign(squad, roles);
  const recruit = (profile: Profile, role: CourtRole): Member => ({ ...profile, role, isHuman: false, look: getBotLook(profile, body), name: "" });
  const finish = (members: Member[]) => nameBots(spreadRareHair(members, body), body);
  const lineup = roles.map((role, i) => recruit(picks[i], role));
  if (!human) return finish(lineup);

  const wanted = human.role;
  const candidates = lineup.flatMap((member, i) => (wanted === "auto" || member.role === wanted ? [i] : []));
  const slots = candidates.length > 0 ? candidates : lineup.map((_, i) => i);
  const slot = slots.reduce((weakest, i) => (getFit(lineup[i], lineup[i].role) < getFit(lineup[weakest], lineup[weakest].role) ? i : weakest));
  const others = assign(squad, roles.filter((_, i) => i !== slot));
  lineup.splice(0, lineup.length, ...roles.map((role, i): Member => {
    if (i === slot) return { number: human.number, attributes: human.attributes, role, isHuman: true, look: human.look, name: "" };
    return recruit(others[i < slot ? i : i - 1], role);
  }));
  return finish(lineup);
}
