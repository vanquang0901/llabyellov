import { Color, PerspectiveCamera, Vector3, type InstancedBufferGeometry, type Mesh } from "three";
import { describe, expect, it } from "vitest";
import { createCameraShake } from "./camera-shake";
import { createFloorMarks, type FloorMarkKind } from "./floor-marks";
import { createImpactFlash } from "./impact-flash";
import { createParticles, type ParticleStyle } from "./particles";
import type { PulseStyle } from "./pulse-pool";
import { createRibbon } from "./ribbon";
import { QUALITY_PRESETS, VFX_CONFIG } from "./vfx-config";

const FRAME = 1 / 60;
const ORIGIN = new Vector3();
const FAR_BALL = new Vector3(0, 50, 0);

const camera = new PerspectiveCamera();
camera.position.set(6, 3, 0);

const { ballClearance, impactFlash } = VFX_CONFIG;
const DUST = VFX_CONFIG.landing.dust;
const RIBBON = { segments: 16, width: 0.1, tail: 0.3, color: "white", opacity: 0.5, clearance: ballClearance.trail };
const PULSE: PulseStyle = { color: new Color("white"), opacity: 0.5, life: 0.1, size: [0.2, 1] };

/** Mọi dữ liệu gửi lên GPU, để so trước và sau. */
const snapshot = ({ geometry }: Mesh) =>
  Object.fromEntries(Object.entries(geometry.attributes).map(([name, attribute]) => [name, Array.from(attribute.array)]));
const getBuffers = ({ geometry }: Mesh) => Object.values(geometry.attributes).map(({ array }) => array);
const getInstanceCount = ({ geometry }: Mesh) => (geometry as InstancedBufferGeometry).instanceCount;

function createDust(capacity = 64) {
  const particles = createParticles({ capacity, texture: "dust", clearance: ballClearance.particle });
  const run = (seconds: number, ball = FAR_BALL) => {
    for (let i = 0; i < Math.round(seconds / FRAME); i++) particles.update(FRAME, camera, ball);
  };
  const emit = (count: number, style: ParticleStyle = DUST, position = ORIGIN) => particles.emit({ style, count, position });
  const getAlphas = () => Array.from({ length: particles.activeCount }, (_, i) => particles.mesh.geometry.getAttribute("aColor").getW(i));
  return { particles, run, emit, getAlphas };
}

