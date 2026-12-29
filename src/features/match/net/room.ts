import { HOME_KIT, type Kit } from "@/features/player/look";
import type { Member } from "../lineup";
import type { TeamId } from "../sides";
import type { MatchRelay } from "./match-relay";
import { parseMessage, PROTOCOL, type NetBody, type NetMessage, type Rules } from "./messages";

/** Đường truyền giữa hai máy. Chỉ cần giữ đúng thứ tự, không cần chắc chắn tới nơi. */
export interface Transport {
  send(message: NetMessage): void;
  onMessage: ((raw: unknown) => void) | null;
  /** Rớt mạng. Đường truyền vẫn tự nối lại cho tới khi bị đóng. */
  onFail: (() => void) | null;
  /** `onOpen` có thể chạy nhiều lần, mỗi lần nối lại được sau khi rớt mạng. */
  connect(onOpen: () => void): void;
  close(): void;
}

export type CloseReason = "notFound" | "full" | "left" | "failed" | "version";
export type RoomState =
  | { phase: "opening"; code: string }
  /** Đang đợi người kia: chủ phòng đợi khách, hoặc khách đợi chủ phòng trả lời. */
  | { phase: "waiting" | "joining"; code: string; isOnline: boolean }
  | {
      phase: "playing"; code: string;
      /** `away`: đối thủ chuyển sang tab khác; `lost`: không còn nhận được tin. */
      link: "good" | "away" | "lost";
      wantsRematch: { own: boolean; peer: boolean };
    }
  | { phase: "closed"; code: string; reason: CloseReason };

/** Đội hình và đồng phục của một bên, do chính bên đó chọn. */
export type Squad = { lineup: Member[]; kit: Kit };
/**
 * Hai máy nhận cùng một trận: `lineups`, `kits` và `firstServer` xếp theo số đội, chủ phòng là đội 0 và
 * khách là đội 1. Chỉ `team`, đội của máy này, là khác nhau.
 */
export type Begin = { rules: Rules; team: TeamId; lineups: readonly [Member[], Member[]]; kits: readonly [Kit, Kit]; firstServer: TeamId };

type Options = {
  code: string;
  transport: Transport;
  /** Thể thức do chủ phòng quyết định; khách để null và nhận từ chủ phòng. */
  rules: Rules | null;
};
type Handlers = {
  getSquad(rules: Rules): Squad;
  onBegin(begin: Begin): void;
};

const RETRY_MS = 1000;
/** Chờ kết nối, rồi chờ chủ phòng trả lời, mỗi việc lâu nhất chừng này. Gõ sai mã thì không ai trả lời. */
const SEARCH_MS = 8000;
const PING_MS = 2000;
const LOST_MS = 5000;
/** Bỏ các ký tự dễ đọc nhầm khi đọc mã cho nhau nghe. */
const CODE_LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;
export const CODE_PATTERN = new RegExp(`^[${CODE_LETTERS}]{${CODE_LENGTH}}$`);

const randomText = (letters: string, length: number) =>
  Array.from(crypto.getRandomValues(new Uint32Array(length)), (value) => letters[value % letters.length]).join("");
export const createRoomCode = () => randomText(CODE_LETTERS, CODE_LENGTH);

/** Phòng đấu hai người: ghép cặp, giữ nhịp kết nối, đấu lại. Diễn biến trận do `MatchRelay` lo. */
export class Room {
  state: RoomState;
  /** Mã ngẫu nhiên của phiên này, không chứa thông tin người dùng. */
  readonly id = randomText("abcdefghijklmnopqrstuvwxyz0123456789", 16);
  readonly isHost: boolean;

  private readonly listeners = new Set<() => void>();
  private readonly timers: ReturnType<typeof setInterval>[] = [];
  private openedAt = 0;
  private handlers: Handlers | null = null;
  private rules: Rules | null;
  private peer: string | null = null;
  /** Phần tử đầu là đội của máy này, phần tử sau là đội của đối thủ. */
  private squads: [Squad, Squad] = [{ lineup: [], kit: HOME_KIT }, { lineup: [], kit: HOME_KIT }];
  private beginMessage: Extract<NetBody, { t: "begin" }> | null = null;
  private round = 0;
  private relay: MatchRelay | null = null;
  private heardAt = 0;
  /** Trang này đang bị che. Nhớ lại cả khi chưa vào trận, để báo cho đối thủ ngay lúc trận bắt đầu. */
  private isAway = false;
  private isPeerAway = false;
  private roundTrip = 0.12;

