import { Quaternion, Vector3, type Bone } from "three";
import { describe, expect, it, vi } from "vitest";
import { FIXED_STEP } from "@/features/ball/ball-simulation";
import type { ClipDef } from "@/features/player/clip-types";
import { getClip } from "@/features/player/clips";
import { CLIPS } from "@/features/player/clips";
import { getSkullPoint } from "@/features/player/face";
import { AWAY_KIT, DEFAULT_LOOKS, HOME_KIT } from "@/features/player/look";
import { BONE_NAMES, REST_POSITIONS } from "@/features/player/skeleton";
import { ActorMotion } from "./actor-motion";
import { createAthleteView, type FlinchKind } from "./athlete-view";
import { getAnimation } from "./clip-library";
import { FACING_NET } from "./placement";

type FakeAthlete = Record<"update" | "setDetail" | "setShadow" | "dispose", ReturnType<typeof vi.fn>>;
const made = vi.hoisted(() => ({ athletes: [] as FakeAthlete[] }));
// Chỉ cần bộ xương: phần lưới và chất liệu của nhân vật không liên quan tới chuyển động.
vi.mock("@/features/player/create-athlete", async () => {
  const { Group } = await import("three");
  const { createBones } = await import("@/features/player/skeleton");
  return {
    createAthlete: () => {
      const root = new Group();
      const bones = createBones();
      root.add(bones.hips);
      const athlete = { root, bones, update: vi.fn(), setDetail: vi.fn(), setShadow: vi.fn(), dispose: vi.fn() };
      made.athletes.push(athlete);
      return athlete;
    },
  };
});

const solves = vi.hoisted(() => ({ count: 0 }));
vi.mock("./clip-library", async (original) => {
  const actual = await original<typeof import("./clip-library")>();
  const counted = new Map<ClipDef, ReturnType<typeof actual.getSolver>>();
  return {
    ...actual,
    getSolver(def: ClipDef) {
      let solver = counted.get(def);
      if (!solver) {
        const real = actual.getSolver(def);
        solver = { ...real, solve: (time: number) => (solves.count++, real.solve(time)) };
        counted.set(def, solver);
      }
      return solver;
    },
  };
});

const FRAME = 4 * FIXED_STEP;
const BALL = new Vector3(-3, 2.4, 1);

function createRig(number = 7, kit = HOME_KIT, x = 6) {
  const motion = new ActorMotion();
  motion.moveTo({ x, z: 0, yaw: FACING_NET });
  const view = createAthleteView(null as never, { look: DEFAULT_LOOKS.male, kit, number, fontFamily: "sans-serif" });
  const bones = BONE_NAMES.map((name) => view.root.getObjectByName(name) as Bone);
  return { motion, view, bones };
}
type Rig = ReturnType<typeof createRig>;

/** Mô phỏng 240 nhịp mỗi giây, vẽ 60 khung hình mỗi giây. `script` chạy trước mỗi nhịp, `each` sau mỗi khung hình. */
function run(rigs: Rig[], from: number, to: number, script?: (time: number) => void, each?: (time: number) => void, lookAt = BALL) {
  for (let tick = Math.round(from / FIXED_STEP); tick * FIXED_STEP < to - 1e-9; tick++) {
    const time = tick * FIXED_STEP;
    script?.(time);
    for (const { motion } of rigs) motion.update(time, FIXED_STEP);
    if (tick % 4) continue;
    for (const { motion, view } of rigs) view.update({ motion, placement: motion.placement, time, delta: FRAME, lookAt, isHolding: false });
    each?.(time);
  }
}

const at = (time: number, moment: number) => Math.abs(time - moment) < FIXED_STEP / 2;
/** Đặt thẳng nhân vật vào tư thế của clip tại `clipTime` rồi vẽ một khung hình. */
function showPose({ motion, view }: Rig, def: ClipDef, clipTime: number, time: number, lookAt: Vector3 | null = null) {
  motion.pose(def, clipTime, time, 0);
  motion.update(time, FIXED_STEP);
  view.update({ motion, placement: motion.placement, time, delta: FRAME, lookAt, isHolding: false });
}
const playClip = ({ motion }: Rig, def: ClipDef, time: number, fade: number) =>
  motion.play([{ kind: "clip", def, start: time, rate: 1, from: { ...motion.placement }, fade }]);
