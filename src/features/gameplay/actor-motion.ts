import { MathUtils, Vector3 } from "three";
import { FLOOR } from "@/features/arena/dimensions";
import type { ClipDef } from "@/features/player/clip-types";
import { getClip } from "@/features/player/clips";
import { getEndHeading, getRootMotion } from "./clip-library";
import { compose, FACING_NET, type Placement } from "./placement";
import type { Ease } from "./swing-ease";

/** Một đoạn trong chuỗi hành động, tính theo đồng hồ chung của sân thử. */
export type Segment =
  /** `home` là chỗ xuất phát của cú lao vừa xong: động tác đứng dậy không được trườn ra ngoài hàng rào tính từ đó. */
  | { kind: "clip"; def: ClipDef; start: number; rate: number; from: Placement; fade: number; liftScale?: number; home?: { x: number; z: number } }
  | { kind: "move"; start: number; duration: number; from: Placement; to: Placement; fade: number };

/** Lao người và ngã phải có động tác đứng dậy nối tiếp. */
export function getRecovery(def: ClipDef, from: Placement, start: number, rate = 1): Segment[] {
  if (def.ends !== "prone" && def.ends !== "seated") return [];
  const end = compose(from, getRootMotion(def, def.duration));
  end.yaw += getEndHeading(def);
  return [{ kind: "clip", def: getClip(def.ends === "prone" ? "A15" : "A15S"), start: start + def.duration / rate, rate: 1, from: end, fade: 0 }];
}

export type Layer = { def: ClipDef; time: number; weight: number };

const { clamp, damp } = MathUtils;
const DEFAULT_FADE = 0.16;
/** Thời gian clip nhảy quá mức này thì coi như đổi tư thế, cần trộn. */
const POSE_JUMP = 0.08;
const TURN_SPEED = { moving: 8, still: 4 };
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
/** Nhịp chân nhanh nhất, chu kỳ mỗi giây. Chỉ chạm tới khi chạy nhanh hơn hẳn mọi dáng có sẵn, ví dụ nước rút ngang. */
const MAX_CADENCE = 2.7;
/** Pha bắt đầu bước: chân dẫn đang đưa tới, sắp chạm đất; chân kia còn đạp phía sau. */
const FIRST_STEP = { left: 0.85, right: 0.35 };
/**
 * Ngả người theo gia tốc: xuất phát thì đổ tới trước, hãm lại thì ngả ra sau, cắt hướng thì nghiêng
 * vào trong. `perAccel` là rad cho mỗi m/s²; `response` là độ nhanh thân người theo kịp.
 */
const LEAN = { perAccel: 0.016, forward: 0.36, back: 0.2, side: 0.22, response: 15 };
/**
 * Dáng đi bộ chỉ dùng khi đã đi đều: tốc độ thật cách tốc độ muốn đi dưới `near` m/s. Đang tăng tốc
 * hay hãm đà thì trộn thẳng giữa thế sẵn sàng và dáng chạy để người giữ thấp, không đứng thẳng dậy
 * rồi mới chạy. `response` là tốc độ đổi qua lại, 1/giây: rời dáng đi bộ nhanh hơn thế thì người đang
 * đi thẳng lưng sụp xuống thế sẵn sàng trong vài khung hình.
 */
const STROLL = { near: 0.5, response: 8 };
/**
 * Cắt hướng: gia tốc ngang so với hướng đang chạy vượt `accel` (m/s²) khi đang nhanh hơn `speed` thì
 * chân phía ngoài phải đang trụ để đạp. `stance` là phần đầu pha trụ còn đủ thời gian đạp. Nhanh hơn
 * `sprint` là đang chạy nước rút: người xoay hẳn theo hướng chạy nên giữ nguyên nhịp chân, đổi pha lúc
 * tay đang đánh mạnh chỉ làm tay khựng lại một khung hình rồi vọt lên đuổi.
 */