describe("hạt", () => {
  it("không vượt sức chứa và không cấp phát thêm bộ nhớ sau rất nhiều lần phát", () => {
    const { particles, run, emit } = createDust(64);
    const buffers = getBuffers(particles.mesh);
    for (let i = 0; i < 300; i++) {
      emit(7);
      run(FRAME);
      expect(particles.activeCount).toBeLessThanOrEqual(64);
    }
    expect(getInstanceCount(particles.mesh)).toBe(particles.activeCount);
    getBuffers(particles.mesh).forEach((buffer, i) => expect(buffer).toBe(buffers[i]));
  });

  it("chết sau khi hết đời, lâu nhất là 1,3 lần `life`", () => {
    const { particles, run, emit } = createDust();
    emit(20);
    run(DUST.life * 0.6);
    expect(particles.activeCount).toBe(20);
    run(DUST.life * 0.8);
    expect(particles.activeCount).toBe(0);
    expect(getInstanceCount(particles.mesh)).toBe(0);
  });

  it("tạm dừng thì không có gì thay đổi, kể cả với giấy đang nằm trên sàn", () => {
    const { paper } = VFX_CONFIG.feedback;
    const { particles, run, emit } = createDust();
    emit(8);
    emit(8, paper, new Vector3(0, 0.3, 0));
    run(0.3);
    const before = snapshot(particles.mesh);
    for (let i = 0; i < 10; i++) particles.update(0, camera, FAR_BALL);
    expect(snapshot(particles.mesh)).toEqual(before);
  });

  it("cộng dồn số hạt lẻ thay vì bỏ mất hoặc tung xúc xắc", () => {
    const { particles, emit } = createDust();
    const born = Array.from({ length: 10 }, () => {
      const before = particles.activeCount;
      emit(0.4);
      return particles.activeCount - before;
    });
    expect(born.reduce((sum, count) => sum + count)).toBe(4);
    expect(Math.max(...born)).toBe(1);
  });

  it("mức chất lượng thấp phát ít hạt hơn, tắt thì không phát hạt nào", () => {
    const born = (["off", "low", "medium", "high", "ultra"] as const).map((quality) => {
      const { particles, emit } = createDust(512);
      for (let i = 0; i < 20; i++) emit(10 * QUALITY_PRESETS[quality].particleScale);
      return particles.activeCount;
    });
    expect(born).toEqual([0, 70, 140, 200, 260]);
  });

  it("chạy lại từ đầu cho kết quả giống hệt", () => {
    const [first, second] = [createDust(), createDust()].map(({ particles, run, emit }) => {
      emit(12);
      run(0.2);
      return snapshot(particles.mesh);
    });
    expect(second).toEqual(first);
  });

  it("không rơi xuyên sàn", () => {
    const { particles, run, emit } = createDust();
    emit(16, VFX_CONFIG.hitFlash.grain, new Vector3(0, 0.2, 0));
    for (let i = 0; i < 15; i++) {
      run(FRAME);
      const center = particles.mesh.geometry.getAttribute("aCenter");
      for (let n = 0; n < particles.activeCount; n++) expect(center.getY(n)).toBeGreaterThan(0);
    }
  });

  it("mờ đi khi ở sát bóng hoặc chắn giữa camera và bóng, vẫn rõ khi nằm sau bóng", () => {
    const still: ParticleStyle = { ...DUST, radius: 0, outward: 0, jitter: 0 };
    const getAlpha = (position: Vector3, ball: Vector3) => {
      const { run, emit, getAlphas } = createDust();
      emit(1, still, position);
      run(0.1, ball);
      return getAlphas()[0];
    };
    const spot = new Vector3(0, 1, 0);
    const alongView = spot.clone().sub(camera.position).normalize();
    const clear = getAlpha(spot, FAR_BALL);
    expect(clear).toBeGreaterThan(0.05);
    expect(getAlpha(spot, spot.clone().add(new Vector3(0, 0.1, 0)))).toBe(0);
    expect(getAlpha(spot, spot.clone().addScaledVector(alongView, 3))).toBe(0);
    expect(getAlpha(spot, spot.clone().addScaledVector(alongView, -3))).toBeCloseTo(clear);
  });

  it("clear() xoá sạch", () => {
    const { particles, run, emit } = createDust();
    emit(20);
    run(0.1);
    particles.clear();
    expect(particles.activeCount).toBe(0);
    expect(getInstanceCount(particles.mesh)).toBe(0);
  });
});

describe("dải vệt", () => {
  const LENGTH = 0.2;

  function createTrail() {
    const ribbon = createRibbon(RIBBON);
    ribbon.setLength(LENGTH);
    const position = new Vector3(0, 2, 0);
    const fly = (speed: number, seconds: number, step = FRAME) => {
      for (let i = 0; i < Math.round(seconds / step); i++) {
        position.z += speed * step;
        ribbon.push(position);
        ribbon.update(step, camera);
      }
    };
    const { geometry } = ribbon.mesh;
    const isShown = () => geometry.drawRange.count > 0;
    /** Quãng từ đầu tới cuối dải, đo trên lưới tam giác sẽ được vẽ. */
    const measure = () => {
      if (!isShown()) return 0;
      const points = geometry.getAttribute("position");
      const getCenter = (row: number) =>
        new Vector3().fromBufferAttribute(points, row * 2).add(new Vector3().fromBufferAttribute(points, row * 2 + 1)).divideScalar(2);
      return getCenter(0).distanceTo(getCenter(16));
    };
    return { ribbon, position, fly, isShown, measure };
  }

  it("dài theo tốc độ, không phụ thuộc tốc độ khung hình", () => {
    const [slow, fast, smooth] = [createTrail(), createTrail(), createTrail()];
    slow.fly(5, 0.5);
    fast.fly(20, 0.5);
    smooth.fly(20, 0.5, 1 / 144);
    expect(slow.measure()).toBeCloseTo(5 * LENGTH, 2);
    expect(fast.measure()).toBeCloseTo(20 * LENGTH, 2);
    expect(smooth.measure()).toBeCloseTo(20 * LENGTH, 2);
  });

  it("nguồn dừng lại thì dải ngắn dần đều tới hết", () => {
    const { fly, measure } = createTrail();
    fly(10, 0.5);
    let previous = measure();
    for (let i = 0; i < 14; i++) {
      fly(0, FRAME);
      const current = measure();
      expect(current).toBeLessThanOrEqual(previous + 1e-6);
      expect(previous - current).toBeLessThan(10 * FRAME * 1.6);
      previous = current;
    }
    expect(previous).toBeCloseTo(0);
  });

  it("ngừng cấp vị trí thì dải tự tan", () => {
    const { ribbon, fly, isShown } = createTrail();
    fly(10, 0.5);
    ribbon.update(LENGTH / 2, camera);
    expect(isShown()).toBe(true);
    ribbon.update(LENGTH / 2 + FRAME, camera);
    expect(isShown()).toBe(false);
  });

  it("tạm dừng thì giữ nguyên", () => {
    const { ribbon, position, fly } = createTrail();
    fly(10, 0.5);
    const before = snapshot(ribbon.mesh);
    for (let i = 0; i < 10; i++) {
      ribbon.push(position);
      ribbon.update(0, camera);
    }
    expect(snapshot(ribbon.mesh)).toEqual(before);
  });

  it("cut() không nối đường bay cũ với chỗ mới", () => {
    const { ribbon, position, fly, measure } = createTrail();
    fly(10, 0.5);
    ribbon.cut();
    position.set(8, 1, -4);
    fly(10, FRAME * 2);
    expect(measure()).toBeLessThan(10 * FRAME * 2 + 1e-6);
  });

  it("nhường chỗ cho quả bóng khi bóng bay thẳng ra xa camera", () => {
    const { ribbon, position } = createTrail();
    const away = position.clone().sub(camera.position).normalize();
    for (let i = 0; i < 20; i++) {
      position.addScaledVector(away, 20 * FRAME);
      ribbon.push(position);
      ribbon.update(FRAME, camera, position);
    }
    const alphas = ribbon.mesh.geometry.getAttribute("aAlpha").array;
    expect(Math.max(...alphas)).toBeLessThan(0.01);
  });

  it("không sinh toạ độ hỏng khi nguồn đứng yên từ đầu", () => {
    const { ribbon, fly } = createTrail();
    fly(0, 0.5);
    expect(Array.from(ribbon.mesh.geometry.getAttribute("position").array).every(Number.isFinite)).toBe(true);
  });

  it("không cấp phát thêm bộ nhớ, clear() ẩn dải ngay", () => {
    const { ribbon, fly, isShown } = createTrail();
    const buffers = getBuffers(ribbon.mesh);
    fly(15, 5);
    getBuffers(ribbon.mesh).forEach((buffer, i) => expect(buffer).toBe(buffers[i]));
    ribbon.clear();
    expect(isShown()).toBe(false);
  });
});