const isHead = (name: string) => name === "neck" || name === "head";
/** Chênh lệch lớn nhất giữa các thành phần của hai phép xoay; đo góc thì mất chính xác khi hai phép xoay gần trùng nhau. */
function apart(a: Quaternion, b: Quaternion) {
  const sign = a.dot(b) < 0 ? -1 : 1;
  return Math.max(Math.abs(a.x - sign * b.x), Math.abs(a.y - sign * b.y), Math.abs(a.z - sign * b.z), Math.abs(a.w - sign * b.w));
}
/** Tư thế đang vẽ của hai người lệch nhau nhiều nhất bao nhiêu, không tính đầu và cổ (hai khớp này còn quay theo bóng). */
const getDifference = (a: Rig, b: Rig) => Math.max(...a.bones.map((bone, i) => (isHead(bone.name) ? 0 : apart(bone.quaternion, b.bones[i].quaternion))));

describe("bàn chân trụ không trượt", () => {
  /** [sang trái, tới trước, mức trượt cho phép so với tốc độ chạy]. Chạy chéo có trộn thế đứng nên lỏng hơn. */
  const cases: [number, number, number][] = [
    [0, 1.4, 0.03], [0, 2.2, 0.08], [0, 3, 0.1], [0, 4, 0.08], [0, 5, 0.05], [0, 5.7, 0.1], [0, 6.4, 0.12],
    [2.2, 0, 0.05], [4, 0, 0.05], [-4, 0, 0.05], [0, -1.8, 0.08], [0, -3, 0.05],
    [2.83, 3.54, 0.06], [-2.83, 3.54, 0.06], [2.83, -2.12, 0.06], [3, 3, 0.18], [-2, 3, 0.18], [2.5, -2, 0.18],
  ];
  it.each(cases)("vận tốc (%f, %f) m/s", (left, forward, tolerance) => {
    const rig = createRig();
    rig.motion.moveTo({ x: forward > 0 ? 11.5 : forward < 0 ? 1 : 6, z: -6 * Math.sign(left), yaw: FACING_NET });
    const last = { left: new Vector3(), right: new Vector3() };
    const samples: { height: number; slide: number }[] = [];
    run([rig], 0, 1.7, () => rig.motion.steer(-forward, left), (time) => {
      const isAtSpeed = Math.abs(rig.motion.velocity.length() - Math.hypot(left, forward)) < 0.05;
      for (const side of ["left", "right"] as const) {
        const toes = rig.view.bones[`${side}Toes`];
        if (time > 0.9 && isAtSpeed) samples.push({ height: toes.y, slide: Math.hypot(toes.x - last[side].x, toes.z - last[side].z) / FRAME });
        last[side].copy(toes);
      }
    });
    expect(samples.length).toBeGreaterThan(40);
    const floor = Math.min(...samples.map(({ height }) => height));
    // Bàn chân không lún dưới sàn dù đang trộn nhiều dáng.
    expect(floor).toBeGreaterThan(0.015);
    const planted = samples.filter(({ height }) => height < floor + 0.004).map(({ slide }) => slide).sort((a, b) => a - b);
    expect(planted.length).toBeGreaterThan(8);
    expect(planted[planted.length >> 1] / Math.hypot(left, forward)).toBeLessThan(tolerance);
  });
});

