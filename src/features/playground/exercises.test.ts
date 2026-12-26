import { describe, expect, it } from "vitest";
import { FIXED_STEP } from "@/features/ball/ball-simulation";
import { getSolver } from "@/features/gameplay/clip-library";
import type { ActionId, Button } from "@/features/gameplay/input/bindings";
import type { Stick } from "@/features/gameplay/input/controllable";
import { FACING_NET, toCourt } from "@/features/gameplay/placement";
import { findSkill, getSwing, SKILLS, type Skill } from "@/features/gameplay/skills";
import { getReachPoint } from "@/features/gameplay/strike";
import { getContactPoint } from "@/features/player/solve-pose";
import type { HitEvent } from "@/features/vfx/events";
import { getSpot } from "./coach";
import { describeExercise, describeResult, EXERCISE_GROUP_IDS, EXERCISES, findExercise, type Exercise, type KeyLabels } from "./exercises";
import { PlaygroundWorld } from "./playground-world";

const IDLE: Stick = { x: 0, z: 0, isSprinting: false, isCrouching: false };
const byLabel = (label: string) => EXERCISES.find(({ skill }) => skill.label === label)!;
const KEYS: KeyLabels = {
  getKey: (action: ActionId) => ({ jump: "Cách", crouch: "Ctrl", skillQ: "Q", skillE: "E", skillR: "R", skillT: "T", skillF: "F", skillG: "G" } as Partial<Record<ActionId, string>>)[action] ?? action,
  getMouse: (button: Button) => (button === "primary" ? "Chuột trái" : "Chuột phải"),
};

/** Mở sân thử đúng như người chơi thấy (máy tự chọn đòn, có nới tầm tay) rồi vào một bài tập. */
function enter(label: string) {
  const exercise = byLabel(label);
  const world = new PlaygroundWorld();
  world.control.random = () => 0;
  const hits: HitEvent[] = [];
  world.onHit = (hit) => hits.push(hit);
  world.startExercise(exercise.id);
  const run = (seconds: number, visit?: () => void) => {
    for (let i = 0; i < seconds / FIXED_STEP; i++) {
      visit?.();
      world.tick();
    }
  };
  return { world, control: world.control, coach: world.coach, hits, exercise, run };
}
type Gym = ReturnType<typeof enter>;

/** Bóng của cú đập đối thủ tới tay chắn sau chừng này giây kể từ lúc gọi bóng, và phải nhảy trước đó chừng này. */
const BLOCK = { arrives: 1.79, lead: 0.46 };

/**
 * Tập một lần bằng đòn `used` (mặc định là đúng đòn của bài), bấm lệch nhịp `lateBy` giây; `isActing` false là đứng
 * yên nhìn bóng rơi. Chạy tới khi lần đó được chấm.
 */