describe("vệt sàn và chớp va chạm", () => {
  const kinds: FloorMarkKind[] = ["ring", "smudge", "skid", "sweep"];
  const createFlash = (add: "addFlash" | "addRing") => {
    const flash = createImpactFlash({ capacity: 4, ...impactFlash });
    return { name: add, mesh: flash.mesh, add: flash[add], update: (delta: number) => flash.update(delta, FAR_BALL), clear: flash.clear };
  };
  const createMarks = (kind: FloorMarkKind) => {
    const { mesh, add, update, clear } = createFloorMarks({ kind, capacity: 4 });
    return { name: kind, mesh, add, update, clear };
  };
  const pools = [...kinds.map(createMarks), createFlash("addFlash"), createFlash("addRing")];

  it.each(pools)("$name: giữ đúng sức chứa, hiện ít nhất một khung hình rồi tan", ({ mesh, add, update, clear }) => {
    clear();
    for (let i = 0; i < 20; i++) add({ style: PULSE, position: ORIGIN, direction: new Vector3(0, 0, 1), length: 0.4 });
    update(1);
    expect(getInstanceCount(mesh)).toBe(4);
    update(FRAME);
    expect(getInstanceCount(mesh)).toBe(0);
  });

  it.each(pools)("$name: tạm dừng thì đứng yên, clear() xoá sạch", ({ mesh, add, update, clear }) => {
    clear();
    add({ style: PULSE, position: ORIGIN });
    update(0.03);
    update(0);
    const before = snapshot(mesh);
    update(0);
    expect(snapshot(mesh)).toEqual(before);
    clear();
    expect(getInstanceCount(mesh)).toBe(0);
  });

  it("nhịp chỉ sống một khung hình vẫn còn nguyên khi tạm dừng đúng lúc đó, chạy tiếp mới mất", () => {
    const flash = createImpactFlash({ capacity: 4, ...impactFlash });
    flash.addRing({ style: { ...PULSE, life: 1e-6 }, position: ORIGIN });
    flash.update(FRAME, FAR_BALL);
    const before = snapshot(flash.mesh);
    for (let i = 0; i < 3; i++) flash.update(0, FAR_BALL);
    expect(getInstanceCount(flash.mesh)).toBe(1);
    expect(snapshot(flash.mesh)).toEqual(before);
    flash.update(FRAME, FAR_BALL);
    expect(getInstanceCount(flash.mesh)).toBe(0);
  });

  it("vòng lan nở ra và mờ dần", () => {
    const marks = createFloorMarks({ kind: "ring", capacity: 2 });
    marks.add({ style: PULSE, position: ORIGIN, scale: 2, strength: 0.5 });
    const read = () => ({
      size: marks.mesh.geometry.getAttribute("aSize").getY(0),
      alpha: marks.mesh.geometry.getAttribute("aColor").getW(0),
    });
    marks.update(0.05);
    expect(read()).toEqual({ size: expect.closeTo(0.4), alpha: expect.closeTo(0.25) });
    const start = read();
    marks.update(0.01);
    expect(read().size).toBeGreaterThan(start.size);
    expect(read().alpha).toBeLessThan(start.alpha);
  });
});

