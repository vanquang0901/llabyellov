import { AnimationMixer, Group, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { FIXED_STEP } from "@/features/ball/ball-simulation";
import type { ClipDef } from "@/features/player/clip-types";
import { CLIPS, getClip } from "@/features/player/clips";
import { BONE_NAMES, createBones } from "@/features/player/skeleton";
import { ActorMotion, BOUNDS } from "@/features/gameplay/actor-motion";
import { getAnimation, getRootMotion, getSolver } from "@/features/gameplay/clip-library";
import { compose, FACING_NET, toCourt } from "@/features/gameplay/placement";
import type { VfxActor } from "./events";
import { createMotionSensor, type MotionEvent } from "./motion-sensor";

type Logged = MotionEvent & { time: number };
type Kind = MotionEvent["kind"];

const START = { x: 6, z: 0, yaw: FACING_NET };
/** Độ dài từng khung hình lặp theo chu kỳ, kể cả khung không có bước mô phỏng nào khi quay chậm. */
const FRAME_RATES = {
  "30 Hz": [1 / 30],
  "60 Hz": [1 / 60],
  "144 Hz": [1 / 144],
  "không đều": [1 / 40, 1 / 75, 1 / 30, 1 / 144, 1 / 60],
  "quay chậm": [0, 0, FIXED_STEP],
};

const createActor = () =>
  ({
    index: 0, clip: null, teleports: 0,
    bones: Object.fromEntries(BONE_NAMES.map((name) => [name, new Vector3()])),
  }) as VfxActor;

/** Đặt xương của nhân vật theo clip, có cả quãng đường đi được của clip lặp. */
function pose({ bones }: VfxActor, def: ClipDef, time: number) {
  const clipTime = def.loop ? time % def.duration : Math.min(time, def.duration);
  const [left, forward] = def.velocity ?? [0, 0];
  const origin = compose(START, { x: left * time, z: forward * time, yaw: 0 });
  const root = compose(origin, getRootMotion(def, clipTime));
  const { positions } = getSolver(def).solve(clipTime);
  for (const name of BONE_NAMES) bones[name].copy(toCourt(root, positions[name]));
}

/** Sự kiện được dùng lại giữa các khung hình nên phải chép ra. */
const copy = (event: MotionEvent, time: number) => ({ ...event, position: event.position.clone(), time }) as Logged;

function sense(id: string, frames = FRAME_RATES["60 Hz"], cycles = 1) {
  const def = getClip(id);
  const sensor = createMotionSensor();
  const actor = createActor();
  const log: Logged[] = [];
  pose(actor, def, 0);
  sensor.update(actor, 0);
  const end = def.duration * cycles;
  for (let i = 0, time = frames[0]; time <= end; time += frames[++i % frames.length]) {
    pose(actor, def, time);
    log.push(...sensor.update(actor, frames[i % frames.length]).map((event) => copy(event, time)));
  }
  return log;
}

const only = <K extends Kind>(log: Logged[], kind: K) => log.filter((event) => event.kind === kind) as (Extract<MotionEvent, { kind: K }> & { time: number })[];

describe.each(Object.entries(FRAME_RATES))("%s", (_name, frames) => {
  it.each(["A01", "A02", "D01", "B01", "SV01"])("%s đứng tại chỗ thì im lặng", (id) => {
    expect(sense(id, frames, 3)).toEqual([]);
  });

  it.each(CLIPS.filter(({ velocity }) => velocity).map(({ id, name }) => [id, name]))("%s %s: mỗi chu kỳ hai bước", (id) => {
    const log = sense(id, frames, 5.1);
    const steps = only(log, "footstep");
    expect(steps).toHaveLength(log.length);
    expect(steps).toHaveLength(10);
    steps.slice(1).forEach(({ foot }, i) => expect(foot).not.toBe(steps[i].foot));
  });

  it("nhảy: một lần rời sàn, một lần tiếp đất", () => {
    for (const [id, takeoffAt, landAt] of [["A11", 0.45, 1.13], ["O07", 0.26, 1.04]] as const) {
      const log = sense(id, frames);
      expect(log.map(({ kind }) => kind)).toEqual(["takeoff", "land"]);
      expect(log[0].time - takeoffAt).toBeGreaterThan(0);
      expect(log[0].time - takeoffAt).toBeLessThan(0.08);
      expect(Math.abs(log[1].time - landAt)).toBeLessThan(0.04);
    }
  });

  it.each(["D05", "D06", "D07", "D08", "D09"])("%s: thân chạm sàn rồi trượt, không có nhảy", (id) => {
    const log = sense(id, frames);
    const impacts = only(log, "bodyImpact").map(({ part }) => part);
    expect(impacts.filter((part) => part === "hip")).toHaveLength(1);
    expect(impacts.filter((part) => part === "chest").length).toBeLessThanOrEqual(1);
    expect(impacts.filter((part) => part === "knee").length).toBeLessThanOrEqual(2);
    expect(only(log, "slide").some(({ part }) => part !== "foot")).toBe(true);
    expect(only(log, "takeoff")).toEqual([]);
    expect(only(log, "land")).toEqual([]);
  });

  it("D09 trượt trên bàn tay", () => {
    expect(only(sense("D09", frames), "slide").some(({ part }) => part === "hand")).toBe(true);
  });

  it("D11 quỳ gối chỉ chạm sàn một lần", () => {
    expect(only(sense("D11", frames), "bodyImpact").map(({ part }) => part)).toEqual(["knee"]);
  });
});

describe("mọi động tác", () => {
  // A14 bật khỏi sàn khi đã nằm ngang và rơi xuống bằng thân, nên tính là va chạm chứ không phải cú nhảy.
  it.each(CLIPS.filter(({ id }) => id !== "A14").map((def) => [def.id, def.name, def] as const))("%s %s: số cú nhảy đúng như clip", (id, _name, { jumps = [] }) => {
    const log = sense(id);
    const [takeoffs, lands] = [only(log, "takeoff"), only(log, "land")];
    expect(takeoffs).toHaveLength(jumps.filter(({ takeoff }) => takeoff > 0).length);
    expect(lands).toHaveLength(jumps.length);
    lands.forEach(({ speed, time }, i) => {
      const { takeoff, land } = jumps[i];
      expect(Math.abs(time - land)).toBeLessThan(0.04);
      expect(Math.abs(speed / ((9.81 * (land - takeoff)) / 2) - 1)).toBeLessThan(0.15);
    });
    for (const event of log) {
      expect(event.position.y).toBe(0);
      expect(event.speed).toBeGreaterThan(0);
    }
  });

  it("nhảy càng cao, chạy càng nhanh thì tốc độ báo về càng lớn", () => {
    const [low, high] = ["A16", "O07"].map((id) => sense(id));
    expect(only(high, "takeoff")[0].speed).toBeGreaterThan(only(low, "takeoff")[0].speed);
    expect(only(high, "land")[0].speed).toBeGreaterThan(only(low, "land")[0].speed);
    const [walk, run] = ["A03", "A05"].map((id) => only(sense(id, undefined, 2), "footstep").at(-1)?.speed ?? 0);
    expect(run).toBeGreaterThan(walk * 2);
  });

  it.each([30, 60, 120])("tư thế đánh trộn vào đúng lúc rời sàn làm chậu hạ xuống: cú nhảy vẫn mạnh gần như thường, %i Hz", (rate) => {
    const def = getClip("O07");
    const getSpeed = (dip: number) => {
      const [sensor, actor] = [createMotionSensor(), createActor()];
      let lowered = 0;
      for (let time = 0; time < 0.6; time += 1 / rate) {
        pose(actor, def, time);
        for (const bone of [actor.bones.hips, actor.bones.chest]) bone.y -= lowered;
        const takeoff = sensor.update(actor, 1 / rate).find(({ kind }) => kind === "takeoff");
        if (takeoff) return takeoff.speed;
        // Vừa rời sàn: ở khung hình kế tiếp chậu bị kéo xuống gần bằng quãng thân bay lên.
        if (sensor.isAirborne) lowered = dip / rate;
      }
      return 0;
    };
    const plain = getSpeed(0);
    expect(plain).toBeGreaterThan(3);
    expect(getSpeed(3.5)).toBeGreaterThan(plain * 0.6);
  });

  it("chạy đà O01 dồn lực phanh vào bước cắm chân", () => {
    const stops = only(sense("O01"), "stop");
    expect(stops).toHaveLength(1);
    expect(stops[0].time).toBeCloseTo(1.03, 1);
    expect(stops[0].direction.x).toBeLessThan(-0.9);
  });
});

it.each(["B06", "B07", "SV06"])("%s: cú phanh ngắn không bị lọt giữa hai khung hình 30 Hz, bắt đầu lệch nhịp nào cũng vậy", (id) => {
  const step = 1 / 30;
  for (let phase = 0; phase < 8; phase++) {
    const log = sense(id, [(phase / 8) * step, ...Array<number>(120).fill(step)]);
    expect(only(log, "stop")).toHaveLength(1);
  }
});

describe("lao người và chạy lệch hông", () => {
  const DIVES = ["A14", "D05", "D06", "D07", "D09"];

  it.each(Object.entries(FRAME_RATES))("%s: mỗi cú lao đúng một sự kiện, phát trước khi thân chạm sàn", (_name, frames) => {
    for (const id of DIVES) {
      const log = sense(id, frames);
      const dives = only(log, "dive");
      expect(dives).toHaveLength(1);
      expect(dives[0].speed).toBeGreaterThan(1.5);
      expect(dives[0].direction.length()).toBeCloseTo(1);
      const chest = only(log, "bodyImpact").find(({ part }) => part === "chest" || part === "hip");
      expect(dives[0].time).toBeLessThan(chest?.time ?? Infinity);
    }
  });

  it("không động tác nào khác bị nhầm là lao người", () => {
    const others = CLIPS.filter(({ id }) => !DIVES.includes(id));
    expect(others.filter(({ id }) => only(sense(id), "dive").length > 0).map(({ id }) => id)).toEqual([]);
  });

  it("phần vận tốc sang bên: chạy thẳng gần 0, chạy ngang ở giữa, lướt ngang gần 1", () => {
    const getLateral = (id: string) => Math.max(...only(sense(id, undefined, 2), "footstep").map(({ lateral }) => lateral));
    expect(getLateral("A05")).toBeLessThan(0.2);
    for (const id of ["A07", "A08"]) expect(getLateral(id)).toBeCloseTo(0.47, 1);
    expect(getLateral("A09")).toBeGreaterThan(0.95);
  });
});

describe("khung hình bất thường", () => {
  const run = getClip("A05");
  const start = () => {
    const [sensor, actor] = [createMotionSensor(), createActor()];
    for (let time = 0; time < 1; time += 1 / 60) {
      pose(actor, run, time);
      sensor.update(actor, 1 / 60);
    }
    return { sensor, actor };
  };

  it("dời chỗ tức thời không sinh vận tốc hay sự kiện", () => {
    const { sensor, actor } = start();
    expect(sensor.bodySpeed).toBeCloseTo(5, 1);
    pose(actor, getClip("A02"), 0);
    actor.teleports++;
    expect(sensor.update(actor, 1 / 60)).toEqual([]);
    expect(sensor.bodySpeed).toBe(0);
    expect(sensor.hands.right.speed).toBe(0);
    expect(sensor.update(actor, 1 / 60)).toEqual([]);
  });

  it.each([1 / 30, 1 / 60, 1 / 144, FIXED_STEP])("bị đặt sang chỗ khác mà không báo trước cũng không phải là chạy, khung hình %f giây", (delta) => {
    const { sensor, actor } = start();
    for (const bone of Object.values(actor.bones)) bone.x += 3;
    expect(sensor.update(actor, delta)).toEqual([]);
    expect(sensor.isRelocated).toBe(true);
    for (let i = 0; i < 0.5 / delta; i++) expect(sensor.update(actor, delta)).toEqual([]);
    expect(sensor.bodySpeed).toBe(0);
  });

  it("báo dời chỗ lúc thời gian đứng yên thì đợi tới khi xương dời thật", () => {
    const { sensor, actor } = start();
    actor.teleports++;
    sensor.update(actor, 0);
    sensor.update(actor, 0);
    // Dời ít hơn mức tự nhận ra được, nên chỉ có thể dựa vào lời báo.
    for (const bone of Object.values(actor.bones)) bone.x += 0.25;
    expect(sensor.update(actor, FIXED_STEP)).toEqual([]);
    expect(sensor.bodySpeed).toBe(0);
    sensor.update(actor, FIXED_STEP);
    expect(sensor.isRelocated).toBe(false);
  });

  it("tạm dừng thì giữ nguyên, khung hình quá dài thì lấy lại mốc", () => {
    const { sensor, actor } = start();
    expect(sensor.update(actor, 0)).toEqual([]);
    expect(sensor.bodySpeed).toBeCloseTo(5, 1);
    pose(actor, run, 3);
    expect(sensor.update(actor, 0.5)).toEqual([]);
    expect(sensor.bodySpeed).toBe(0);
  });

  it("đặt vào giữa cú nhảy thì vẫn nhận ra lúc tiếp đất", () => {
    expect(sense("O14").map(({ kind }) => kind)).toEqual(["land"]);
  });
});

/** Chơi tự do như trên màn hình: các dáng chạy được trộn bằng AnimationMixer. */
function senseFreePlay(steer: (time: number) => [x: number, z: number], seconds: number) {
  const [motion, sensor, actor] = [new ActorMotion(), createMotionSensor(), createActor()];
  const root = new Group();
  const bones = createBones();
  root.add(bones.hips);
  const mixer = new AnimationMixer(root);
  const log: Logged[] = [];
  const ticks = 4;
  for (let tick = 0; tick * FIXED_STEP < seconds; tick++) {
    const time = tick * FIXED_STEP;
    motion.steer(...steer(time));
    motion.update(time, FIXED_STEP);
    if (tick % ticks !== 0) continue;
    mixer.stopAllAction();
    for (const layer of motion.layers) {
      const action = mixer.clipAction(getAnimation(layer.def)).play();
      action.setEffectiveWeight(layer.weight);
      action.time = layer.time;
    }
    mixer.update(0);
    root.position.set(motion.placement.x, 0, motion.placement.z);
    root.rotation.y = motion.placement.yaw;
    root.updateMatrixWorld(true);
    for (const name of BONE_NAMES) actor.bones[name].setFromMatrixPosition(bones[name].matrixWorld);
    log.push(...sensor.update(actor, ticks * FIXED_STEP).map((event) => copy(event, time)));
  }
  return { log, sensor };
}

describe("đi lại tự do", () => {
  it("chạy rồi thả phím: bước đều, phanh một lần rồi im lặng", () => {
    const { log, sensor } = senseFreePlay((time) => (time < 1 ? [-5, 0] : [0, 0]), 3);
    const stops = only(log, "stop");
    expect(stops).toHaveLength(1);
    expect(stops[0].time).toBeGreaterThan(1);
    expect(stops[0].time).toBeLessThan(1.15);
    expect(stops[0].direction.x).toBeCloseTo(-1, 1);
    // Dáng chạy giữ đà thêm một nhịp khi thả phím nên bước hãm rơi vào khoảng 1,05 giây.
    expect(only(log, "footstep").filter(({ time }) => time < 1.1).length).toBeGreaterThanOrEqual(3);
    expect(log.filter(({ time }) => time > 1.6)).toEqual([]);
    expect(only(log, "takeoff")).toEqual([]);
    expect(sensor.bodySpeed).toBeLessThan(0.05);
  });

  it("đổi hướng gấp là một cú phanh theo hướng cũ, đi bộ thì không", () => {
    const { log } = senseFreePlay((time) => (time < 0.8 ? [-5, 0] : [0, 4]), 1.8);
    expect(only(log, "stop").map(({ direction }) => Math.round(direction.x))).toEqual([-1]);
    expect(only(senseFreePlay((time) => (time < 1.5 ? [-1.4, 0] : [0, 0]), 2.5).log, "stop")).toEqual([]);
  });

  it("chạy tại chỗ khi vướng biên không kéo lê giày", () => {
    // Chạy 5 m/s từ chỗ đứng ban đầu tới mép vùng đi lại, cộng nửa giây lấy đà và hãm.
    const pinnedAt = (BOUNDS.maxX - new ActorMotion().placement.x) / 5 + 0.5;
    const { log } = senseFreePlay(() => [5, 0], pinnedAt + 2.4);
    expect(only(log, "slide").filter(({ time }) => time > pinnedAt)).toEqual([]);
  });
});