function rep({ world, control, coach, hits, exercise }: Gym, { used = exercise.skill, lateBy = 0, isActing = true }: { used?: Skill; lateBy?: number; isActing?: boolean } = {}) {
  const reps = coach.state!.reps;
  const { def, contact, seconds } = getSwing(used, used.clips[0]);
  const isAir = used.situation === "air";
  const reach = isAir ? toCourt({ x: 0, z: 0, yaw: FACING_NET }, getContactPoint(getSolver(def).solve(contact.at), contact.by)) : getReachPoint(getSwing(used, used.clips[0]), FACING_NET, false);
  const since = hits.length;
  let [stage, fedAt, contactAt] = [0, -1, Infinity];
  /** Chỗ người chơi được đặt lúc bóng rời tay người giao. */
  let spot: { x: number; z: number } | null = null;

  const serve = () => {
    if (stage === 0 && control.isHolding) {
      control.aim = { x: -6, z: 0 };
      control.key = used.situation === "tossed" ? "F" : used.key;
      control.press("primary");
      [stage, fedAt] = [1, world.now];
    } else if (stage === 1 && world.now >= fedAt + 0.2) {
      if (control.charge) control.charge.power = used.situation === "tossed" ? 0.8 : 0.7;
      control.release("primary");
      control.key = null;
      stage = 2;
    } else if (stage === 2 && used.situation !== "tossed" && control.serveHitAt !== null && world.now >= control.serveHitAt + lateBy) {
      control.press("primary");
      control.release("primary");
      stage = 5;
    } else if (stage >= 2 && stage < 5 && used.situation === "tossed" && control.situation === "tossed") {
      if (contactAt === Infinity) {
        const path = world.getPath();
        contactAt = world.now + (path.findIndex(({ y }, i) => i > 0 && y <= 3 && path[i - 1].y > 3) + 1) * FIXED_STEP + lateBy;
      }
      world.steer({ ...IDLE, x: stage === 2 && world.now >= contactAt - 0.88 ? -1 : 0 });
      if (stage === 2 && world.now >= contactAt - 0.58) {
        control.startJump();
        stage = 3;
      } else if (stage === 3 && world.now >= contactAt - 0.4) {
        control.press("primary");
        stage = 4;
      } else if (stage === 4 && world.now >= contactAt - 0.1) {
        if (control.charge) control.charge.power = 0.8;
        control.release("primary");
        stage = 5;
      }
    }
  };

  const block = () => {
    if (fedAt < 0 && world.isAwaitingHit) fedAt = world.now;
    if (stage > 0 || fedAt < 0 || world.now < fedAt + BLOCK.arrives - BLOCK.lead + lateBy) return;
    stage = 1;
    control.startJump();
    control.key = used.key;
    control.press(used.button);
    control.release(used.button);
    control.key = null;
  };

  const play = () => {
    if (used.situation === "low") world.steer({ ...IDLE, isCrouching: true });
    // Người giao bóng vừa chạm bóng: từ đây mới biết bóng xuống tới tầm tay lúc nào.
    if (contactAt === Infinity && hits.length > since && world.isBallInPlay) {
      spot = { x: world.player.placement.x, z: world.player.placement.z };
      const path = world.getPath();
      const index = path.findIndex(({ x, y }, i) => i > 0 && x > 0 && y <= reach.y && path[i - 1].y > reach.y);
      if (index >= 0) contactAt = world.now + index * FIXED_STEP + lateBy;
    }
    if (contactAt === Infinity) return;
    if (isAir && stage === 0 && world.now >= contactAt - 0.16 - control.airSeconds / 2) {
      control.startJump();
      stage = 1;
    }
    if (stage < 2 && (!isAir || stage === 1) && world.now >= contactAt - seconds - 0.2) {
      control.aim = { x: -6, z: 1.5 };
      control.key = used.key;
      control.press(used.button);
      stage = 2;
    } else if (stage === 2 && world.now >= contactAt - seconds) {
      if (control.charge) control.charge.power = 0.6;
      control.release(used.button);
      control.key = null;
      stage = 3;
    }
  };

  const act = exercise.feed === "ball" ? serve : exercise.skill.kind === "block" ? block : play;
  for (let i = 0; i < 16 / FIXED_STEP && coach.state?.reps === reps; i++) {
    if (isActing) act();
    world.tick();
  }
  world.steer(IDLE);
  return { ...coach.state!.last!, spot: spot as { x: number; z: number } | null };
}