describe("chuyển tiếp giữa các động tác", () => {
  /** Giới hạn tốc độ xoay của một khớp (rad/s) quanh lúc chuyển tiếp; riêng các clip thì có đoạn vung tay nhanh hơn. */
  const LIMIT = 50;
  const D02 = getClip("D02");
  const scenarios: [string, number, [number, number][], (rig: Rig, time: number) => void][] = [
    ["xuất phát rồi dừng", 2.2, [[0, 2.2]], (rig, time) => rig.motion.steer(time > 0.2 && time < 1.2 ? -5 : 0, 0)],
    ["cắt hướng", 2, [[0, 2]], (rig, time) => rig.motion.steer(time < 0.2 ? 0 : time < 1 ? -5 : 0, time < 1 ? 0 : 4)],
    ["quay đầu chạy ngược lại", 2, [[0, 2]], (rig, time) => rig.motion.steer(time < 0.2 ? 0 : time < 1 ? -5 : 3, 0)],
    ["chạy tới sát lưới thì bị chặn lại", 2, [[0, 2]], (rig, time) => rig.motion.steer(time > 0.2 ? -5 : 0, 0)],
    ["xoay người tại chỗ", 1.6, [[0, 1.6]], (rig, time) => (rig.motion.facing = time > 0.2 ? FACING_NET + 1.4 : FACING_NET)],
    ["đang ăn mừng thì chạy đi", 2, [[0, 2]], (rig, time) => {
      if (at(time, 0.5)) rig.motion.react("celebrate", time);
      rig.motion.steer(time > 1.2 && time < 1.7 ? -5 : 0, 0);
    }],
    ["đang chạy thì đệm bóng rồi chạy tiếp", 3.2, [[0.6, 1.1], [0.8 + D02.duration - 0.2, 3.2]], (rig, time) => {
      if (at(time, 0.8)) playClip(rig, D02, time, 0.1);
      rig.motion.steer(time < 0.8 ? -4 : time > 0.8 + D02.duration + 0.1 && time < 2.8 ? 3 : 0, 0);
    }],
    ["giương tay lấy đà rồi đánh", 1.6, [[0, 0.95]], (rig, time) => {
      const contact = D02.ball!.contact!.at;
      rig.motion.steer(time > 0.2 && time < 0.9 ? -2.2 : 0, 0);
      if (time > 0.4 && time < 0.9) rig.motion.overlay = { def: D02, time: contact - 0.17 };
      if (time >= 0.9) {
        rig.motion.overlay = null;
        if (time < 1) rig.motion.pose(D02, contact - 0.17 + ((time - 0.9) / 0.1) * 0.17, time, 0.08);
        else if (rig.motion.current) rig.motion.release(time);
      }
    }],
  ];
  it.each(scenarios)("%s: không khớp nào xoay quá nhanh", (_name, seconds, windows, script) => {
    const rig = createRig(7, HOME_KIT, 4);
    const previous = rig.bones.map(() => new Quaternion());
    let [worst, where] = [0, ""];
    run([rig], 0, seconds, (time) => script(rig, time), (time) => {
      rig.bones.forEach((bone, i) => {
        const speed = previous[i].angleTo(bone.quaternion) / FRAME;
        previous[i].copy(bone.quaternion);
        if (time > 0 && speed > worst && windows.some(([from, to]) => time >= from && time <= to)) [worst, where] = [speed, `${bone.name} lúc ${time.toFixed(2)}s`];
      });
    });
    expect(worst, where).toBeLessThan(LIMIT);
  });

  it("đổi động tác không làm tư thế nhảy cóc, chỉ cắt cảnh (fade 0) mới đổi tức thì", () => {
    const rig = createRig();
    const shown = rig.bones.map(() => new Quaternion());
    const jumpAt = (moment: number, fade: number) => {
      let jump = 0;
      run([rig], moment - 0.3, moment + FRAME, (time) => {
        if (at(time, moment)) playClip(rig, getClip("O07"), time, fade);
      }, (time) => {
        if (at(time, moment)) jump = Math.max(...rig.bones.map((bone, i) => shown[i].angleTo(bone.quaternion)));
        rig.bones.forEach((bone, i) => shown[i].copy(bone.quaternion));
      });
      return jump;
    };
    run([rig], 0, 0.1);
    const teleports = rig.view.teleports;
    expect(jumpAt(0.4, 0.2)).toBeLessThan(0.25);
    expect(rig.view.teleports).toBe(teleports);
    rig.motion.release(0.5, 0);
    expect(jumpAt(1, 0)).toBeGreaterThan(0.6);
    expect(rig.view.teleports).toBeGreaterThan(teleports);
  });
});

