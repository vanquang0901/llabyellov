import { isWithinBudget, type Attributes } from "@/features/gameplay/attributes";
import { HOME_KIT, parseKit, parseLook, type Kit, type Look } from "@/features/player/look";
import { BOT_LEVELS, type BotLevel } from "../bot-levels";
import { TEAM_SIZES, type CourtRole, type Member, type TeamSize } from "../lineup";
import { FORMATS, type FormatId, type Score } from "../match-rules";
import { isName } from "../names";
import type { PointReason } from "../rally-rules";
import type { TeamId } from "../sides";

/**
 * Tăng lên khi đổi giao thức, để hai bản web khác nhau không ghép nhầm vào một trận.
 * Riêng khuôn của `hello` và `refuse` phải giữ nguyên mãi, vì hai bản khác nhau báo cho nhau bằng hai tin đó.
 */
export const PROTOCOL = 14;

export type Triple = [number, number, number];
/** Vị trí, vận tốc, độ xoáy và độ lắc của bóng ngay sau khi đổi hướng, theo hệ trục sân. */
export type WireLaunch = { p: Triple; v: Triple; s: Triple; f: number };
/** Tư thế của một người: vị trí, hướng, vận tốc, clip đang chạy và tay lấy đà. */
export type WirePose = {
  /** x, z, yaw, vx, vz, theo hệ trục riêng của đội người đó (nửa sân của đội là +X), giống hệt số đang giữ ở cả hai máy. */
  at: [number, number, number, number, number];
  /** Tên clip, thời điểm và tốc độ chạy; null khi đi lại tự do. */
  c: [string, number, number] | null;
  /** Độ cao đang bay và vận tốc theo trục đứng; null khi theo clip. */
  l: [number, number] | null;
  o: [string, number] | null;
};
/** Đủ để biết hai bên có cùng tỉ số và cùng người phát: điểm, set và số lần xoay vòng của hai đội, rồi đội phát. */
export type WireScore = [number, number, number, number, number, number, TeamId];
/** Đội thắng pha bóng và lý do. */
export type WireVerdict = [TeamId, PointReason];
/** Vệt bóng trên sàn theo máy đã phán quyết: x, z theo hệ trục sân, rồi vệt đó còn chạm vạch (trong sân) hay không. */
export type WireMark = [number, number, boolean];
/** `level` là trình độ đồng đội máy, chung cho cả hai đội để không bên nào có lợi. */
export type Rules = { size: TeamSize; format: FormatId; netHeight: "men" | "women"; level: BotLevel };

/**
 * Mọi toạ độ của bóng và mọi số đội đều theo hệ trục sân chung, không theo người gửi hay góc nhìn của ai:
 * chủ phòng là đội 0 ở nửa sân +X, khách là đội 1 ở nửa sân -X. Bên nhận dùng nguyên, không lật.
 * Tin nào cũng có thể lạc, nên điều gì bên kia buộc phải biết thì nằm trong `ping` hoặc `pose`,
 * hai tin được gửi lặp lại, chứ không chỉ báo một lần lúc nó xảy ra.
 */
export type NetBody =
  | { t: "hello"; v: number }
  | { t: "refuse"; to: string; why: "full" | "version" }
  | { t: "offer"; to: string; rules: Rules }
  /** `lineup` kèm ngoại hình và tên từng người, `kit` là đồng phục người gửi chọn cho đội mình. */
  | { t: "join"; lineup: Member[]; kit: Kit }
  | { t: "begin"; to: string; serve: TeamId; lineup: Member[]; kit: Kit }
  /** `away`: đang ở tab khác; `again`: muốn đấu lại sau trận này. */
  | { t: "ping"; n: number; away: boolean; again: boolean }
  | { t: "pong"; n: number }
  | { t: "bye" }
  /**
   * `s` là tỉ số của người gửi; `v` là phán quyết của pha `r`, null khi pha đó còn đang đấu;
   * `spot` là vệt bóng của pha đó trên máy người gửi, null khi bóng không chạm sàn trước lúc có phán quyết.
   */
  | { t: "pose"; r: number; s: WireScore; v: WireVerdict | null; spot: WireMark | null; a: WirePose[] }
  | { t: "toss"; r: number; q: number; o: number; b: WireLaunch }
  /**
   * `n`: đường bóng trước đó đã bay được bao nhiêu bước vật lý thì bị cú chạm này cắt ngang. Hai máy cùng chạm
   * một quả bóng (cùng `q`) thì cú có `n` nhỏ hơn là cú chạm trước và được giữ lại.
   */
  | { t: "hit"; r: number; q: number; n: number; o: number; k: string; b: WireLaunch; i: Triple; p: number; g: string | null; w: TeamId }
  | { t: "turn"; r: number; q: number; n: number; b: WireLaunch; w: TeamId; touch: boolean }
  | { t: "ask" }
  | { t: "state"; r: number; q: number; score: Score };
