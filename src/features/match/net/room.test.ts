import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AVERAGE_ATTRIBUTES } from "@/features/gameplay/attributes";
import { DEFAULT_LOOKS, getColorDistance, KIT_COLORS } from "@/features/player/look";
import { seededRandom } from "@/lib/random";
import { getWornKits, type Kits } from "../create-match";
import { buildLineup } from "../lineup";
import type { MatchRelay } from "./match-relay";
import { PROTOCOL, type NetMessage, type Rules } from "./messages";
import { CODE_PATTERN, createRoomCode, Room, type Begin, type Transport } from "./room";

const RULES: Rules = { size: 3, format: "quick", netHeight: "women", level: "hard" };

type Line = Transport & {
  /** Tin nào khớp thì lạc giữa đường. */
  isLost: (message: NetMessage) => boolean;
  drop(): void;
  reconnect(): void;
};

/** Kênh chung trong bộ nhớ: ai gửi thì mọi người khác đều nhận, giống Supabase Broadcast. */
function createHub() {
  const members = new Set<Transport>();
  return {
    join(): Line {
      let open = () => {};
      const transport: Line = {
        isLost: () => false,
        drop() {
          members.delete(transport);
          transport.onFail?.();
        },
        reconnect() {
          members.add(transport);
          open();
        },
        onMessage: null,
        onFail: null,
        send(message) {
          if (!members.has(transport) || transport.isLost(message)) return;
          const raw = JSON.stringify(message);
          setTimeout(() => {
            for (const other of members) if (other !== transport) other.onMessage?.(JSON.parse(raw));
          }, 40);
        },
        connect(onOpen) {
          open = onOpen;
          setTimeout(() => transport.reconnect(), 100);
        },
        close: () => void members.delete(transport),
      };
      return transport;
    },
  };
}

/** Người có seed lẻ chơi nhân vật nam, seed chẵn chơi nhân vật nữ; mỗi người một bộ đồng phục. */
const getSquad = (seed: number, size: Rules["size"]) => ({
  lineup: buildLineup(size, seededRandom(seed), { number: 10, role: "auto", attributes: AVERAGE_ATTRIBUTES, look: DEFAULT_LOOKS[seed % 2 === 1 ? "male" : "female"] }),
  kit: KIT_COLORS[seed % KIT_COLORS.length].kit,
});

function enter(transport: Transport, rules: Rules | null, seed: number) {
  const room = new Room({ code: "ABCDEF", transport, rules });
  const begins: Begin[] = [];
  room.open({ getSquad: ({ size }) => getSquad(seed, size), onBegin: (begin) => begins.push(begin) });
  return { room, begins };
}

/** Hai người đã vào trận. */
function pair() {
  const hub = createHub();
  const [hostLine, guestLine] = [hub.join(), hub.join()];
  const host = { ...enter(hostLine, RULES, 1), line: hostLine };
  const guest = { ...enter(guestLine, null, 2), line: guestLine };
  vi.advanceTimersByTime(2000);
  return { hub, host, guest };
}

/** Mọi tin gửi đi trong lúc `act` chạy đều lạc. */
function whileLosing(line: Line, act: () => void) {
  line.isLost = () => true;
  act();
  line.isLost = () => false;
}