describe("tư thế lúc chạm bóng", () => {
  it.each(["D02", "S01", "O07", "B03"])("%s: mọi lớp phụ đã tắt hẳn, tư thế là của chính clip", (id) => {
    const def = getClip(id);
    const contact = def.ball!.contact!.at;
    // Người thứ nhất đang chạy, đang ngả người và vừa bị bóng đập trúng; người thứ hai đứng yên vào thẳng clip.
    const [busy, bare] = [createRig(3), createRig(11)];
    let checked = false;
    run([busy, bare], 0, 0.8 + contact + 2 * FRAME, (time) => {
      busy.motion.steer(time < 0.8 ? -4 : 0, 0);
      bare.motion.moveTo(busy.motion.placement);
      if (at(time, 0.75)) busy.view.flinch("body", new Vector3(0, 1, 3));
      if (!at(time, 0.8)) return;
      playClip(busy, def, time, 0.1);
      playClip(bare, def, time, 0);
    }, (time) => {
      if (time < 0.8 + contact - FRAME / 2) return;
      checked = true;
      expect(getDifference(busy, bare), `lúc ${time.toFixed(3)}s`).toBeLessThan(1e-6);
      expect(busy.view.bones.hips.distanceTo(bare.view.bones.hips)).toBeLessThan(1e-6);
      expect(busy.view.getTouchPoint(def.ball!.contact!.by).distanceTo(bare.view.getTouchPoint(def.ball!.contact!.by))).toBeLessThan(1e-6);
    });
    expect(checked).toBe(true);
  });

  it.each(["D02", "O07"])("%s: bóng trúng người giữa lúc đang vung tay thì cú giật tắt hẳn trước lúc tay chạm bóng, sau đó không bật lại", (id) => {
    const def = getClip(id);
    const contact = def.ball!.contact!.at;
    const [struck, calm] = [createRig(5), createRig(5)];
    let [seen, checked] = [0, 0];
    run([struck, calm], 0, 0.2 + contact + 0.3, (time) => {
      if (!at(time, 0.2)) return;
      playClip(struck, def, time, 0.1);
      playClip(calm, def, time, 0.1);
    }, (time) => {
      // Không có lần đổi động tác nào sau cú giật, nên không có chuyển tiếp nào che nó.
      if (at(time, 0.2 + Math.round((contact - 0.2) / FRAME) * FRAME)) struck.view.flinch("body", new Vector3(0, 1, 4));
      const difference = getDifference(struck, calm);
      if (time < 0.2 + contact - FRAME / 2) return void (seen = Math.max(seen, difference));
      checked++;
      expect(difference, `lúc ${time.toFixed(3)}s`).toBeLessThan(1e-6);
    });
    expect(seen).toBeGreaterThan(0.017);
    expect(checked).toBeGreaterThan(10);
  });

  it("đòn đánh do người chơi ra tay: chuyển tiếp xong trước lúc chạm", () => {
    const def = getClip("D02");
    const contact = def.ball!.contact!.at;
    const [busy, bare] = [createRig(3), createRig(11)];
    // Nén 0,17 giây cuối của cú vung vào 0,1 giây như bộ điều khiển vẫn làm.
    const clipTime = (time: number) => contact - 0.17 + Math.min(1, (time - 0.6) / 0.1) * 0.17;
    run([busy, bare], 0, 0.7 + FRAME, (time) => {
      bare.motion.moveTo(busy.motion.placement);
      if (time < 0.6) {
        busy.motion.steer(-2.2, 0);
        busy.motion.overlay = { def, time: contact - 0.17 };
        return;
      }
      busy.motion.overlay = null;
      busy.motion.pose(def, clipTime(time), time, 0.08);
      bare.motion.pose(def, clipTime(time), time, 0);
    });
    expect(getDifference(busy, bare)).toBeLessThan(1e-6);
    expect(busy.view.getTouchPoint("forearms").distanceTo(bare.view.getTouchPoint("forearms"))).toBeLessThan(1e-6);
  });
});