  constructor(private readonly options: Options) {
    const { code, rules } = options;
    this.rules = rules;
    this.isHost = rules !== null;
    this.state = { phase: "opening", code };
  }

  open(handlers: Handlers) {
    const { transport, code } = this.options;
    this.handlers = handlers;
    this.openedAt = performance.now();
    transport.onMessage = (raw) => this.receive(raw);
    transport.onFail = () => {
      // Lúc còn đang mở phòng thì cứ để đường truyền tự thử lại; quá `SEARCH_MS` thì `retry` mới báo lỗi.
      const { state } = this;
      if (state.phase === "waiting" || state.phase === "joining") this.update({ ...state, isOnline: false });
    };
    transport.connect(() => {
      if (this.state.phase === "closed") return;
      // Vừa nối lại giữa trận: báo ngay mình còn ở đây hay đã sang tab khác.
      if (this.state.phase === "playing") return this.ping();
      // Kết nối chậm thì khách vẫn có đủ thời gian để tìm phòng.
      if (this.state.phase === "opening") this.openedAt = performance.now();
      this.update({ phase: this.isHost ? "waiting" : "joining", code, isOnline: true });
      this.retry();
    });
    this.timers.push(setInterval(() => this.retry(), RETRY_MS), setInterval(() => this.checkLink(), PING_MS));
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  getState = () => this.state;

  private update(state: RoomState) {
    this.state = state;
    this.listeners.forEach((listener) => listener());
  }

  send = (body: NetBody) => {
    this.options.transport.send({ ...body, f: this.id, m: this.round });
  };

  /** Gọi ngay sau khi trận bắt đầu, để tin về bóng và người được chuyển vào trận. */
  attach(relay: MatchRelay) {
    this.relay = relay;
    relay.roundTrip = this.roundTrip;
  }

  setAway(isAway: boolean) {
    this.isAway = isAway;
    if (this.state.phase === "playing") this.ping();
  }

  requestRematch() {
    if (this.state.phase !== "playing") return;
    this.update({ ...this.state, wantsRematch: { ...this.state.wantsRematch, own: true } });
    this.ping();
    this.tryRematch();
  }

  leave() {
    if (this.state.phase === "closed") return;
    this.send({ t: "bye" });
    this.close("left");
  }

  private close(reason: CloseReason) {
    if (this.state.phase === "closed") return;
    this.timers.forEach(clearInterval);
    this.relay = null;
    const { transport, code } = this.options;
    transport.onMessage = transport.onFail = null;
    transport.close();
    this.update({ phase: "closed", code, reason });
  }

  // ───── Ghép cặp ─────

  private retry() {
    const { state } = this;
    if (state.phase !== "opening" && state.phase !== "joining") return;
    if (performance.now() - this.openedAt > SEARCH_MS) return this.close(state.phase === "joining" && state.isOnline ? "notFound" : "failed");
    if (state.phase === "joining") this.send(this.peer ? { t: "join", ...this.squads[0] } : { t: "hello", v: PROTOCOL });
  }

  private receive(raw: unknown) {
    const message = parseMessage(raw);
    if (!message || message.f === this.id) return;
    if ("to" in message && message.to !== this.id) return;
    if (this.isHost) this.greet(message);
    else this.answer(message);
    if (message.f !== this.peer || this.state.phase !== "playing") return;

    this.heardAt = performance.now();
    switch (message.t) {
      case "ping":
        this.send({ t: "pong", n: message.n });
        this.isPeerAway = message.away;
        // Khách còn ở trận trước tức là tin bắt đầu trận này đã lạc.
        if (this.beginMessage && message.m < this.round) this.send(this.beginMessage);
        else if (message.m === this.round) this.setPeerWish(message.again);
        break;
      case "pong": {
        const seconds = (Math.round(performance.now()) % 1e6 - message.n) / 1000;
        if (seconds < 0 || seconds > 3) return;
        this.roundTrip += (seconds - this.roundTrip) * 0.3;
        if (this.relay) this.relay.roundTrip = this.roundTrip;
        break;
      }
      case "bye":
        return this.close("left");
      default:
        if (message.m === this.round) this.relay?.receive(message);
    }
    this.refreshLink();
  }

  /** Chủ phòng: nhận người đầu tiên, từ chối người thứ ba. */
  private greet(message: NetMessage) {
    const { f: from } = message;
    if (message.t !== "hello" && message.t !== "join") return;
    if (this.peer && this.peer !== from) return this.send({ t: "refuse", to: from, why: "full" });
    if (message.t === "hello") {
      if (message.v !== PROTOCOL) this.send({ t: "refuse", to: from, why: "version" });
      else if (this.rules) this.send({ t: "offer", to: from, rules: this.rules });
      return;
    }
    // Tin bắt đầu bị lạc thì khách xin lại; gửi đúng tin cũ chứ không mở trận mới.
    if (this.beginMessage) return this.send(this.beginMessage);
    if (this.state.phase !== "waiting" || !this.rules || message.lineup.length !== this.rules.size) return;
    this.peer = from;
    this.squads = [this.handlers!.getSquad(this.rules), { lineup: message.lineup, kit: message.kit }];
    this.startRound();
  }

  private answer(message: NetMessage) {
    if (message.t === "refuse" && this.state.phase === "joining") return this.close(message.why);
    if (message.t === "offer" && this.state.phase === "joining" && !this.peer) {
      this.peer = message.f;
      this.rules = message.rules;
      this.squads[0] = this.handlers!.getSquad(message.rules);
      return this.send({ t: "join", ...this.squads[0] });
    }
    if (message.t !== "begin" || message.f !== this.peer || message.m <= this.round || !this.rules) return;
    if (message.lineup.length !== this.rules.size) return;
    this.round = message.m;
    this.squads[1] = { lineup: message.lineup, kit: message.kit };
    this.begin(message.serve);
  }

  private startRound() {
    this.round++;
    // Đấu lại thì đổi quyền phát đầu tiên. Số đội dùng chung cho hai máy: 0 là chủ phòng.
    const serve: TeamId = this.round % 2 === 1 ? 0 : 1;
    this.beginMessage = { t: "begin", to: this.peer!, serve, ...this.squads[0] };
    this.send(this.beginMessage);
    this.begin(serve);
  }

  private begin(firstServer: TeamId) {
    this.heardAt = performance.now();
    this.relay = null;
    this.update({ phase: "playing", code: this.options.code, link: this.isPeerAway ? "away" : "good", wantsRematch: { own: false, peer: false } });
    this.ping();
    const [host, guest] = this.isHost ? this.squads : [this.squads[1], this.squads[0]];
    this.handlers!.onBegin({
      rules: this.rules!, team: this.isHost ? 0 : 1, lineups: [host.lineup, guest.lineup], kits: [host.kit, guest.kit], firstServer,
    });
  }

  private setPeerWish(peer: boolean) {
    if (this.state.phase !== "playing" || this.state.wantsRematch.peer === peer) return;
    this.update({ ...this.state, wantsRematch: { ...this.state.wantsRematch, peer } });
    this.tryRematch();
  }

  private tryRematch() {
    if (!this.isHost || this.state.phase !== "playing") return;
    const { own, peer } = this.state.wantsRematch;
    if (own && peer) this.startRound();
  }

  // ───── Giữ kết nối ─────

  /** Ngoài việc đo độ trễ còn nhắc lại mọi điều đối thủ cần biết, nên lạc một tin thì tin sau bù ngay. */
  private ping() {
    const again = this.state.phase === "playing" && this.state.wantsRematch.own;
    this.send({ t: "ping", n: Math.round(performance.now()) % 1e6, away: this.isAway, again });
  }

  private checkLink() {
    if (this.state.phase !== "playing") return;
    this.ping();
    this.refreshLink();
  }

  private refreshLink() {
    if (this.state.phase !== "playing") return;
    const isLost = performance.now() - this.heardAt > LOST_MS;
    const link = isLost ? "lost" : this.isPeerAway ? "away" : "good";
    if (link !== this.state.link) this.update({ ...this.state, link });
  }
}