/**
 * `f` là mã ngẫu nhiên của người gửi trong phiên này, không phải danh tính. `m` là trận thứ mấy
 * trong phòng theo người gửi, để tin của trận cũ không lẫn vào trận đấu lại.
 */
export type NetMessage = NetBody & { f: string; m: number };

// ───── Kiểm tra dữ liệu nhận được ─────
// Ai biết mã phòng cũng gửi được tin, nên không tin bất cứ trường nào trước khi kiểm tra.

/** Trả về bản sao chỉ gồm những phần đã kiểm tra, hoặc undefined nếu sai khuôn. */
type Parse<T> = (value: unknown) => T | undefined;

const LIMIT = 1e4;
const only = <T>(check: (value: unknown) => boolean): Parse<T> => (value) => (check(value) ? (value as T) : undefined);
const aNumber = only<number>((value) => typeof value === "number" && Number.isFinite(value) && Math.abs(value) < LIMIT);
const countBelow = (max: number) => only<number>((value) => Number.isInteger(value) && (value as number) >= 0 && (value as number) < max);
const aCount = countBelow(1e6);
const aBoolean = only<boolean>((value) => typeof value === "boolean");
const oneOf = <T>(options: readonly T[]) => only<T>((value) => options.includes(value as T));
const text = (pattern: RegExp) => only<string>((value) => typeof value === "string" && pattern.test(value));
const orNull = <T>(parse: Parse<T>): Parse<T | null> => (value) => (value === null ? null : parse(value));
const tuple = <T extends unknown[]>(...parses: { [K in keyof T]: Parse<T[K]> }): Parse<T> => (value) => {
  if (!Array.isArray(value) || value.length !== parses.length) return undefined;
  const items = parses.map((parse, i) => parse(value[i]));
  return items.includes(undefined) ? undefined : (items as T);
};
const listOf = <T>(parse: Parse<T>, sizes: readonly number[]): Parse<T[]> => (value) => {
  if (!Array.isArray(value) || !sizes.includes(value.length)) return undefined;
  const items = value.map(parse);
  return items.includes(undefined) ? undefined : (items as T[]);
};
const shape = <T extends object>(fields: { [K in keyof T]: Parse<T[K]> }): Parse<T> => (value) => {
  if (typeof value !== "object" || value === null) return undefined;
  const result: Partial<T> = {};
  for (const name in fields) {
    const field = fields[name]((value as Record<string, unknown>)[name]);
    if (field === undefined) return undefined;
    result[name] = field;
  }
  return result as T;
};