describe("danh sách bài tập", () => {
  it("đòn nào trong bảng kỹ năng cũng có một bài, trừ quả tung bóng và động tác thả bóng", () => {
    const skipped = SKILLS.filter((skill) => !EXERCISES.some((exercise) => exercise.skill === skill)).map(({ label }) => label);
    expect(skipped).toEqual(["Tung bóng", "Thả bóng"]);
    expect(EXERCISES).toHaveLength(SKILLS.length - 2);
    expect(new Set(EXERCISES.map(({ id }) => id)).size).toBe(EXERCISES.length);
    for (const { id } of EXERCISES) expect(findExercise(id)!.id).toBe(id);
    expect(findExercise("không-có")).toBeNull();
  });

  it("chia đủ năm nhóm, bài nào cũng được giao bóng hợp với đòn", () => {
    for (const group of EXERCISE_GROUP_IDS) expect(EXERCISES.filter((exercise) => exercise.group === group).length).toBeGreaterThan(1);
    const feeds = (group: Exercise["group"]) => [...new Set(EXERCISES.filter((exercise) => exercise.group === group).map(({ feed }) => feed))];
    expect(feeds("serve")).toEqual(["ball"]);
    expect(feeds("attack")).toEqual(["set"]);
    expect(feeds("block")).toEqual(["spike"]);
    expect(feeds("receive").toSorted()).toEqual(["free", "serve"]);
    // Phát, đập và chắn phải đưa được bóng sang sân đối phương; đỡ, chuyền và chắn giảm lực chỉ cần giữ được bóng.
    for (const { group, goal, skill } of EXERCISES) expect(goal).toBe(group === "receive" || group === "set" || skill.label === "Chắn giảm lực" ? "keep" : "over");
  });

  it("lời hướng dẫn ghi đúng tổ hợp phím của từng đòn theo phím người chơi đang gán", () => {
    expect(describeExercise(byLabel("Đệm bóng"), KEYS)).toMatchObject({ combo: ["Chuột trái"], steps: ["Giữ Chuột trái để lấy lực.", "Thả khi bóng vừa tới tay."] });
    expect(describeExercise(byLabel("Chuyền bóng cao"), KEYS).combo).toEqual(["Q", "Chuột phải"]);
    expect(describeExercise(byLabel("Lao cứu bóng"), KEYS).steps[1]).toContain("Thả sớm hơn");
    expect(describeExercise(byLabel("Đỡ bóng thấp"), KEYS)).toMatchObject({ combo: ["Ctrl", "Chuột trái"], steps: ["Giữ Ctrl để hạ thấp người.", "Giữ Chuột trái để lấy lực, thả khi bóng vừa tới tay."] });
    expect(describeExercise(byLabel("Bỏ nhỏ"), KEYS)).toMatchObject({ combo: ["Cách", "E", "Chuột trái"] });
    expect(describeExercise(byLabel("Nhảy chắn"), KEYS).steps).toEqual(["Bấm Cách để nhảy ngay khi đối thủ vung tay đập.", "Đang ở trên không, bấm Chuột phải để giơ tay chắn."]);
    expect(describeExercise(byLabel("Phát nhảy uy lực"), KEYS).steps).toEqual(["Giữ T + Chuột trái để lấy lực, thả ra để tung bóng.", "Bấm Chuột trái lần nữa khi bóng rơi tới tay."]);
    const toss = describeExercise(byLabel("Đập phát bóng"), KEYS);
    expect(toss.combo).toEqual(["F", "Chuột trái"]);
    expect(toss.steps).toHaveLength(3);
    expect(toss.steps[0]).toContain("Giữ F + Chuột trái");

    // Đảo nút chuột và đổi phím thì lời hướng dẫn đổi theo.
    const swapped: KeyLabels = { getKey: (action) => (action === "skillQ" ? "Z" : KEYS.getKey(action)), getMouse: (button) => (button === "primary" ? "Chuột phải" : "Chuột trái") };
    expect(describeExercise(byLabel("Chuyền cao tay"), swapped).combo).toEqual(["Z", "Chuột phải"]);
    expect(describeExercise(byLabel("Phát bóng cao tay"), KEYS).goal).toContain("sân đối phương");
    expect(describeExercise(byLabel("Đệm bóng"), KEYS).goal).toContain("không bay ra ngoài sân");
  });

  it("kết quả mỗi lần tập được nói bằng lời", () => {
    const [over, keep] = [byLabel("Đập bóng"), byLabel("Đệm bóng")];
    expect(describeResult({ verdict: "success", grade: "perfect" }, keep)).toBe("Đạt, nhịp hoàn hảo");
    expect(describeResult({ verdict: "success", grade: "late" }, keep)).toBe("Đạt, nhịp hơi muộn");
    expect(describeResult({ verdict: "wrong", used: "Đỡ bóng cao" }, keep)).toBe("Sai đòn: bạn vừa dùng Đỡ bóng cao");
    expect(describeResult({ verdict: "fault", grade: "good", why: "out" }, over)).toContain("ra ngoài sân");
    expect(describeResult({ verdict: "fault", grade: "good", why: "short" }, over)).toContain("không sang được sân đối phương");
    expect(describeResult({ verdict: "missed", why: null }, keep)).toBe("Chưa chạm được bóng");
    expect(describeResult({ verdict: "missed", why: "early" }, keep)).toBe("Hụt: vung tay sớm quá");
    expect(describeResult({ verdict: "missed", why: "blocked", note: "Libero không được chắn" }, over)).toBe("Chưa được: Libero không được chắn");
  });
});