describe("giật mình khi bóng đập vào", () => {
  it.each(["receive", "block", "body"] as FlinchKind[])("%s: chỉ đổi hình ảnh, khung va chạm và chỗ chạm bóng giữ nguyên", (kind) => {
    const def = getClip(kind === "block" ? "B03" : "D02");
    const { at: contact, by } = def.ball!.contact!;
    const [struck, calm] = [createRig(5), createRig(5)];
    const from = new Vector3(-2, 2.5, 1.5);
    const PROBES = [new Vector3(5.6, 1.2, 0.3), new Vector3(6.2, 0.4, -0.2), new Vector3(5.8, 2.2, 0)];
    const normal = new Vector3();
    let [seen, afterwards] = [0, 1];
    run([struck, calm], 0, 0.2 + contact + 0.6, (time) => {
      if (!at(time, 0.2)) return;
      playClip(struck, def, time, 0.1);
      playClip(calm, def, time, 0.1);
    }, (time) => {
      if (at(time, 0.2 + Math.round(contact / FRAME) * FRAME)) struck.view.flinch(kind, from);
      struck.view.colliders.forEach((collider, i) => {
        for (const point of PROBES) expect(collider.distance(point, normal)).toBe(calm.view.colliders[i].distance(point, normal));
      });
      expect(struck.view.getTouchPoint(by).distanceTo(calm.view.getTouchPoint(by))).toBe(0);
      for (const name of BONE_NAMES) expect(struck.view.bones[name].distanceTo(calm.view.bones[name])).toBe(0);
      expect(struck.motion.current?.time).toBe(calm.motion.current?.time);
      afterwards = getDifference(struck, calm);
      seen = Math.max(seen, afterwards);
    });
    // Nhìn thấy được (một khớp lệch trên 2 độ) rồi trả về hẳn trong chưa đầy nửa giây.
    expect(seen).toBeGreaterThan(0.017);
    expect(afterwards).toBeLessThan(1e-6);
  });

  it("vào động tác mới thì cú giật đang dở tắt theo nhịp chuyển tiếp", () => {
    const def = getClip("D02");
    const [struck, calm] = [createRig(5), createRig(5)];
    let difference = 1;
    run([struck, calm], 0, 0.36, (time) => {
      if (!at(time, 0.25)) return;
      playClip(struck, def, time, 0.08);
      playClip(calm, def, time, 0.08);
    }, (time) => {
      if (at(time, 0.2)) struck.view.flinch("body", new Vector3(0, 1, 4));
      difference = getDifference(struck, calm);
      if (at(time, 0.25)) expect(difference).toBeGreaterThan(0.01);
    });
    expect(difference).toBeLessThan(1e-6);
  });
});

describe("sức sống khi đứng", () => {
  it("mười hai người đứng yên không ai đóng băng, không ai cùng nhịp với ai", () => {
    const rigs = [...Array.from({ length: 6 }, (_, i) => createRig(i + 1, HOME_KIT)), ...Array.from({ length: 6 }, (_, i) => createRig(i + 1, AWAY_KIT))];
    const chest = BONE_NAMES.indexOf("chest");
    const leg = BONE_NAMES.indexOf("leftUpperLeg");
    const track = rigs.map(() => [] as Quaternion[]);
    const stance = rigs.map(() => [] as Quaternion[]);
    run(rigs, 0, 4, undefined, (time) => {
      if (Math.round(time / FRAME) % 6) return;
      rigs.forEach(({ bones }, i) => {
        track[i].push(bones[chest].quaternion.clone());
        stance[i].push(bones[leg].quaternion.clone());
      });
    });
    const spread = (samples: Quaternion[]) => Math.max(...samples.map((sample) => sample.angleTo(samples[0])));
    for (const samples of track) expect(spread(samples)).toBeGreaterThan(0.01);
    for (let a = 0; a < rigs.length; a++) {
      for (let b = a + 1; b < rigs.length; b++) {
        const farthest = (samples: Quaternion[][]) => Math.max(...samples[a].map((sample, i) => sample.angleTo(samples[b][i])));
        expect(farthest(track), `ngực ${a} và ${b}`).toBeGreaterThan(0.004);
        // Cả dáng nhún của thế nghỉ cũng lệch pha, không chỉ hơi thở.
        expect(farthest(stance), `chân ${a} và ${b}`).toBeGreaterThan(0.002);
      }
    }
  });

  it("hai người khác đội không ai thở, đung đưa và nhún cùng nhịp với ai", () => {
    // Số áo cách nhau 8 ở hai đội là cặp có pha thế nghỉ gần nhau nhất với hai bộ áo mặc định.
    const rigs = [...[2, 6, 8, 12].map((number) => createRig(number, HOME_KIT)), ...[10, 14, 16, 20].map((number) => createRig(number, AWAY_KIT))];
    const signals = rigs.map(() => [[], [], [], []] as number[][]);
    run(rigs, 0, 24, undefined, (time) => {
      if (time < 4) return;
      rigs.forEach(({ view, bones }, i) => {
        const spine = bones[BONE_NAMES.indexOf("spine")].quaternion;
        [spine.x, spine.z, view.bones.hips.y, view.bones.leftHand.y].forEach((value, k) => signals[i][k].push(value));
      });
    }, null as never);
    const correlate = (a: number[], b: number[]) => {
      const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
      const [ma, mb] = [mean(a), mean(b)];
      let [ab, aa, bb] = [0, 0, 0];
      a.forEach((value, i) => {
        ab += (value - ma) * (b[i] - mb);
        aa += (value - ma) ** 2;
        bb += (b[i] - mb) ** 2;
      });
      return ab / Math.sqrt(aa * bb);
    };
    for (let a = 0; a < rigs.length; a++) {
      for (let b = a + 1; b < rigs.length; b++) {
        // Hơi thở, đung đưa, độ cao chậu và độ cao bàn tay: trùng nhịp là giống nhau ở ít nhất ba trong bốn.
        const alike = signals[a].filter((signal, k) => correlate(signal, signals[b][k]) > 0.9).length;
        expect(alike, `người ${a} và ${b}`).toBeLessThan(3);
      }
    }
  });

  it("hơi thở và ngả người không còn khi đang diễn clip toàn thân", () => {
    const def = getClip("A16");
    const [a, b] = [createRig(1), createRig(9)];
    run([a, b], 0, 1, (time) => {
      if (!at(time, 0.2)) return;
      playClip(a, def, time, 0.1);
      playClip(b, def, time, 0.1);
    });
    expect(getDifference(a, b)).toBeLessThan(1e-6);
  });
});