const aTeam = oneOf<TeamId>([0, 1]);
const aPair = tuple<[number, number]>(aCount, aCount);
const aTriple = tuple<Triple>(aNumber, aNumber, aNumber);
const aPeer = text(/^[a-z0-9]{8,40}$/);
const aClip = text(/^[A-Z0-9]{2,6}$/i);
const aLaunch = shape<WireLaunch>({ p: aTriple, v: aTriple, s: aTriple, f: aNumber });
const aPose = shape<WirePose>({
  at: tuple<WirePose["at"]>(aNumber, aNumber, aNumber, aNumber, aNumber),
  c: orNull(tuple<[string, number, number]>(aClip, aNumber, aNumber)),
  l: orNull(tuple<[number, number]>(aNumber, aNumber)),
  o: orNull(tuple<[string, number]>(aClip, aNumber)),
});
const theRules = shape<Rules>({
  size: oneOf(TEAM_SIZES), format: oneOf(Object.keys(FORMATS) as FormatId[]), netHeight: oneOf(["men", "women"]), level: oneOf(Object.keys(BOT_LEVELS) as BotLevel[]),
});
/** Chỉ nhận dữ liệu mà hàm sửa lỗi của phần nhân vật không phải sửa gì, trừ việc đổi màu về chữ thường. */
const intact = <T extends object>(repair: (value: unknown) => T): Parse<T> => (value) => {
  if (typeof value !== "object" || value === null) return undefined;
  const repaired = repair(value);
  const given = value as Record<string, unknown>;
  const isIntact = Object.entries(repaired).every(([name, field]) => typeof given[name] === "string" && given[name].toLowerCase() === field);
  return isIntact ? repaired : undefined;
};
const aLook = intact<Look>(parseLook);
const aKit = intact<Kit>((value) => parseKit(value, HOME_KIT));
const aLevel = only<number>((value) => typeof value === "number" && value >= 0 && value <= 1);
const aMember = shape<Member>({
  number: only<number>((value) => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 99),
  role: oneOf<CourtRole>(["setter", "outside", "middle", "opposite"]),
  isHuman: aBoolean,
  look: aLook,
  name: only<string>(isName),
  attributes: shape<Attributes>({
    power: aLevel, accuracy: aLevel, jump: aLevel, speed: aLevel, reaction: aLevel, technique: aLevel, stamina: aLevel, defense: aLevel,
  }),
});
/** Người chơi tự chỉnh chỉ số nên bộ chỉ số của họ phải nằm trong giới hạn chung; cầu thủ máy thì được tuyển ngẫu nhiên. */
const aFairMember: Parse<Member> = (value) => {
  const member = aMember(value);
  return member && (!member.isHuman || isWithinBudget(member.attributes)) ? member : undefined;
};
const aLineup = listOf(aFairMember, TEAM_SIZES);
const aReason = oneOf<PointReason>([
  "kill", "ace", "block", "dropped", "out", "double", "fourTouches", "underNet", "outsideAntenna", "serveFault", "serveClock",
]);

const SHAPES: { [T in NetBody["t"]]: Parse<Omit<Extract<NetBody, { t: T }>, "t">> } = {
  hello: shape({ v: aCount }),
  refuse: shape({ to: aPeer, why: oneOf(["full", "version"]) }),
  offer: shape({ to: aPeer, rules: theRules }),
  join: shape({ lineup: aLineup, kit: aKit }),
  begin: shape({ to: aPeer, serve: aTeam, lineup: aLineup, kit: aKit }),
  ping: shape({ n: aCount, away: aBoolean, again: aBoolean }),
  pong: shape({ n: aCount }),
  bye: shape({}),
  pose: shape({
    r: aCount,
    s: tuple<WireScore>(aCount, aCount, aCount, aCount, aCount, aCount, aTeam),
    v: orNull(tuple<WireVerdict>(aTeam, aReason)),
    spot: orNull(tuple<WireMark>(aNumber, aNumber, aBoolean)),
    a: listOf(aPose, TEAM_SIZES),
  }),
  toss: shape({ r: aCount, q: aCount, o: aCount, b: aLaunch }),
  hit: shape({
    r: aCount, q: aCount, n: aCount, o: aCount, k: oneOf(["serve", "spike", "tip", "set", "receive", "dive", "block"]), b: aLaunch, i: aTriple, p: aNumber,
    g: orNull(oneOf(["perfect", "good", "early", "late"])), w: aTeam,
  }),
  turn: shape({ r: aCount, q: aCount, n: aCount, b: aLaunch, w: aTeam, touch: aBoolean }),
  ask: shape({}),
  state: shape({
    r: aCount,
    q: aCount,
    score: shape<Score>({ points: aPair, sets: aPair, history: listOf(aPair, [0, 1, 2, 3, 4, 5]), serving: aTeam, rotations: aPair, winner: orNull(aTeam) }),
  }),
};
const anEnvelope = shape({ t: oneOf(Object.keys(SHAPES) as NetBody["t"][]), f: aPeer, m: aCount });

/**
 * Trả về null nếu tin không đúng khuôn; tin hỏng hoặc bịa thì bỏ qua chứ không báo lỗi.
 * Trường lạ bị bỏ lại, để không thứ gì chưa kiểm tra lọt được vào giao diện.
 */
export function parseMessage(value: unknown): NetMessage | null {
  const envelope = anEnvelope(value);
  const body = envelope && SHAPES[envelope.t](value);
  return body ? ({ ...body, ...envelope } as NetMessage) : null;
}