const CUT = { accel: 16, sideways: 0.5, speed: 2, sprint: 5.2, stance: 0.5, plantAt: 0.06, fade: 0.14, rearm: 0.35 };
/** Xoay người tại chỗ: nhanh hơn `from` rad/s thì bắt đầu đổi chân, tới `full` là đổi chân hẳn. */
const PIVOT = { from: 0.5, full: 2, response: 12, start: { left: 0.1, right: 0.6 } };
const PIVOT_CLIP = getClip("A24");
/** Phần pha trụ của dáng chạy ngắn nhất: trong khoảng này mọi dáng đều đang đặt cùng một chân trên sàn. */
const SHARED_STANCE = 0.26;
/** Mất hơn `drop` m/s chỉ trong một nhịp vật lý là bị chặn đứng chứ không phải hãm đà; `fade` giây để tư thế trôi nốt. */
const HALT = { drop: 0.8, fade: 0.2 };
/**
 * Dáng chạy được chọn theo một vận tốc chỉ để hiển thị. Vận tốc thật mất rất nhanh khi hãm đà hay đổi
 * chiều (chạy ngang rồi bấm ngược lại là hết đà sau bốn khung hình); trộn dáng theo đúng nó thì tư thế
 * sụp từ chạy về đứng trong vài khung hình. Phần tốc độ vừa mất dọc theo hướng đang chạy vì thế được
 * giữ lại cho dáng chạy rồi tan dần với nhịp này (1/giây); tăng tốc và rẽ ngang thì theo ngay nên bước
 * đầu tiên không trễ. Nhịp chân vẫn tính theo vận tốc thật nên bàn chân không trượt thêm.
 */
const MOMENTUM = 10;

export type Reaction = "celebrate" | "victory" | "disappointed";
/** Mỗi cảm xúc có vài động tác, chọn theo chỗ đứng để cả đội không diễn giống hệt nhau. */
const REACTIONS: Record<Reaction, string[]> = { celebrate: ["A16", "E08"], victory: ["E12", "A16"], disappointed: ["A17", "E13"] };
const REACTION_FADE = 0.25;

/**
 * Mỗi hướng một dãy dáng đi từ chậm tới nhanh; `sprint` là dáng chỉ dùng khi vượt tốc độ chạy thường,
 * `stroll` là dáng đi bộ thẳng lưng chỉ dùng khi thong thả. Clip phải (lật từ trái) lệch nửa chu kỳ
 * để mọi dáng luôn cùng nhịp chân: chân trái chạm đất ở pha 0.
 */
const DIRECTIONS: { ids: string[]; stroll?: string; sprint?: string; phase?: number }[] = [
  { ids: ["A05"], stroll: "A03", sprint: "A19" }, { ids: ["A20"] }, { ids: ["A09", "A07"] }, { ids: ["A22"] }, { ids: ["A06"], stroll: "A04" },
  { ids: ["A23"], phase: 0.5 }, { ids: ["A09R", "A08"], phase: 0.5 }, { ids: ["A21"], phase: 0.5 },
];

/** Dáng đi dùng khi điều khiển tự do, kèm vận tốc [sang trái, tới trước] mà clip được dựng cho. */
export const GAITS: { def: ClipDef; phase: number; left: number; forward: number; speed: number }[] = [];

/**
 * Các hướng xếp theo góc tăng dần. `pace` là tốc độ chạy thường của hướng đó; `chain` là chỉ số trong
 * GAITS, từ chậm tới nhanh; `strolling` là dãy ấy có thêm dáng đi bộ.
 */
const FAN = DIRECTIONS.map(({ ids, stroll, sprint, phase = 0 }) => {
  const add = (id: string) => {
    const def = getClip(id);
    const [left, forward] = def.velocity ?? [0, 0];
    return GAITS.push({ def, phase, left, forward, speed: Math.hypot(left, forward) }) - 1;
  };
  const chain = [...ids, ...(sprint ? [sprint] : [])].map(add);
  const { left, forward, speed } = GAITS[chain[0]];
  const pace = GAITS[chain[ids.length - 1]].speed;
  return { angle: Math.atan2(left, forward), left: left / speed, forward: forward / speed, pace, chain, strolling: stroll ? [add(stroll), ...chain] : chain };
}).sort((a, b) => a.angle - b.angle);

/** Phần `share` của trọng số chia cho dãy dáng đi của một hướng, tại tốc độ `speed` dọc hướng đó. */
function addChain(out: number[], chain: number[], share: number, speed: number) {
  let below = -1;
  for (let i = 0; i < chain.length; i++) if (GAITS[chain[i]].speed <= speed) below = chain[i];
  const above = chain[chain.indexOf(below) + 1];
  if (above === undefined) {
    out[below + 1] += share;
    return;
  }
  const from = below < 0 ? 0 : GAITS[below].speed;
  const t = (speed - from) / (GAITS[above].speed - from);
  out[below + 1] += share * (1 - t);
  out[above + 1] += share * t;
}

