import { Vector3 } from "three";
import type { ClipDef, ContactBy, CourtPosition, Shot } from "@/features/player/clip-types";
import { getClip } from "@/features/player/clips";
import type { HitKind } from "@/features/vfx/events";
import { getRecovery, type Segment } from "@/features/gameplay/actor-motion";
import { getRootMotion, getTouchPoint } from "@/features/gameplay/clip-library";
import { compose, fromCourtPosition, toCourt, type Placement } from "@/features/gameplay/placement";

/** Bóng phải tới điểm `to` đúng lúc `start + duration`. */
type Flight = {
  start: number;
  duration: number;
  from: Vector3;
  to: Vector3;
  isToss?: boolean;
  /** Đồng đội vừa chuyền hoặc đỡ để bóng bay đi. */
  passer?: { actor: number; kind: HitKind };
};

export type BallPlan = {
  /** Cầm bóng từ đầu; `until` bỏ trống là giữ mãi. */
  hold?: { actor: number; by: ContactBy; until?: number };
  /** Bóng nằm sẵn trên sàn. */
  floor?: Vector3;
  flights: Flight[];
  contact?: { time: number; actor: number; by: ContactBy; kind: HitKind; shot?: Shot };
};

export type ActionPlan = {
  /** Phần tử đầu là nhân vật chính, còn lại là đồng đội. */
  actors: Segment[][];
  ball: BallPlan | null;
  duration: number;
};

const PREROLL = 0.35;
/** Bóng được chuyền tới tay chuyền hai trước khi họ chuyền tiếp. */
const PASS_TO_SETTER = { from: [5.6, 1, 0.4], time: 1.2 } as const;

const GROUP_KINDS = { attack: "spike", set: "set", receive: "receive", block: "block", serve: "serve", common: "receive", special: "spike" } as const;

function getHitKind({ id, group }: ClipDef, shot: Shot | undefined): HitKind {
  if (!shot) return "catch";
  if (["O11", "O12", "S10"].includes(id)) return "tip";
  if (["D05", "D06", "D07", "D08", "D09"].includes(id)) return "dive";
  return id === "E05" ? "receive" : GROUP_KINDS[group];
}

/** Chạy đà + động tác chính + đứng dậy. `start` và `from` là của động tác chính. */
function getSegments(def: ClipDef, from: Placement, start: number): Segment[] {
  const segments: Segment[] = [{ kind: "clip", def, start, rate: 1, from, fade: 0 }, ...getRecovery(def, from, start)];
  if (def.leadIn) {
    const lead = getClip(def.leadIn);
    const { x, z } = getRootMotion(lead, lead.duration);
    segments.unshift({
      kind: "clip", def: lead, start: start - lead.duration, rate: 1, fade: 0,
      from: { ...compose(from, { x: -x, z: -z, yaw: 0 }) },
    });
  }
  return segments;
}

/**
 * Xếp lịch cho một động tác tại vị trí thử: ai chạy lúc nào, bóng bay khi nào.
 * `isRival` là diễn ở sân bên kia, các toạ độ giao bóng được xoay nửa vòng.
 */
export function planAction(def: ClipDef, station: Placement, withBall = true, isRival = false): ActionPlan {
  const cast = [
    { def, from: station, start: 0 },
    ...(def.partners ?? []).map(({ clip, offset: [x, z], yaw = 0, delay = 0 }) => ({
      def: getClip(clip),
      from: compose(station, { x, z, yaw: (yaw * Math.PI) / 180 }),
      start: delay,
    })),
  ];
  const actors = cast.map((member) => getSegments(member.def, member.from, member.start));
  const ball = withBall && def.ball ? planBall(def, cast, isRival) : null;

  // Dời cả lịch để sự kiện sớm nhất rơi vào ngay sau khoảng chờ.
  const starts = [...actors.flat().map(({ start }) => start), ...(ball?.flights ?? []).map(({ start }) => start)];
  const shift = PREROLL - Math.min(...starts);
  for (const segment of actors.flat()) segment.start += shift;
  if (ball) {
    for (const flight of ball.flights) flight.start += shift;
    if (ball.hold?.until !== undefined) ball.hold.until += shift;
    if (ball.contact) ball.contact.time += shift;
  }
  const duration = Math.max(
    ...actors.flat().map((segment) => segment.start + (segment.kind === "clip" ? segment.def.duration : segment.duration)),
  );
  return { actors, ball, duration };
}

function planBall(def: ClipDef, cast: { def: ClipDef; from: Placement; start: number }[], isRival: boolean): BallPlan {
  const locate = (position: CourtPosition) => {
    const point = fromCourtPosition(position);
    return isRival ? point.set(-point.x, point.y, -point.z) : point;
  };
  const cue = def.ball ?? {};
  const hitter = Math.max(0, (def.partners ?? []).findIndex(({ hitsBall }) => hitsBall) + 1);
  const contact = cast[hitter].def.ball?.contact;
  const plan: BallPlan = { flights: [] };
  const touch = (actor: number, by: ContactBy, time: number) => toCourt(cast[actor].from, getTouchPoint(cast[actor].def, by, time));

  if (cue.hold) plan.hold = { actor: 0, by: cue.hold.by, until: cue.hold.release };
  if (!contact) return plan;

  const time = cast[hitter].start + contact.at;
  const target = touch(hitter, contact.by, contact.at);
  const shot = cue.shot ?? cast[hitter].def.ball?.shot;
  plan.contact = { time, actor: hitter, by: contact.by, kind: getHitKind(cast[hitter].def, shot), shot };

  if (cue.onFloor) {
    plan.floor = target;
  } else if (cue.hold?.release !== undefined) {
    const { by, release } = cue.hold;
    plan.flights.push({ start: release, duration: time - release, from: touch(0, by, release), to: target, isToss: true });
  } else if (cue.feed) {
    const { feed } = cue;
    const start = time - feed.time;
    // Đồng đội nào chạm bóng đúng lúc đường bóng xuất phát thì bóng đi từ tay người đó.
    const feeder = cast.findIndex(
      (member, i) => i !== hitter && member.def.ball?.contact && Math.abs(member.start + member.def.ball.contact.at - start) < 0.05,
    );
    const feederContact = cast[feeder]?.def.ball?.contact;
    const from = feederContact ? touch(feeder, feederContact.by, feederContact.at) : locate(feed.from);
    const setUp = feed.setUp ?? (feederContact ? PASS_TO_SETTER : undefined);
    if (setUp) plan.flights.push({ start: start - setUp.time, duration: setUp.time, from: locate(setUp.from), to: from });
    plan.flights.push({
      start, duration: feed.time, from, to: target,
      passer: feederContact && { actor: feeder, kind: getHitKind(cast[feeder].def, cast[feeder].def.ball?.shot) },
    });
  }
  return plan;
}
