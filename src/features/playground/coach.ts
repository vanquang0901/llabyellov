import type { Vector3 } from "three";
import { BOUNDS } from "@/features/gameplay/actor-motion";
import { getSolver } from "@/features/gameplay/clip-library";
import { FACING_NET, toCourt } from "@/features/gameplay/placement";
import { getSwing } from "@/features/gameplay/skills";
import { getReachPoint } from "@/features/gameplay/strike";
import { getContactPoint } from "@/features/player/solve-pose";
import type { Grade } from "@/features/vfx/events";
import { findExercise, type Exercise, type RepResult } from "./exercises";
import type { PlaygroundWorld } from "./playground-world";

/** Nghỉ giữa hai quả bóng, đủ để đọc kết quả. */
const REST_SECONDS = 1.6;
/** Người còn đang nằm sàn sau cú lao thì đợi thêm tối đa chừng này cho họ đứng dậy. */
const GET_UP_SECONDS = 2.4;
/** Đánh bóng đi rồi mà quá lâu chưa thấy rơi (kẹt trên khán đài, lăn mãi) thì chấm luôn là hỏng. */
const VERDICT_SECONDS = 7;
/** Bóng không tới đúng một chỗ: mỗi quả lệch tầm tay một chút, vẫn trong tầm với của mọi đòn. */
const OFFSETS = [[0, 0], [0.25, 0.15], [-0.2, -0.25], [0.15, -0.2], [-0.25, 0.2]] as const;
/** Người chắn đứng cách lưới chừng này, và giơ tay ở chỗ bóng vừa qua khỏi mặt lưới. */
const BLOCKER = { x: 0.75, plane: 0.35 };
/** Số lần gần nhất được giữ lại để vẽ dãy chấm. */
const RECENT = 10;

export type CoachState = {
  /** Bài đang tập. */
  id: string;
  reps: number;
  successes: number;
  perfects: number;
  /** Số lần đạt liên tiếp hiện tại và dài nhất. */
  streak: number;
  best: number;
  last: RepResult | null;
  /** Các lần gần nhất, cũ trước mới sau: true là đạt. */
  recent: readonly boolean[];
  /** Đang xem mẫu hoặc tạm ngưng: số liệu còn nguyên, chưa giao bóng tiếp. */
  isPaused: boolean;
};

const getFresh = (id: string): CoachState => ({ id, reps: 0, successes: 0, perfects: 0, streak: 0, best: 0, last: null, recent: [], isPaused: false });

/**
 * Chỗ đứng để quả bóng đang tới rơi đúng tầm tay của đòn: tìm lúc bóng rơi xuống ngang tầm chạm của động tác chuẩn
 * rồi lùi lại đúng khoảng với tay. Người chắn thì đứng sát lưới, ngay trên đường bóng. Null khi bóng không xuống tới tầm đó.
 */
export function getSpot({ skill }: Pick<Exercise, "skill">, path: readonly Vector3[], count = 0) {
  const swing = getSwing(skill, skill.clips[0]);
  const { def, contact } = swing;
  const reach = skill.situation === "air"
    ? toCourt({ x: 0, z: 0, yaw: FACING_NET }, getContactPoint(getSolver(def).solve(contact.at), contact.by))
    : getReachPoint(swing, FACING_NET, false);
  if (skill.kind === "block") {
    const point = path.find(({ x }) => x > BLOCKER.plane);
    return point ? { x: BLOCKER.x, z: point.z - reach.z } : null;
  }
  const index = path.findIndex(({ x, y }, i) => i > 0 && x > 0 && y <= reach.y && path[i - 1].y > reach.y);
  if (index < 0) return null;
  const [dx, dz] = OFFSETS[count % OFFSETS.length];
  return { x: Math.max(BOUNDS.minX + 0.2, path[index].x - reach.x + dx), z: path[index].z - reach.z + dz };
}

/**
 * Người hướng dẫn của sân thử: giao bóng liên tục cho đúng một đòn, đặt người chơi vào chỗ vừa tầm tay, rồi chấm
 * từng lần theo đòn đã dùng, nhịp chạm và chỗ bóng rơi. Chỉ quan sát cú đánh, không can thiệp vào bóng.
 */
export class Coach {
  state: CoachState | null = null;
  private exercise: Exercise | null = null;
  /** Quả bóng đã giao đang chờ được chấm. */
  private isLive = false;
  private nextAt = Infinity;
  private verdictAt = Infinity;
  /** Cú chạm đầu tiên của người chơi trong lần này. */
  private attempt: { grade: Grade; isOverNet: boolean } | null = null;
  /** Số của lần báo nhịp gần nhất trước khi giao bóng, để biết lần hụt nào thuộc về quả này. */
  private timingId = 0;
  private count = 0;