/** Phần `share` dành cho một hướng, chia giữa dãy chạy và dãy có dáng đi bộ theo `stroll`. */
function addDirection(out: number[], { pace, chain, strolling }: (typeof FAN)[number], share: number, effort: number, stroll: number) {
  addChain(out, chain, share * (1 - stroll), effort * pace);
  if (stroll > 0) addChain(out, strolling, share * stroll, effort * pace);
}

/**
 * Trọng số trộn theo vận tốc so với hướng mặt: phần tử đầu là đứng yên, tiếp theo là từng dáng trong
 * GAITS. Vận tốc nằm giữa hai hướng nào thì chỉ trộn dáng của hai hướng đó, mỗi hướng lấy đúng tốc
 * độ ứng với cùng một mức gắng sức, nên tổng vận tốc của các dáng được trộn bằng đúng vận tốc thật
 * (trong tầm chạy thường) và bước chân không ngắn lại khi đi chéo. `stroll` từ 0 tới 1 là phần dùng
 * dáng đi bộ ở tốc độ thấp: 0 thì từ tư thế sẵn sàng vào thẳng dáng chạy, người giữ thấp như lúc
 * xuất phát và hãm đà. Ghi vào `out` để khỏi cấp phát.
 */
export function getGaitWeights(left: number, forward: number, stroll = 0, out: number[] = []) {
  out.length = GAITS.length + 1;
  out.fill(0);
  if (Math.hypot(left, forward) < 1e-6) {
    out[0] = 1;
    return out;
  }
  const angle = Math.atan2(left, forward);
  let sector = FAN.length - 1;
  for (let i = 0; i < FAN.length; i++) if (FAN[i].angle <= angle) sector = i;
  const a = FAN[sector];
  const b = FAN[(sector + 1) % FAN.length];
  const det = a.left * b.forward - a.forward * b.left;
  const alongA = Math.max(0, (left * b.forward - forward * b.left) / det);
  const alongB = Math.max(0, (a.left * forward - a.forward * left) / det);
  const effort = alongA / a.pace + alongB / b.pace;
  addDirection(out, a, alongA / a.pace / effort, effort, stroll);
  addDirection(out, b, alongB / b.pace / effort, effort, stroll);
  return out;
}

const LOOP_RADIUS = 2.6;
const LOOP_CENTER = { x: 5.4, z: 0 };

/** Clip di chuyển lặp vô hạn nên chạy theo vòng tròn để không ra khỏi sân. */
function placeOnLoop([left, forward]: readonly [number, number], elapsed: number): Placement {
  const speed = Math.hypot(left, forward);
  const yaw = FACING_NET + (speed / LOOP_RADIUS) * elapsed;
  const heading = yaw + Math.atan2(left, forward);
  return {
    x: LOOP_CENTER.x - Math.cos(heading) * LOOP_RADIUS,
    z: LOOP_CENTER.z + Math.sin(heading) * LOOP_RADIUS,
    yaw,
  };
}

/**
 * Giới hạn đi lại: nửa sân nhà và vùng tự do quanh nó, không chui qua lưới. Tính từ hàng rào quanh sàn
 * nên vùng tự do rộng tới đâu thì chạy được tới đó: cách rào cuối sân 0,4 m, rào bên 1,1 m.
 */
export const BOUNDS = { minX: 0.42, maxX: FLOOR.length / 2 - 0.4, maxZ: FLOOR.width / 2 - 1.1 };
const ACCELERATION = 9;
/**
 * Tốc độ tối đa theo hướng, m/s: lên lưới, lùi về, ngang sân. Rảnh tay mà lùi về (`run`) thì quay hẳn người lại
 * chạy, nên nhanh như lúc lên lưới; đang giữ chuột lấy lực (`guard`) thì mặt vẫn nhìn bóng, lùi là đi giật lùi
 * nên chậm. Chạy nước rút thì quay người theo hướng chạy, nên hướng nào cũng nhanh như nhau.
 */
export const SPEEDS = {
  run: { forward: 5, backward: 5, side: 4 },
  guard: { forward: 5, backward: 3, side: 4 },
  sprint: { forward: 6.4, backward: 6.4, side: 6.4 },
  crouch: { forward: 2.2, backward: 1.8, side: 2.2 },
};
export type Gait = keyof typeof SPEEDS;

/** Không cho đi ra ngoài giới hạn; đang ở ngoài sẵn thì chỉ được đi vào, không bị giật về. */
export function stepInBounds(at: { x: number; z: number }, dx: number, dz: number) {
  at.x = clamp(at.x + dx, Math.min(BOUNDS.minX, at.x), Math.max(BOUNDS.maxX, at.x));
  at.z = clamp(at.z + dz, Math.min(-BOUNDS.maxZ, at.z), Math.max(BOUNDS.maxZ, at.z));
}

