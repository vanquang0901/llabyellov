import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { buildAthleteGeometry } from "./body-geometry";
import { CLIPS, getClip, HELPER_CLIPS } from "./clips";
import { BONE_NAMES, REST_POSITIONS, SKIN_BONE_NAMES } from "./skeleton";
import { createPoseSolver, getContactPoint, type SolvedPose } from "./solve-pose";

const ALL = [...CLIPS, ...HELPER_CLIPS];
const sampleTimes = (duration: number, step = 1 / 30) =>
  Array.from({ length: Math.floor(duration / step) + 1 }, (_, i) => i * step);
const ARM_JOINTS = BONE_NAMES.filter((name) => /(Shoulder|UpperArm|LowerArm|Hand)$/.test(name));

/** Tốc độ góc lớn nhất (rad/s) của các khớp tay giữa hai khung hình 60 Hz liền nhau. */
function getFastestArmJoint(id: string) {
  const def = getClip(id);
  const solver = createPoseSolver(def);
  const step = 1 / 60;
  let fastest = { speed: 0, bone: "", time: 0 };
  let previous = solver.solve(0).locals;
  for (let time = step; time <= def.duration; time += step) {
    const { locals } = solver.solve(time);
    for (const bone of ARM_JOINTS) {
      const speed = previous[bone].angleTo(locals[bone]) / step;
      if (speed > fastest.speed) fastest = { speed, bone, time };
    }
    previous = locals;
  }
  return fastest;
}

describe("danh sách động tác", () => {
  it("đủ 87 mã theo tài liệu và không trùng", () => {
    const count = (prefix: RegExp) => CLIPS.filter(({ id }) => prefix.test(id)).length;
    expect([/^A/, /^O/, /^S\d/, /^D/, /^B/, /^SV/, /^E/].map(count)).toEqual([18, 14, 10, 12, 10, 9, 14]);
    expect(new Set(ALL.map(({ id }) => id)).size).toBe(ALL.length);
  });

  it("clip phụ trợ nằm ngoài 87 mã: đủ dáng chạy nước rút, chạy chéo, đổi chân xoay người, có nhãn tiếng Việt", () => {
    expect(CLIPS).toHaveLength(87);
    expect(HELPER_CLIPS.map(({ id }) => id).sort()).toEqual(["A09R", "A15S", "A19", "A20", "A21", "A22", "A23", "A24", "E10B", "E10F", "E10R"]);
    for (const { id, label } of HELPER_CLIPS) expect(label.trim().length, id).toBeGreaterThan(0);
    // Chạy chéo phải là ảnh lật của chạy chéo trái, để hai bên cùng một sải chân.
    for (const [left, right] of [["A20", "A21"], ["A22", "A23"]]) {
      const [a, b] = [getClip(left).velocity!, getClip(right).velocity!];
      expect(b[0]).toBeCloseTo(-a[0], 6);
      expect(b[1]).toBeCloseTo(a[1], 6);
    }
    expect(getClip("A19").velocity![1]).toBeGreaterThan(getClip("A05").velocity![1]);
  });

  it("clip dẫn và đồng đội đều tồn tại", () => {
    for (const { leadIn, partners = [] } of ALL) {
      if (leadIn) expect(getClip(leadIn)).toBeDefined();
      for (const { clip } of partners) expect(getClip(clip)).toBeDefined();
    }
  });
});

describe.each(ALL.map((def) => [def.id, def.name, def] as const))("%s %s", (_id, _name, def) => {
  const solver = createPoseSolver(def);
  const frames = sampleTimes(def.duration).map((time) => ({ time, pose: solver.solve(time), lift: solver.getLift(time) }));

  it("tay chân với tới đích, không bị kéo giãn", () => {
    for (const { time, pose } of frames) {
      for (const [limb, error] of Object.entries(pose.overreach)) {
        expect(error, `${limb} lúc ${time.toFixed(2)}s`).toBeLessThan(0.05);
      }
    }
  });

  it("không khớp nào lún xuống sàn", () => {
    for (const { time, pose } of frames) {
      for (const [bone, { y }] of Object.entries(pose.positions)) {
        expect(y, `${bone} lúc ${time.toFixed(2)}s`).toBeGreaterThan(0.005);
      }
    }
  });

  it("chuyển động liên tục, không giật", () => {
    for (let i = 1; i < frames.length; i++) {
      for (const bone of ["hips", "head", "leftHand", "rightHand", "leftFoot", "rightFoot"] as const) {
        const speed = frames[i].pose.positions[bone].distanceTo(frames[i - 1].pose.positions[bone]) * 30;
        expect(speed, `${bone} lúc ${frames[i].time.toFixed(2)}s`).toBeLessThan(21);
      }
    }
  });

  // Bộ giải có điểm kỳ dị (lòng bàn tay song song cẳng tay, cổ tay lướt sát khớp vai, tay duỗi dọc hướng
  // khuỷu): khung chính dẫn tay đi qua đó thì bàn tay hay cả cánh tay lật trong đúng một khung hình. Cú vung
  // tay thật nhanh nhất trong các clip là 31 rad/s.
  it("khớp tay không lật trong một khung hình", () => {
    const { speed, bone, time } = getFastestArmJoint(def.id);
    expect(speed, `${bone} lúc ${time.toFixed(2)}s`).toBeLessThan(38);
  });

  const contact = def.ball?.contact;
  if (contact) {
    it("điểm chạm bóng nằm trong clip và trên mặt sàn", () => {
      expect(contact.at).toBeLessThan(def.duration);
      const point = getContactPoint(solver.solve(contact.at), contact.by);
      expect(point.y).toBeGreaterThan(0.1);
      expect(Number.isFinite(point.lengthSq())).toBe(true);
    });
  }
});