it("dải sáng lướt sàn sáng dần rồi tối dần, rõ nhất ở giữa quãng đường", () => {
  const marks = createFloorMarks({ kind: "sweep", capacity: 2 });
  marks.add({ style: PULSE, position: ORIGIN });
  const alphas = Array.from({ length: 5 }, () => {
    marks.update(PULSE.life / 4 - 1e-6);
    return marks.mesh.geometry.getAttribute("aColor").getW(0);
  });
  expect(alphas[0]).toBe(0);
  expect(alphas[1]).toBeLessThan(alphas[2]);
  expect(alphas[2]).toBeCloseTo(PULSE.opacity);
  expect(alphas[3]).toBeCloseTo(alphas[1], 3);
  expect(alphas[4]).toBeCloseTo(0, 3);
});

describe("rung camera", () => {
  const limits = VFX_CONFIG.shake;

  it("không vượt biên độ dù cộng dồn nhiều cú, rồi về đúng 0", () => {
    const shake = createCameraShake(limits);
    let peak = 0;
    for (let i = 0; i < 60; i++) {
      shake.addTrauma(0.9);
      shake.update(FRAME);
      peak = Math.max(peak, Math.abs(shake.offset.x));
      expect(Math.abs(shake.offset.x)).toBeLessThanOrEqual(limits.maxOffset);
      expect(Math.abs(shake.offset.y)).toBeLessThanOrEqual(limits.maxOffset);
      expect(Math.abs(shake.offset.roll)).toBeLessThanOrEqual(limits.maxRoll);
    }
    expect(peak).toBeGreaterThan(limits.maxOffset * 0.3);
    for (let i = 0; i < 60; i++) shake.update(FRAME);
    expect(shake.offset).toEqual({ x: 0, y: 0, roll: 0 });
  });

  it.each([0.35, 0.5, 0.8])("chấn động %f: máy chạy 24 hay 240 khung hình mỗi giây đều lệch nhiều nhất như nhau, ngay khung hình đầu", (trauma) => {
    const shown = [24, 30, 60, 120, 240].map((rate) => {
      const shake = createCameraShake(limits);
      shake.addTrauma(trauma);
      const frames = Array.from({ length: rate }, () => {
        shake.update(1 / rate);
        return Math.abs(shake.offset.x);
      });
      return { first: frames[0], peak: Math.max(...frames), seconds: frames.filter((offset) => offset > 0).length / rate };
    });
    for (const { first, peak, seconds } of shown) {
      expect(first).toBeCloseTo(limits.maxOffset * trauma ** 2);
      expect(peak).toBe(first);
      expect(seconds).toBeGreaterThanOrEqual(0.05);
      expect(seconds).toBeLessThanOrEqual(0.15);
    }
  });

  it("tắt rung thì camera đứng yên ngay và bỏ qua chấn động mới", () => {
    const shake = createCameraShake(limits);
    shake.addTrauma(1);
    shake.update(FRAME);
    shake.isEnabled = false;
    shake.addTrauma(1);
    shake.update(FRAME);
    expect(shake.offset).toEqual({ x: 0, y: 0, roll: 0 });
  });
});

it("dispose() không báo lỗi ở mọi thành phần", () => {
  const parts = [
    ...(["dust", "grain", "paper"] as const).map((texture) => createParticles({ capacity: 4, texture, clearance: ballClearance.particle })),
    ...(["ring", "smudge", "skid", "sweep"] as const).map((kind) => createFloorMarks({ kind, capacity: 4 })),
    createRibbon(RIBBON),
    createImpactFlash({ capacity: 4, ...impactFlash }),
  ];
  expect(() => parts.forEach((part) => part.dispose())).not.toThrow();
});