/** Chỗ thân người sau `seconds` giây nếu cứ trôi theo đà nhảy: tới giới hạn sân thì dừng, không tính tiếp sang bên kia lưới. */
export function glide({ x, z }: { x: number; z: number }, velocity: { x: number; z: number }, seconds: number) {
  const at = { x, z };
  stepInBounds(at, velocity.x * seconds, velocity.z * seconds);
  return at;
}

/**
 * Lao, trượt được trườn quá giới hạn đi lại một chút nhưng phải dừng trước hàng rào (ở mép sàn),
 * nếu không lao vài lần liền là xuyên rào ra khán đài.
 */
const SLIDE_BOUNDS = { maxX: FLOOR.length / 2 - 0.2, maxZ: FLOOR.width / 2 - 0.3 };

/** Giữ chỗ nằm sau cú lao ở trong hàng rào. Xuất phát từ ngoài sẵn (`from`) thì chỉ được vào, không bị giật về. */
export function keepInsideBarrier(spot: { x: number; z: number }, from: { x: number; z: number }) {
  spot.x = Math.min(spot.x, Math.max(from.x, SLIDE_BOUNDS.maxX));
  spot.z = clamp(spot.z, Math.min(from.z, -SLIDE_BOUNDS.maxZ), Math.max(from.z, SLIDE_BOUNDS.maxZ));
}

/**
 * Chuyển động của một nhân vật, không phụ thuộc phần hiển thị. Mỗi thời điểm
 * cho ra vị trí gốc và danh sách clip kèm trọng số để bộ hiển thị trộn.
 */
export class ActorMotion {
  readonly placement: Placement = { x: 6, z: 0, yaw: FACING_NET };
  readonly velocity = new Vector3();
  layers: Layer[] = [];
  /** Tăng mỗi khi đổi động tác, để phần hiển thị chụp lại tư thế cũ mà trộn. */
  cut = 0;
  fade = 0;
  cutAt = 0;
  /** Hệ số độ cao cú nhảy, dùng khi phải với bóng cao hơn hoặc thấp hơn mẫu. */
  liftScale = 1;
  /** Độ cao đang bay do cú nhảy của người chơi quyết định; null là theo clip. */
  airLift: number | null = null;
  /** Tay và thân lấy theo clip này trong khi chân vẫn đi lại, dùng lúc lấy đà. `ease`: lực còn nhẹ thì giương tay nông hơn. */
  overlay: { def: ClipDef; time: number; ease?: Ease } | null = null;
  /** Clip do bộ điều khiển đặt đang được vung nhẹ tay theo lực; null là diễn đúng mẫu. */
  ease: Ease | null = null;
  /** Hướng người quay về khi đi lại. */
  facing = FACING_NET;
  /** Clip nghỉ khi đứng yên. */
  rest = getClip("A02");
  /** Thân người ngả theo gia tốc khi đi lại tự do, rad: tới trước và sang trái là dương. Chỉ để hiển thị. */
  readonly lean = { forward: 0, left: 0 };

  private segments: Segment[] = [];
  private active: Segment | null = null;
  private loop: { def: ClipDef; start: number } | null = null;
  private phase = 0;
  private wanted = { x: 0, z: 0 };
  private puppet: { def: ClipDef; time: number } | null = null;
  private reaction: { def: ClipDef; start: number } | null = null;
  private readonly weights: number[] = [];
  private readonly pool: Layer[] = [];
  /** Vận tốc ở bước trước, để đo gia tốc; `hasHistory` tắt khi vừa rời một động tác hoặc bị dời chỗ. */
  private readonly lastVelocity = { x: 0, z: 0 };
  private hasHistory = false;
  private wasIdle = true;
  private cutReadyAt = 0;
  private turnRate = 0;
  private pivot = 0;
  private pivotPhase = 0;
  /** Phần dùng dáng đi bộ ở tốc độ thấp, 0 tới 1. */
  private stroll = 0;
  /** Phần đà dáng chạy còn giữ, cộng vào vận tốc thật khi trộn dáng (m/s, hệ sân); xem MOMENTUM. */
  private readonly kept = { x: 0, z: 0 };
  /** Chuyển tiếp của đoạn kế tiếp dài ít nhất chừng này, dùng khi nó cắt ngang một động tác cảm xúc. */
  private minFade = 0;