describe("phòng đấu", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("mã phòng không có ký tự dễ nhầm", () => {
    for (let i = 0; i < 50; i++) expect(createRoomCode()).toMatch(CODE_PATTERN);
  });

  it("ghép hai người vào cùng một trận: cùng luật, cùng đội hình, cùng đội phát trước, chỉ khác đội của mỗi máy", () => {
    const hub = createHub();
    const host = enter(hub.join(), RULES, 1);
    vi.advanceTimersByTime(500);
    expect(host.room.state.phase).toBe("waiting");
    const guest = enter(hub.join(), null, 2);
    vi.advanceTimersByTime(1000);
    expect(host.begins).toHaveLength(1);
    expect(guest.begins).toHaveLength(1);
    expect(guest.begins[0].rules).toEqual(RULES);
    expect(guest.begins[0]).toEqual({ ...host.begins[0], team: 1 });
    expect(host.begins[0].team).toBe(0);
  });

  it("ngoại hình và đồng phục của mỗi bên sang tới bên kia nguyên vẹn, chủ phòng là đội 0 trên cả hai máy", () => {
    const hub = createHub();
    const host = enter(hub.join(), RULES, 1);
    const guest = enter(hub.join(), null, 2);
    vi.advanceTimersByTime(1500);
    const [hostSquad, guestSquad] = [getSquad(1, RULES.size), getSquad(2, RULES.size)];
    for (const { begins } of [host, guest]) {
      expect(begins[0]).toMatchObject({ lineups: [hostSquad.lineup, guestSquad.lineup], kits: [hostSquad.kit, guestSquad.kit] });
      // Mỗi đội theo nhân vật của người chơi đội đó: chủ phòng toàn nam, khách toàn nữ.
      expect(new Set(begins[0].lineups[0].map(({ look }) => look.body))).toEqual(new Set(["male"]));
      expect(new Set(begins[0].lineups[1].map(({ look }) => look.body))).toEqual(new Set(["female"]));
    }
  });

  it.each(KIT_COLORS)("hai người cùng chọn áo $label thì hai máy vẫn thấy cùng một màu áo: chủ phòng giữ bộ đã chọn, khách đổi sang bộ khác hẳn", ({ kit }) => {
    const hub = createHub();
    const squad = (seed: number, size: Rules["size"]) => ({ ...getSquad(seed, size), kit });
    const [hostRoom, guestRoom] = [new Room({ code: "ABCDEF", transport: hub.join(), rules: RULES }), new Room({ code: "ABCDEF", transport: hub.join(), rules: null })];
    const worn: Kits[] = [];
    hostRoom.open({ getSquad: ({ size }) => squad(1, size), onBegin: ({ kits }) => (worn[0] = getWornKits(kits)) });
    guestRoom.open({ getSquad: ({ size }) => squad(2, size), onBegin: ({ kits }) => (worn[1] = getWornKits(kits)) });
    vi.advanceTimersByTime(1500);
    expect(worn[1]).toEqual(worn[0]);
    expect(worn[0][0]).toEqual(kit);
    expect(getColorDistance(worn[0][0].jersey, worn[0][1].jersey)).toBeGreaterThanOrEqual(230);
  });

  it("khách vào trước chủ phòng vẫn ghép được", () => {
    const hub = createHub();
    const guest = enter(hub.join(), null, 2);
    vi.advanceTimersByTime(3000);
    const host = enter(hub.join(), RULES, 1);
    vi.advanceTimersByTime(2000);
    expect(guest.begins).toHaveLength(1);
    expect(host.begins).toHaveLength(1);
  });

  it("sai mã thì báo không thấy phòng", () => {
    const guest = enter(createHub().join(), null, 2);
    vi.advanceTimersByTime(10_000);
    expect(guest.room.state).toMatchObject({ phase: "closed", reason: "notFound" });
  });

  it("người thứ ba bị từ chối, trận đang đấu không bị ảnh hưởng", () => {
    const hub = createHub();
    const host = enter(hub.join(), RULES, 1);
    const guest = enter(hub.join(), null, 2);
    vi.advanceTimersByTime(2000);
    const third = enter(hub.join(), null, 3);
    vi.advanceTimersByTime(2000);
    expect(third.room.state).toMatchObject({ phase: "closed", reason: "full" });
    expect(third.begins).toHaveLength(0);
    expect(host.room.state).toMatchObject({ phase: "playing", link: "good" });
    expect(guest.room.state).toMatchObject({ phase: "playing", link: "good" });
  });

  it("chuyển tab thì bên kia được báo, quay lại thì chơi tiếp", () => {
    const hub = createHub();
    const host = enter(hub.join(), RULES, 1);
    const guest = enter(hub.join(), null, 2);
    vi.advanceTimersByTime(2000);
    guest.room.setAway(true);
    vi.advanceTimersByTime(100);
    expect(host.room.state).toMatchObject({ link: "away" });
    guest.room.setAway(false);
    vi.advanceTimersByTime(100);
    expect(host.room.state).toMatchObject({ link: "good" });
  });

  it("mất tin quá lâu thì báo mất kết nối, có tin lại thì nối tiếp", () => {
    const hub = createHub();
    const [hostLine, guestLine] = [hub.join(), hub.join()];
    const host = enter(hostLine, RULES, 1);
    enter(guestLine, null, 2);
    vi.advanceTimersByTime(2000);
    const { send } = guestLine;
    guestLine.send = () => {};
    vi.advanceTimersByTime(9000);
    expect(host.room.state).toMatchObject({ phase: "playing", link: "lost" });
    guestLine.send = send;
    vi.advanceTimersByTime(4000);
    expect(host.room.state).toMatchObject({ phase: "playing", link: "good" });
  });

  it("đấu lại chỉ khi cả hai đồng ý, và đổi đội phát trước", () => {
    const hub = createHub();
    const host = enter(hub.join(), RULES, 1);
    const guest = enter(hub.join(), null, 2);
    vi.advanceTimersByTime(2000);
    guest.room.requestRematch();
    vi.advanceTimersByTime(500);
    expect(host.begins).toHaveLength(1);
    expect(host.room.state).toMatchObject({ wantsRematch: { own: false, peer: true } });
    host.room.requestRematch();
    vi.advanceTimersByTime(500);
    expect(host.begins).toHaveLength(2);
    expect(guest.begins).toHaveLength(2);
    expect(host.begins[1].firstServer).toBe(1 - host.begins[0].firstServer);
    expect(guest.begins[1].firstServer).toBe(host.begins[1].firstServer);
  });

  it("lạc tin đã quay lại thì tin sau báo bù, không treo mãi", () => {
    const { host, guest } = pair();
    guest.room.setAway(true);
    vi.advanceTimersByTime(100);
    whileLosing(guest.line, () => guest.room.setAway(false));
    vi.advanceTimersByTime(100);
    expect(host.room.state).toMatchObject({ link: "away" });
    vi.advanceTimersByTime(2500);
    expect(host.room.state).toMatchObject({ link: "good" });
  });

  it("quay lại trong lúc rớt mạng thì nối lại được là báo ngay", () => {
    const { host, guest } = pair();
    guest.room.setAway(true);
    vi.advanceTimersByTime(100);
    guest.line.drop();
    guest.room.setAway(false);
    vi.advanceTimersByTime(4100);
    expect(host.room.state).toMatchObject({ link: "away" });
    guest.line.reconnect();
    vi.advanceTimersByTime(100);
    expect(host.room.state).toMatchObject({ link: "good" });
  });

  it("chủ phòng đang ở tab khác lúc khách vào thì khách được báo ngay", () => {
    const hub = createHub();
    const host = enter(hub.join(), RULES, 1);
    vi.advanceTimersByTime(500);
    host.room.setAway(true);
    vi.advanceTimersByTime(5000);
    const guest = enter(hub.join(), null, 2);
    vi.advanceTimersByTime(1000);
    expect(guest.begins).toHaveLength(1);
    expect(guest.room.state).toMatchObject({ phase: "playing", link: "away" });
    host.room.setAway(false);
    vi.advanceTimersByTime(100);
    expect(guest.room.state).toMatchObject({ phase: "playing", link: "good" });
  });

  it("đối thủ xin đấu lại rồi sang tab khác thì trận mới mở ra vẫn biết họ đang vắng", () => {
    const { host, guest } = pair();
    guest.room.requestRematch();
    guest.room.setAway(true);
    vi.advanceTimersByTime(100);
    host.room.requestRematch();
    expect(host.begins).toHaveLength(2);
    expect(host.room.state).toMatchObject({ link: "away" });
  });

  it.each(["host", "guest"] as const)("lạc lời xin đấu lại của %s thì vẫn đấu lại được", (first) => {
    const { host, guest } = pair();
    const players = { host, guest };
    whileLosing(players[first].line, () => players[first].room.requestRematch());
    vi.advanceTimersByTime(100);
    players[first === "host" ? "guest" : "host"].room.requestRematch();
    vi.advanceTimersByTime(3000);
    expect(host.begins).toHaveLength(2);
    expect(guest.begins).toHaveLength(2);
  });

  it("lạc tin bắt đầu trận đấu lại thì khách vẫn vào đúng trận đó", () => {
    const { host, guest } = pair();
    const relay = { receive: vi.fn(), roundTrip: 0 };
    guest.room.requestRematch();
    vi.advanceTimersByTime(100);
    whileLosing(host.line, () => host.room.requestRematch());
    host.room.attach(relay as unknown as MatchRelay);
    // Khách vẫn còn ở trận cũ: tin của trận đó không được lẫn vào trận mới.
    guest.room.send({ t: "ask" });
    vi.advanceTimersByTime(100);
    expect(guest.begins).toHaveLength(1);
    expect(relay.receive).not.toHaveBeenCalled();
    vi.advanceTimersByTime(3000);
    expect(host.begins).toHaveLength(2);
    expect(guest.begins).toHaveLength(2);
    expect(guest.begins[1].firstServer).toBe(host.begins[1].firstServer);
    guest.room.send({ t: "ask" });
    vi.advanceTimersByTime(100);
    expect(relay.receive).toHaveBeenCalledOnce();
  });

  it("đang chờ khách mà rớt mạng thì giữ phòng, nối lại xong mã cũ vẫn dùng được", () => {
    const hub = createHub();
    const line = hub.join();
    const host = enter(line, RULES, 1);
    vi.advanceTimersByTime(500);
    line.drop();
    expect(host.room.state).toMatchObject({ phase: "waiting", isOnline: false });
    vi.advanceTimersByTime(60_000);
    line.reconnect();
    expect(host.room.state).toMatchObject({ phase: "waiting", isOnline: true });
    const guest = enter(hub.join(), null, 2);
    vi.advanceTimersByTime(1000);
    expect(host.begins).toHaveLength(1);
    expect(guest.begins).toHaveLength(1);
  });

  it("lần nối đầu tiên hỏng thì tự thử lại, khách vẫn đủ thời gian tìm phòng", () => {
    const hub = createHub();
    enter(hub.join(), RULES, 1);
    const line = hub.join();
    line.connect = (onOpen) => void setTimeout(onOpen, 7000);
    const guest = enter(line, null, 2);
    vi.advanceTimersByTime(100);
    line.drop();
    expect(guest.room.state).toMatchObject({ phase: "opening" });
    vi.advanceTimersByTime(9000);
    expect(guest.room.state).toMatchObject({ phase: "joining" });
  });

  it("chưa vào được lần nào, hoặc đang tìm phòng mà mất mạng luôn, thì báo lỗi kết nối", () => {
    const hub = createHub();
    const [first, second] = [hub.join(), hub.join()];
    first.connect = () => {};
    const host = enter(first, RULES, 1);
    first.drop();
    vi.advanceTimersByTime(10_000);
    expect(host.room.state).toMatchObject({ phase: "closed", reason: "failed" });
    const guest = enter(second, null, 2);
    vi.advanceTimersByTime(500);
    second.drop();
    expect(guest.room.state).toMatchObject({ phase: "joining" });
    vi.advanceTimersByTime(10_000);
    expect(guest.room.state).toMatchObject({ phase: "closed", reason: "failed" });
  });

  it("khách dùng phiên bản khác thì được báo đúng lý do, phòng vẫn chờ người khác", () => {
    const hub = createHub();
    const host = enter(hub.join(), RULES, 1);
    const line = hub.join();
    const { send } = line;
    line.send = (message) => send(message.t === "hello" ? { ...message, v: PROTOCOL + 1 } : message);
    const stranger = enter(line, null, 2);
    vi.advanceTimersByTime(1000);
    expect(stranger.room.state).toMatchObject({ phase: "closed", reason: "version" });
    expect(host.room.state).toMatchObject({ phase: "waiting" });
    const guest = enter(hub.join(), null, 3);
    vi.advanceTimersByTime(1000);
    expect(guest.begins).toHaveLength(1);
  });

  it("đã rời phòng rồi mới nối được mạng thì phòng không mở lại", () => {
    const { room } = enter(createHub().join(), RULES, 1);
    room.leave();
    vi.advanceTimersByTime(1000);
    expect(room.state).toMatchObject({ phase: "closed" });
  });

  it("một bên rời phòng thì bên kia được báo", () => {
    const hub = createHub();
    const host = enter(hub.join(), RULES, 1);
    const guest = enter(hub.join(), null, 2);
    vi.advanceTimersByTime(2000);
    guest.room.leave();
    vi.advanceTimersByTime(100);
    expect(host.room.state).toMatchObject({ phase: "closed", reason: "left" });
  });
});