  constructor(private readonly world: PlaygroundWorld) {}

  /** Bắt đầu một bài. Đang tạm ngưng đúng bài đó thì tập tiếp, số liệu giữ nguyên. */
  start(id: string) {
    const exercise = findExercise(id);
    if (!exercise) return;
    if (this.state?.id === id) this.state = { ...this.state, isPaused: false };
    else {
      this.state = getFresh(id);
      this.count = 0;
    }
    this.exercise = exercise;
    this.feed();
  }

  stop() {
    this.state = null;
    this.exercise = null;
    this.idle();
  }

  /** Nhường sân cho việc khác (xem mẫu động tác) mà không mất số liệu. */
  pause() {
    if (!this.state || this.state.isPaused) return;
    this.state = { ...this.state, isPaused: true };
    this.idle();
  }

  /** Giao ngay quả kế tiếp; quả đang dở bị bỏ, không tính. */
  next() {
    if (this.state && !this.state.isPaused) this.feed();
  }

  private idle() {
    this.isLive = false;
    this.attempt = null;
    this.nextAt = Infinity;
    this.verdictAt = Infinity;
  }

  tick() {
    const { world, state } = this;
    if (!state || state.isPaused) return;
    const { now } = world;
    if (this.isLive) {
      if (now >= this.verdictAt) this.judge(null);
      return;
    }
    if (now < this.nextAt || (world.player.isBusy && now < this.nextAt + GET_UP_SECONDS)) return;
    this.feed();
  }

  private feed() {
    const { world, exercise } = this;
    if (!exercise) return;
    const { control, player } = world;
    this.idle();
    this.isLive = true;
    this.timingId = control.timing?.id ?? 0;
    control.cancel();
    player.release(world.now, 0);
    if (exercise.feed !== "ball") player.moveTo({ ...exercise.home, yaw: FACING_NET });
    const count = this.count++;
    world.deliver(exercise.feed, (path) => {
      const spot = getSpot(exercise, path, count);
      if (spot) player.moveTo({ ...spot, yaw: FACING_NET });
    });
  }

  /** Người chơi vừa chạm bóng bằng đòn `label`. `isOverNet`: bóng sẽ qua phía trên lưới. */
  noticeHit(label: string, grade: Grade | undefined, isOverNet: boolean) {
    const { exercise } = this;
    if (!this.isLive || this.attempt || !exercise) return;
    if (label !== exercise.skill.label) return this.finish({ verdict: "wrong", used: label });
    this.attempt = { grade: grade ?? "good", isOverNet };
    this.verdictAt = this.world.now + VERDICT_SECONDS;
  }

  /** Bóng vừa chạm sàn lần đầu. */
  noticeLanding(point: { x: number }, inBounds: boolean) {
    if (this.isLive) this.judge({ x: point.x, inBounds });
  }

  /** `landing` null là hết giờ chờ mà bóng chưa rơi. */
  private judge(landing: { x: number; inBounds: boolean } | null) {
    const { attempt, exercise, world } = this;
    if (!exercise) return;
    if (!attempt) {
      const { timing } = world.control;
      const swing = timing && timing.id > this.timingId && timing.result === "miss" ? timing : null;
      return this.finish({ verdict: "missed", why: swing?.reason ?? null, note: swing?.note });
    }
    const { grade, isOverNet } = attempt;
    if (!landing || !landing.inBounds) return this.finish({ verdict: "fault", grade, why: "out" });
    const isGood = exercise.goal === "keep" || (isOverNet && landing.x < 0);
    this.finish(isGood ? { verdict: "success", grade } : { verdict: "fault", grade, why: "short" });
  }

  private finish(last: RepResult) {
    const { state } = this;
    if (!state) return;
    const isSuccess = last.verdict === "success";
    const streak = isSuccess ? state.streak + 1 : 0;
    this.state = {
      ...state,
      reps: state.reps + 1,
      successes: state.successes + (isSuccess ? 1 : 0),
      perfects: state.perfects + (isSuccess && last.grade === "perfect" ? 1 : 0),
      streak,
      best: Math.max(state.best, streak),
      last,
      recent: [...state.recent, isSuccess].slice(-RECENT),
    };
    this.idle();
    this.nextAt = this.world.now + REST_SECONDS;
  }
}