  get isBusy() {
    return this.segments.length > 0 || this.puppet !== null;
  }

  get wantsToMove() {
    return this.wanted.x !== 0 || this.wanted.z !== 0;
  }

  get isLooping() {
    return this.loop !== null;
  }

  /** Đang diễn động tác cảm xúc; mọi lệnh khác đều cắt ngang được. */
  get isReacting() {
    return this.reaction !== null;
  }

  /** Clip đang chạy và thời điểm trong clip, null khi đang đi lại tự do. */
  get current(): { def: ClipDef; time: number } | null {
    return this.puppet || this.loop || this.reaction || this.active?.kind === "clip" ? this.layers[0] : null;
  }

  get endsAt() {
    const last = this.segments.at(-1);
    if (!last) return 0;
    return last.start + (last.kind === "move" ? last.duration : last.def.duration / last.rate);
  }

  play(segments: Segment[]) {
    this.minFade = this.reaction ? REACTION_FADE : 0;
    this.loop = null;
    this.puppet = null;
    this.reaction = null;
    this.ease = null;
    this.airLift = null;
    this.segments = segments;
    this.active = null;
    this.velocity.set(0, 0, 0);
  }

  /**
   * Bộ điều khiển người chơi đặt thẳng clip và thời điểm trong clip, còn vị trí
   * thì tự ghi vào `placement`. Đổi clip hoặc nhảy cóc thời gian thì trộn mượt.
   * `ease` chỉ đổi dáng tay và thân trên màn hình, không đổi thời điểm hay chỗ đứng.
   */
  pose(def: ClipDef, clipTime: number, time: number, fade: number, ease: Ease | null = null) {
    const last = this.puppet;
    // Đang mừng điểm giữa không trung mà bật nhảy hay lao người: chuyển tiếp ngắn của lệnh ấy sẽ giật người xuống sàn.
    if (!last || last.def !== def || Math.abs(clipTime - last.time) > POSE_JUMP) this.startFade(time, this.reaction ? Math.max(fade, REACTION_FADE) : fade);
    this.segments = [];
    this.active = null;
    this.loop = null;
    this.reaction = null;
    if (last) {
      last.def = def;
      last.time = clipTime;
    } else this.puppet = { def, time: clipTime };
    this.ease = ease;
  }

  playLoop(def: ClipDef, from: Placement, time: number, fade = 0) {
    this.segments = [];
    this.puppet = null;
    this.reaction = null;
    this.ease = null;
    this.active = null;
    this.velocity.set(0, 0, 0);
    this.loop = { def, start: time };
    Object.assign(this.placement, from);
    this.startFade(time, fade);
  }

  /** Dừng hành động, trở lại trạng thái đi lại tự do. */
  release(time: number, fade = 0.25) {
    if (!this.loop && !this.isBusy && !this.reaction) return;
    this.loop = null;
    this.segments = [];
    this.active = null;
    this.puppet = null;
    this.reaction = null;
    this.ease = null;
    this.airLift = null;
    this.liftScale = 1;
    this.startFade(time, fade);
  }

  /**
   * Diễn động tác cảm xúc toàn thân khi đang rảnh; đang bận, đang đi hoặc đang lấy lực thì bỏ qua.
   * Không tính là bận: lệnh đi, lấy lực, ra đòn hay chuỗi động tác mới đều cắt ngang nó một cách mượt.
   */
  react(kind: Reaction, now: number) {
    if (this.isBusy || this.loop || this.wantsToMove || this.overlay) return;
    const options = REACTIONS[kind];
    const { x, z } = this.placement;
    const pick = Math.abs(Math.round(x * 7 + z * 13)) % options.length;
    this.reaction = { def: getClip(options[pick]), start: now };
    this.velocity.set(0, 0, 0);
    this.startFade(now, REACTION_FADE);
  }

  /** Vận tốc mong muốn theo hệ trục sân, m/s. */
  steer(x: number, z: number) {
    this.wanted.x = x;
    this.wanted.z = z;
  }

  /** Hướng đi theo hệ trục sân, mỗi trục từ -1 đến 1; `pace` nhân với tốc độ tối đa. */
  run(x: number, z: number, gait: Gait = "run", pace = 1) {
    const { forward, backward, side } = SPEEDS[gait];
    const scale = pace / Math.max(1, Math.hypot(x, z));
    this.steer(x * scale * (x < 0 ? forward : backward), z * scale * side);
  }

  moveTo(placement: Placement) {
    Object.assign(this.placement, placement);
    this.velocity.set(0, 0, 0);
    this.hasHistory = false;
  }