describe("chi phí mỗi khung hình", () => {
  it("update không cấp phát quaternion, vector và không giải lại tư thế", () => {
    const rig = createRig();
    const D02 = getClip("D02");
    const script = (offset: number) => (time: number) => {
      const t = time - offset;
      rig.motion.steer(t > 0.1 && t < 0.9 ? -4 : 0, t > 0.5 && t < 0.9 ? 3 : 0);
      if (t > 0.3 && t < 0.9) rig.motion.overlay ??= { def: D02, time: D02.ball!.contact!.at - 0.17, ease: { contact: D02.ball!.contact!.at, weight: 0.5 } };
      if (at(t, 0.9)) rig.motion.overlay = null;
      if (at(t, 0.95)) playClip(rig, D02, time, 0.1);
      if (at(t, 1.5)) rig.view.flinch("receive", BALL);
      if (at(t, 2.5)) rig.motion.react("celebrate", time);
    };
    // Vòng đầu để mọi bộ đệm (clip đã nướng, tư thế lấy đà, tư thế cầm bóng) được dựng xong.
    for (const id of ["A16", "E08"]) getAnimation(getClip(id));
    run([rig], 0, 4, script(0));
    const clones = [vi.spyOn(Quaternion.prototype, "clone"), vi.spyOn(Vector3.prototype, "clone")];
    // Tách mảng tạm (`[a, b] = [x, y]`) và for...of trên mảng đều đi qua hàm này, mỗi lần là một mảng hoặc một bộ lặp mới.
    const iterate = Array.prototype[Symbol.iterator];
    const own = /gameplay\/(actor-motion|athlete-view|swing-ease)\.ts/;
    let iterated = 0;
    Array.prototype[Symbol.iterator] = function count(this: unknown[]) {
      if (own.test(new Error().stack?.split("\n")[2] ?? "")) iterated++;
      return iterate.call(this);
    };
    const solvesBefore = solves.count;
    try {
      run([rig], 4, 8, script(4));
    } finally {
      Array.prototype[Symbol.iterator] = iterate;
    }
    for (const spy of clones) {
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    }
    // Phần chuyển động và hiển thị chỉ còn vài lần lúc có sự kiện (vào clip, bị bóng đập), không phải mỗi khung hình.
    expect(iterated).toBeLessThan(20);
    expect(solves.count).toBe(solvesBefore);
  });

  it("hình dựng lại giữa lúc đang chuyển động tác vào thẳng tư thế hiện tại, không trộn từ tư thế gốc dang tay", () => {
    const old = createRig();
    run([old], 0, 0.5);
    // Đang giữa nhịp chuyển tiếp sang cú đập thì người chơi đổi ngoại hình: hình cũ bị thay bằng hình mới.
    playClip(old, getClip("O07"), 0.5, 0.25);
    run([old], 0.5, 0.6);
    const fresh = { motion: old.motion, view: createRig().view };
    const frame = { motion: old.motion, placement: old.motion.placement, time: 0.6, delta: FRAME, lookAt: BALL, isHolding: false };
    fresh.view.update(frame);
    expect(fresh.view.teleports).toBe(1);
    // Tư thế gốc dang hai tay ngang vai; cú đập lúc này tay đang ở thấp. Hình mới phải ở ngay tư thế của clip.
    const target = createRig();
    target.motion.pose(getClip("O07"), old.motion.current!.time, 0.6, 0);
    target.motion.moveTo(old.motion.placement);
    target.motion.update(0.6, FIXED_STEP);
    target.view.update({ ...frame, motion: target.motion });
    for (const name of ["leftHand", "rightHand", "leftFoot", "rightFoot", "head"] as const) {
      expect(fresh.view.bones[name].distanceTo(target.view.bones[name])).toBeLessThan(0.03);
    }
  });

  it("tự cập nhật mô hình mỗi khung hình và chuyển tiếp mức chi tiết, bóng đổ, giải phóng", () => {
    const rig = createRig();
    const athlete = made.athletes.at(-1)!;
    run([rig], 0, 3 * FRAME);
    expect(athlete.update).toHaveBeenCalledTimes(3);
    expect(athlete.update).toHaveBeenLastCalledWith(FRAME);
    rig.view.setDetail("far");
    rig.view.setShadow(false);
    expect(athlete.setDetail).toHaveBeenCalledWith("far");
    expect(athlete.setShadow).toHaveBeenCalledWith(false);
    rig.view.dispose();
    expect(athlete.dispose).toHaveBeenCalledOnce();
  });
});