describe("clip nối tiếp khớp tư thế", () => {
  const joints = ["hips", "chest", "head", "leftHand", "rightHand", "leftFoot", "rightFoot"] as const;
  const gap = (from: string, to: string) => {
    const [a, b] = [getClip(from), getClip(to)];
    const end = createPoseSolver(a).solve(a.duration).positions;
    const start = createPoseSolver(b).solve(0).positions;
    return Math.max(...joints.map((joint) => new Vector3().copy(end[joint]).distanceTo(start[joint])));
  };

  it.each(CLIPS.filter(({ leadIn }) => leadIn).map(({ id, leadIn }) => [leadIn as string, id]))("%s → %s", (from, to) => {
    expect(gap(from, to)).toBeLessThan(0.02);
  });

  it.each(CLIPS.filter(({ ends }) => ends === "prone").map(({ id }) => id))("%s → A15", (id) => {
    // Lao ngang thì hướng thân lệch 90 độ, chỉ so độ cao và khoảng cách tới chậu.
    const [a, b] = [getClip(id), getClip("A15")];
    const [end, start] = [createPoseSolver(a).solve(a.duration).positions, createPoseSolver(b).solve(0).positions];
    for (const joint of joints) {
      expect(end[joint].y).toBeCloseTo(start[joint].y, 1);
      expect(end[joint].distanceTo(end.hips)).toBeCloseTo(start[joint].distanceTo(start.hips), 1);
    }
  });

  it.each(CLIPS.filter(({ ends }) => ends === "seated").map(({ id }) => id))("%s → A15S", (id) => {
    expect(gap(id, "A15S")).toBeLessThan(0.05);
  });
});

describe("tay và đầu", () => {
  // Đỉnh lưới của đầu với kiểu tóc ngắn nhất, ở tư thế gốc. Bàn tay là đoạn cổ tay → đầu ngón dày 1,7 cm.
  const { position, skinIndex, skinWeight } = buildAthleteGeometry("male", "crew", "near").attributes;
  const head: Vector3[] = [];
  for (let i = 0; i < position.count; i++) {
    let share = 0;
    for (let k = 0; k < 4; k++) if (/^(head|hair)/.test(SKIN_BONE_NAMES[skinIndex.getComponent(i, k)])) share += skinWeight.getComponent(i, k);
    if (share > 0.99) head.push(new Vector3().fromBufferAttribute(position, i));
  }
  const HAND = { length: 0.165, radius: 0.017 };
  const [toHead, wrist, along, offset] = [new Quaternion(), new Vector3(), new Vector3(), new Vector3()];

  /** Bàn tay lún vào đầu sâu nhất bao nhiêu mét (âm là còn hở). */
  function getDepth({ positions, rotations }: SolvedPose) {
    let depth = -Infinity;
    toHead.copy(rotations.head).invert();
    for (const [side, sign] of [["left", 1], ["right", -1]] as const) {
      wrist.copy(positions[`${side}Hand`]).sub(positions.head).applyQuaternion(toHead).add(REST_POSITIONS.head);
      along.set(HAND.length * sign, 0, 0).applyQuaternion(rotations[`${side}Hand`]).applyQuaternion(toHead);
      for (const point of head) {
        const t = Math.min(1, Math.max(0, offset.copy(point).sub(wrist).dot(along) / along.lengthSq()));
        depth = Math.max(depth, HAND.radius - offset.addScaledVector(along, -t).length());
      }
    }
    return depth;
  }

  // Lúc lấy đà chuyền thân còn chúi tới nên mặt ở trước vai hơn lúc chạm bóng; A17 thì ôm cái đầu to đang cúi và lắc.
  it.each(["S01", "S02", "S03", "S04", "S05", "S06", "S07", "S08", "S09", "S10", "A17"])("%s: bàn tay không cắm vào mặt, vào sọ", (id) => {
    const def = getClip(id);
    const solver = createPoseSolver(def);
    for (const time of sampleTimes(def.duration, 0.02)) expect(getDepth(solver.solve(time)), `lúc ${time.toFixed(2)}s`).toBeLessThan(0.003);
  });

  it("A17 đưa tay lên ôm đầu rồi hạ xuống đều, cánh tay không lật", () => {
    expect(getFastestArmJoint("A17").speed).toBeLessThan(20);
  });

  it("A17 giữ hai bàn tay sát đầu suốt lúc ôm, không buông ra xa", () => {
    const solver = createPoseSolver(getClip("A17"));
    for (const time of sampleTimes(1.2, 0.05)) expect(getDepth(solver.solve(0.5 + time)), `lúc ${(0.5 + time).toFixed(2)}s`).toBeGreaterThan(-0.04);
  });
});