  update(time: number, dt: number) {
    this.turnRate = 0;
    if (this.puppet) return this.show(this.puppet.def, this.puppet.time, dt);
    if (this.loop) return this.updateLoop(this.loop, time, dt);
    let next: Segment | undefined;
    for (let i = this.segments.length - 1; i >= 0 && !next; i--) if (this.segments[i].start <= time + 1e-6) next = this.segments[i];
    if (next && time >= this.endsAt) {
      this.finish(next, time);
    } else if (next) {
      if (next !== this.active) this.enter(next, time);
      return this.updateSegment(next, time, dt);
    } else if (this.segments.length > 0) {
      // Chưa tới lượt: đứng chờ ở vị trí xuất phát.
      Object.assign(this.placement, this.segments[0].from);
    } else {
      this.walk(dt);
      if (this.reaction && this.updateReaction(this.reaction, time, dt)) return;
    }
    this.blendGaits(time, dt);
  }

  private startFade(time: number, fade: number) {
    this.cut++;
    this.fade = fade;
    this.cutAt = time;
  }

  /**
   * Một clip toàn thân chiếm hết trọng số. Lớp được dùng lại để mỗi bước vật lý không cấp phát.
   * Thân người thôi ngả theo gia tốc, và lần đi lại kế tiếp bắt đầu bằng bước đầu tiên.
   */
  private show(def: ClipDef, time: number, dt: number) {
    this.layers.length = 0;
    this.addLayer(def, time, 1);
    this.lean.forward = damp(this.lean.forward, 0, LEAN.response, dt);
    this.lean.left = damp(this.lean.left, 0, LEAN.response, dt);
    this.hasHistory = false;
    this.wasIdle = true;
    this.pivot = 0;
  }

  private addLayer(def: ClipDef, time: number, weight: number) {
    const layer = (this.pool[this.layers.length] ??= { def, time, weight });
    layer.def = def;
    layer.time = time;
    layer.weight = weight;
    this.layers.push(layer);
  }

  /** Clip kết thúc trong tư thế đứng thẳng thì nghỉ ở dáng đứng, còn lại thì về tư thế sẵn sàng. */
  private restAfter(def: ClipDef) {
    const hips = def.keys.map(([, pose]) => pose.hips).filter(Boolean).at(-1);
    this.rest = getClip((hips?.[1] ?? 0) > 0.95 ? "A01" : "A02");
  }

  private enter(segment: Segment, time: number) {
    this.active = segment;
    this.liftScale = segment.kind === "clip" ? (segment.liftScale ?? 1) : 1;
    this.startFade(time, Math.max(segment.fade, this.minFade));
    this.minFade = 0;
  }

  private finish(last: Segment, time: number) {
    if (last.kind === "clip") {
      this.restAfter(last.def);
      Object.assign(this.placement, compose(last.from, getRootMotion(last.def, last.def.duration)));
      if (last.home) keepInsideBarrier(this.placement, last.home);
    }
    // Đưa góc về khoảng một vòng để lần xoay kế tiếp đi đường ngắn.
    this.placement.yaw = Math.atan2(Math.sin(this.placement.yaw), Math.cos(this.placement.yaw));
    this.release(time, DEFAULT_FADE);
  }

  /** Trả về true khi động tác cảm xúc còn đang diễn. Muốn đi hoặc bắt đầu lấy lực là thôi ngay. */
  private updateReaction({ def, start }: { def: ClipDef; start: number }, time: number, dt: number) {
    const clipTime = time - start;
    const isCancelled = this.wantsToMove || this.overlay !== null;
    if (!isCancelled && clipTime < def.duration) {
      this.show(def, Math.max(0, clipTime), dt);
      return true;
    }
    if (!isCancelled) this.restAfter(def);
    this.reaction = null;
    this.startFade(time, isCancelled ? REACTION_FADE : DEFAULT_FADE);
    return false;
  }

  private updateLoop({ def, start }: { def: ClipDef; start: number }, time: number, dt: number) {
    if (def.velocity) Object.assign(this.placement, placeOnLoop(def.velocity, time - start));
    this.show(def, (time - start) % def.duration, dt);
  }