describe("đầu nhìn theo bóng", () => {
  const DEG = 180 / Math.PI;
  /** Hướng đầu so với thân (độ): `side` sang trái so với hướng ngực, `pitch` ngẩng so với phương ngang, `back` ngửa so với ngực. */
  function getHead({ bones }: Rig) {
    const world = (name: string) => bones[BONE_NAMES.indexOf(name as never)].getWorldQuaternion(new Quaternion());
    const head = new Vector3(0, 0, 1).applyQuaternion(world("head"));
    const chest = new Vector3(0, 0, 1).applyQuaternion(world("chest"));
    const across = new Vector3(1, 0, 0).applyQuaternion(world("chest"));
    const side = Math.atan2(head.x, head.z) - Math.atan2(-across.z, across.x);
    return { side: Math.atan2(Math.sin(side), Math.cos(side)) * DEG, pitch: Math.asin(head.y) * DEG, back: (Math.asin(head.y) - Math.asin(chest.y)) * DEG };
  }
  /** Đứng nghỉ ở (6, 0), mặt quay về lưới (-x), nhìn điểm `target` cho tới khi đầu quay xong. */
  function lookAt(target: Vector3, script?: (rig: Rig) => void) {
    const rig = createRig();
    run([rig], 0, 1.2, () => script?.(rig), undefined, target);
    return getHead(rig);
  }

  it("bóng nằm ngay dưới chân: đầu cúi vừa phải, mặt vẫn thấy được từ phía trước", () => {
    const ball = new Vector3(5.65, 0.105, 0);
    // Đứng nghỉ, rồi vừa đi khom vừa dẫn bóng trước mũi chân.
    for (const script of [undefined, ({ motion }: Rig) => (motion.steer(-2.2, 0), ball.setX(motion.placement.x - 0.35))]) {
      const { pitch } = lookAt(ball, script);
      expect(pitch).toBeLessThan(-20);
      expect(pitch).toBeGreaterThan(-31);
    }
  });

  it("bóng trên cao: đầu ngẩng có giới hạn, và không ngửa quá so với thân đang đổ tới trước", () => {
    for (const target of [new Vector3(3, 6, 0), new Vector3(5.95, 5.7, 0)]) {
      const { pitch, back, side } = lookAt(target);
      expect(pitch).toBeGreaterThan(20);
      expect(pitch).toBeLessThan(41);
      expect(back).toBeLessThan(76);
      // Bóng thẳng trên đỉnh đầu không làm đầu xoay sang bên.
      expect(Math.abs(side)).toBeLessThan(5);
    }
  });

  it("bóng ở bên cạnh: đầu quay sang nhưng không quá giới hạn của cổ; bóng sau lưng thì thôi nhìn", () => {
    for (const sign of [1, -1]) {
      const { side } = lookAt(new Vector3(6.3, 1.7, 3 * sign));
      expect(side * sign).toBeGreaterThan(35);
      expect(side * sign).toBeLessThan(56);
    }
    expect(Math.abs(lookAt(new Vector3(9, 1.7, 0)).side)).toBeLessThan(3);
  });

  it("clip tự đưa đầu ra ngoài giới hạn thì giữ nguyên, không bị kéo về", () => {
    // Giữa cú đập, đầu của clip ngửa nhìn bóng; bóng ở đúng hướng ấy thì đầu không được quay ngược lại.
    const def = getClip("O07");
    const [looking, plain] = [createRig(), createRig()];
    const head = BONE_NAMES.indexOf("head");
    const ahead = new Vector3();
    let worst = 0;
    for (let frame = 0; frame < 80; frame++) {
      const time = frame * FRAME;
      showPose(plain, def, Math.min(time, def.duration), time);
      const forward = new Vector3(0, 0, 1).applyQuaternion(plain.bones[head].getWorldQuaternion(new Quaternion()));
      ahead.copy(plain.view.bones.head).addScaledVector(forward, 3);
      showPose(looking, def, Math.min(time, def.duration), time, ahead);
      worst = Math.max(worst, looking.bones[head].getWorldQuaternion(new Quaternion()).angleTo(plain.bones[head].getWorldQuaternion(new Quaternion())));
    }
    expect(worst * DEG).toBeLessThan(1);
  });
});