describe("tập từng đòn", () => {
  it.each(EXERCISES.map((exercise) => [exercise.skill.label, exercise] as const))("%s: bấm đúng phím, đúng nhịp thì được chấm là đạt", (label) => {
    const gym = enter(label);
    expect(rep(gym)).toMatchObject({ verdict: "success" });
    expect(gym.coach.state).toMatchObject({ reps: 1, successes: 1, streak: 1, best: 1, recent: [true] });
  });

  it.each(["Đệm bóng", "Chuyền cao tay", "Lao cứu bóng", "Đập bóng"])("%s: bóng tới lệch tầm tay mỗi quả một chút, năm quả liền vẫn với tới mà không cần di chuyển", (label) => {
    const gym = enter(label);
    const spots = new Set<string>();
    for (let i = 0; i < 5; i++) {
      // Sau khoảng nghỉ, quả kế tiếp tự được giao và người chơi được đặt lại chỗ.
      const result = rep(gym);
      expect(result).toMatchObject({ verdict: "success" });
      spots.add(`${result.spot!.x.toFixed(2)} ${result.spot!.z.toFixed(2)}`);
    }
    expect(gym.coach.state).toMatchObject({ reps: 5, successes: 5, streak: 5, best: 5 });
    expect(spots.size).toBe(5);
  });

  it("đứng yên nhìn bóng rơi thì tính là chưa chạm được bóng, chuỗi đạt về 0 và quả kế tiếp vẫn tự tới", () => {
    const gym = enter("Đệm bóng");
    expect(rep(gym)).toMatchObject({ verdict: "success" });
    expect(rep(gym, { isActing: false })).toMatchObject({ verdict: "missed", why: null });
    expect(gym.coach.state).toMatchObject({ reps: 2, successes: 1, streak: 0, best: 1, recent: [true, false] });
    expect(rep(gym)).toMatchObject({ verdict: "success" });
    expect(gym.coach.state).toMatchObject({ reps: 3, successes: 2, streak: 1, best: 1 });
  });

  it("vung tay lệch nhịp quá xa thì báo rõ là sớm hay muộn", () => {
    const early = enter("Đệm bóng");
    expect(rep(early, { lateBy: -0.6 })).toMatchObject({ verdict: "missed", why: "early" });
    // Muộn dần từng chút: lúc đầu còn vớt được bóng, tới một mức thì vung tay khi bóng đã rơi quá tầm.
    const results = [0.2, 0.24, 0.28, 0.32, 0.36].map((lateBy) => rep(enter("Đệm bóng"), { lateBy }));
    expect(results.some((result) => result.verdict === "missed" && result.why === "late")).toBe(true);
  });

  it("chạm được bóng nhưng bằng đòn khác thì báo sai đòn và không tính là đạt", () => {
    const gym = enter("Chuyền cao tay");
    const result = rep(gym, { used: findSkill("ground", "secondary", "Q")! });
    expect(result).toMatchObject({ verdict: "wrong", used: "Chuyền bóng cao" });
    expect(gym.coach.state).toMatchObject({ reps: 1, successes: 0 });
  });

  it("phát bóng mà quên bấm lần hai thì bóng rơi xuống và tính là hụt", () => {
    const gym = enter("Phát bóng cao tay");
    expect(rep(gym, { lateBy: 30 })).toMatchObject({ verdict: "missed", why: "unhit" });
    // Quả kế tiếp lại được trao tận tay.
    gym.run(4);
    expect(gym.world.isHeldBy(gym.world.player)).toBe(true);
  });

  it("đang tập mà xem mẫu thì bài chỉ tạm ngưng: số liệu còn nguyên, bấm tập tiếp là có bóng ngay", () => {
    const gym = enter("Đệm bóng");
    rep(gym);
    gym.world.perform(gym.exercise.skill.clips[0]);
    expect(gym.coach.state).toMatchObject({ isPaused: true, reps: 1, successes: 1 });
    gym.run(6);
    expect(gym.coach.state).toMatchObject({ isPaused: true, reps: 1 });
    gym.world.startExercise(gym.exercise.id);
    expect(gym.coach.state).toMatchObject({ isPaused: false, reps: 1, successes: 1 });
    expect(rep(gym)).toMatchObject({ verdict: "success" });
    expect(gym.coach.state).toMatchObject({ reps: 2, successes: 2, streak: 2 });
  });

  it("tự gọi bóng, đặt lại sân hoặc chọn bài khác thì bài đang tập kết thúc", () => {
    const fed = enter("Đệm bóng");
    fed.world.feed("free");
    expect(fed.coach.state).toBeNull();
    // Hết bài thì bóng rơi không còn được chấm, cũng không có quả mới tự tới.
    fed.run(8);
    expect(fed.coach.state).toBeNull();
    expect(fed.world.isBallDead).toBe(true);

    const reset = enter("Đập bóng");
    reset.world.reset();
    expect(reset.coach.state).toBeNull();

    const switched = enter("Đệm bóng");
    rep(switched);
    switched.world.startExercise(byLabel("Chuyền cao tay").id);
    expect(switched.coach.state).toMatchObject({ id: byLabel("Chuyền cao tay").id, reps: 0, successes: 0, last: null });
    switched.world.stopExercise();
    expect(switched.coach.state).toBeNull();
  });

  it("xin quả khác thì quả đang dở bị bỏ, không tính vào số lần tập", () => {
    const gym = enter("Đệm bóng");
    gym.run(1.2);
    gym.world.nextBall();
    expect(gym.coach.state).toMatchObject({ reps: 0 });
    expect(rep(gym)).toMatchObject({ verdict: "success" });
    expect(gym.coach.state).toMatchObject({ reps: 1 });
  });

  it("bóng không xuống tới tầm tay của đòn thì không đoán bừa chỗ đứng", () => {
    expect(getSpot(byLabel("Đệm bóng"), [])).toBeNull();
    expect(getSpot(byLabel("Nhảy chắn"), [])).toBeNull();
  });
});