  private updateSegment(segment: Segment, time: number, dt: number) {
    if (segment.kind === "clip") {
      const clipTime = Math.min((time - segment.start) * segment.rate, segment.def.duration);
      Object.assign(this.placement, compose(segment.from, getRootMotion(segment.def, clipTime)));
      if (segment.home) keepInsideBarrier(this.placement, segment.home);
      return this.show(segment.def, clipTime, dt);
    }
    const { from, to, start, duration } = segment;
    const t = clamp((time - start) / duration, 0, 1);
    this.velocity.set((to.x - from.x) / duration, 0, (to.z - from.z) / duration);
    this.placement.x = MathUtils.lerp(from.x, to.x, t);
    this.placement.z = MathUtils.lerp(from.z, to.z, t);
    this.placement.yaw = from.yaw + (to.yaw - from.yaw) * Math.min(1, t * 2);
    this.blendGaits(time, dt);
  }

  private walk(dt: number) {
    const { placement, velocity, wanted } = this;
    velocity.x = damp(velocity.x, wanted.x, ACCELERATION, dt);
    velocity.z = damp(velocity.z, wanted.z, ACCELERATION, dt);
    if (velocity.lengthSq() < 1e-4 && wanted.x === 0 && wanted.z === 0) velocity.set(0, 0, 0);
    const x = placement.x + velocity.x * dt;
    const z = placement.z + velocity.z * dt;
    stepInBounds(placement, velocity.x * dt, velocity.z * dt);
    // Bị lưới hoặc mép khu tự do chặn lại thì hết đà theo hướng đó: không chạy tại chỗ, cú nhảy sau đó không mang đà ảo.
    if (placement.x !== x) velocity.x = 0;
    if (placement.z !== z) velocity.z = 0;
    const speed = velocity.lengthSq() > 0.05 || this.overlay ? TURN_SPEED.moving : TURN_SPEED.still;
    // Quay theo đường ngắn nhất, và giữ góc quanh hướng nhìn lưới để động tác kế tiếp không xoay cả vòng.
    const turn = wrap(this.facing - placement.yaw) * (1 - Math.exp(-speed * dt));
    this.turnRate = dt > 0 ? turn / dt : 0;
    placement.yaw = FACING_NET + wrap(placement.yaw + turn - FACING_NET);
  }

  /** Gia tốc theo hướng mặt làm thân người ngả theo, và báo lúc cắt hướng để chân ngoài kịp trụ. */
  private noticeAcceleration(left: number, forward: number, time: number, dt: number) {
    const { velocity, lastVelocity, lean, placement: { yaw } } = this;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const rate = this.hasHistory && dt > 0 ? 1 / dt : 0;
    const ax = (velocity.x - lastVelocity.x) * rate;
    const az = (velocity.z - lastVelocity.z) * rate;
    const aLeft = ax * cos - az * sin;
    const aForward = ax * sin + az * cos;
    // Bị lưới hay mép sân chặn đứng thì vận tốc mất trong một nhịp: cho dáng chạy trôi nốt vào thế đứng thay vì bật sang tức thì.
    if (this.hasHistory && Math.hypot(velocity.x - lastVelocity.x, velocity.z - lastVelocity.z) > HALT.drop) this.startFade(time, HALT.fade);
    lastVelocity.x = velocity.x;
    lastVelocity.z = velocity.z;
    this.hasHistory = true;
    lean.forward = damp(lean.forward, clamp(aForward * LEAN.perAccel, -LEAN.back, LEAN.forward), LEAN.response, dt);
    lean.left = damp(lean.left, clamp(aLeft * LEAN.perAccel, -LEAN.side, LEAN.side), LEAN.response, dt);

    const speed = Math.hypot(left, forward);
    if (speed < CUT.speed || time < this.cutReadyAt) return;
    // Phần gia tốc vuông góc với hướng đang chạy; chỉ tính là cắt hướng khi nó đẩy người sang hẳn một bên thân.
    const along = (aLeft * left + aForward * forward) / (speed * speed);
    const acrossLeft = aLeft - along * left;
    const acrossForward = aForward - along * forward;
    const across = Math.hypot(acrossLeft, acrossForward);
    if (across < CUT.accel || Math.abs(acrossLeft) < across * CUT.sideways) return;
    this.cutReadyAt = time + CUT.rearm;
    if (speed > CUT.sprint) return;
    // Đẩy người sang trái thì chân phải (phía ngoài) phải đang trụ, và ngược lại. Chân trái trụ từ pha 0, chân phải từ pha 0,5.
    const stanceStart = acrossLeft > 0 ? 0.5 : 0;
    const into = (((this.phase - stanceStart) % 1) + 1) % 1;
    if (into < SHARED_STANCE * CUT.stance) return;
    this.phase = stanceStart + CUT.plantAt;
    this.startFade(time, CUT.fade);
  }