describe("khung va chạm của đầu", () => {
  const head = (rig: Rig) => rig.view.colliders[1];
  const normal = new Vector3();

  it("ôm hộp sọ đang vẽ và đi theo khi đầu nghiêng", () => {
    const rig = createRig();
    const bone = rig.bones[BONE_NAMES.indexOf("head")];
    for (const [id, moment] of [["A02", 0.1], ["O07", 0.5], ["D07", 0.4]] as const) {
      showPose(rig, getClip(id), moment, moment);
      let [outside, inside] = [0, 0];
      for (let angle = 0; angle < 360; angle += 30) {
        for (const level of [-0.9, -0.5, 0, 0.5, 0.9, 1]) {
          // Điểm trên mặt sọ ở tư thế gốc, đưa theo khớp đầu đang hiển thị.
          const point = getSkullPoint((angle * Math.PI) / 180, level).sub(REST_POSITIONS.head).applyQuaternion(bone.getWorldQuaternion(new Quaternion())).add(rig.view.bones.head);
          const gap = head(rig).distance(point, normal);
          [outside, inside] = [Math.max(outside, gap), Math.max(inside, -gap)];
        }
      }
      // Bóng không lún vào đầu quá 2,5 cm ở chỗ nào, và khung va chạm không phình ra ngoài đầu quá 3,5 cm.
      expect(outside, id).toBeLessThan(0.025);
      expect(inside, id).toBeLessThan(0.035);
    }
  });

  it("không chắn chỗ tay chạm bóng của bất kỳ động tác nào", () => {
    const rig = createRig();
    for (const def of Object.values(CLIPS)) {
      const contact = def.ball?.contact;
      if (!contact) continue;
      showPose(rig, def, contact.at, 1);
      // Tâm bóng lúc chạm cách khung va chạm của đầu hơn bán kính bóng ít nhất 2 cm.
      expect(head(rig).distance(rig.view.getTouchPoint(contact.by), normal), def.id).toBeGreaterThan(0.105 + 0.02);
    }
  });
});