  /** Giữ lại cho dáng chạy phần tốc độ vừa mất dọc theo hướng nó đang chạy, và cho phần đã giữ tan dần. */
  private keepMomentum(dt: number) {
    const { velocity, lastVelocity, kept } = this;
    // Vừa rời một động tác hoặc vừa bị dời chỗ thì không có đà cũ nào để giữ.
    if (!this.hasHistory) {
      kept.x = 0;
      kept.z = 0;
      return;
    }
    const x = lastVelocity.x + kept.x;
    const z = lastVelocity.z + kept.z;
    const pace = x * x + z * z;
    const lost = pace > 1e-6 ? Math.min(0, ((velocity.x - lastVelocity.x) * x + (velocity.z - lastVelocity.z) * z) / pace) : 0;
    const fade = Math.exp(-MOMENTUM * dt);
    kept.x = (kept.x - lost * x) * fade;
    kept.z = (kept.z - lost * z) * fade;
  }

  private blendGaits(time: number, dt: number) {
    const { velocity, placement: { yaw }, rest, kept } = this;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const left = velocity.x * cos - velocity.z * sin;
    const forward = velocity.x * sin + velocity.z * cos;
    const speed = Math.hypot(left, forward);
    const goal = Math.hypot(this.wanted.x, this.wanted.z);
    const isSteady = goal > 0 && Math.abs(goal - speed) < STROLL.near;
    this.stroll = damp(this.stroll, isSteady ? 1 : 0, STROLL.response, dt);
    this.keepMomentum(dt);
    const weights = getGaitWeights(left + kept.x * cos - kept.z * sin, forward + kept.x * sin + kept.z * cos, this.stroll, this.weights);
    const idle = weights[0];
    this.noticeAcceleration(left, forward, time, dt);

    // Đứng yên mà phải xoay người thì đổi chân tại chỗ thay vì trượt hai bàn chân trên sàn.
    const turning = clamp((Math.abs(this.turnRate) - PIVOT.from) / (PIVOT.full - PIVOT.from), 0, 1) * idle;
    if (this.pivot < 1e-3) this.pivotPhase = this.turnRate > 0 ? PIVOT.start.left : PIVOT.start.right;
    this.pivot = damp(this.pivot, turning, PIVOT.response, dt);
    if (this.pivot >= 1e-3) this.pivotPhase = (this.pivotPhase + dt / PIVOT_CLIP.duration) % 1;

    const isIdle = idle > 1 - 1e-3;
    const still = isIdle ? 1 : idle;
    this.layers.length = 0;
    this.addLayer(rest, time % rest.duration, still * (1 - this.pivot));
    if (this.pivot >= 1e-3) this.addLayer(PIVOT_CLIP, this.pivotPhase * PIVOT_CLIP.duration, still * this.pivot);
    if (isIdle) {
      this.wasIdle = true;
      return;
    }
    // Bước đầu tiên: chân phía hướng đi bước ra trước, chân kia đạp.
    if (this.wasIdle) this.phase = left < -0.3 * speed ? FIRST_STEP.right : FIRST_STEP.left;
    this.wasIdle = false;

    // Mọi dáng dùng chung một pha bước chân. Mỗi chu kỳ, bàn chân trụ của tư thế trộn lùi đúng bằng tổng
    // (trọng số × vận tốc × chu kỳ) của các dáng, nên nhịp được chọn sao cho quãng lùi ấy bằng quãng người đi: chân không trượt.
    let strideLeft = 0;
    let strideForward = 0;
    for (let i = 0; i < GAITS.length; i++) {
      const gait = GAITS[i];
      strideLeft += weights[i + 1] * gait.left * gait.def.duration;
      strideForward += weights[i + 1] * gait.forward * gait.def.duration;
    }
    const stride = strideLeft * strideLeft + strideForward * strideForward;
    const cadence = stride > 1e-8 ? clamp((left * strideLeft + forward * strideForward) / stride, 0, MAX_CADENCE) : 0;
    this.phase = (this.phase + cadence * dt) % 1;
    for (let i = 0; i < GAITS.length; i++) {
      const { def, phase } = GAITS[i];
      if (weights[i + 1] >= 1e-3) this.addLayer(def, ((this.phase + phase) % 1) * def.duration, weights[i + 1]);
    }
    let total = 0;
    for (let i = 0; i < this.layers.length; i++) total += this.layers[i].weight;
    for (let i = 0; i < this.layers.length; i++) this.layers[i].weight /= total;
  }
}
