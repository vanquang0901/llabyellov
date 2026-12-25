import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { createDetailMeter } from "./detail-meter";
import type { HitKind } from "./events";
import { createRally, FEEDBACK_IDS, getTake, isDrawn, MAX_DRAW_CALLS, playSpike, STEP, type Rally } from "./test-rally";
import { QUALITIES, QUALITY_PRESETS, VFX_CONFIG, type Range, type VfxConfigPatch, type VfxQuality } from "./vfx-config";

const { distance, maxActiveParticles } = VFX_CONFIG.global;
const VISIBLE = QUALITIES.filter((quality) => quality !== "off");
const getBuffers = (rally: Rally) => rally.meshes().flatMap(({ geometry }) => Object.values(geometry.attributes).map(({ array }) => array));
const getRibbons = (rally: Rally) => rally.meshes().filter(({ name }) => name === "Vfx_Ribbon");
const getBallTrail = (rally: Rally) => getRibbons(rally).at(-1)!;

/** Diễn trọn một clip, trả về số hạt bụi nhiều nhất và tên các mesh đã hiện. */
function perform(rally: Rally, id: string, index = 0) {
  const take = getTake(id);
  const seen = new Set<string>();
  let dust = 0;
  take.poses.forEach((_, i) => {
    rally.pose(index, take, i);
    rally.step();
    rally.names().forEach((name) => seen.add(name));
    dust = Math.max(dust, rally.count("Vfx_Particles_dust"));
  });
  return { dust, seen };
}

describe("pha bóng dài 5 phút với 12 người", () => {
  it.each(["high", "ultra"] as const)("mức %s: hạt không dồn lại, không vượt trần, bộ nhớ và cảm biến cố định", (quality) => {
    const rally = createRally(quality);
    const buffers = getBuffers(rally);
    const ids = ["O07", "D07", "A05", "B02", "D09", "SV08", "A09", "A05", "O07", "B03", "A07", "D05"];
    const cast = ids.map((id, i) => getTake(id, i * 0.8 - 4.4));
    const kinds: HitKind[] = ["spike", "receive", "set", "block", "dive", "serve"];
    const peaks = [0, 0, 0, 0, 0];
    for (let i = 0; i < 300 * 60; i++) {
      cast.forEach((take, index) => rally.pose(index, take, (i + index * 7) % take.poses.length));
      if (i % 40 === 0) rally.hit(kinds[(i / 40) % kinds.length], { speed: 12 + (i % 17), incoming: 5 + (i % 23), actor: (i / 40) % 12 });
      if (i % 90 === 30) rally.land(4 + (i % 19));
      // Cứ 5 giây một lời khen, dày hơn trận thật.
      if (i % 300 === 0) rally.cheer(FEEDBACK_IDS[(i / 300) % FEEDBACK_IDS.length]);
      rally.ball.velocity.y -= 9.81 * STEP;
      rally.ball.spin.set(0, (i % 50) - 25, 40);
      rally.ball.float = i % 400 < 60 ? 1 : 0;
      rally.step();
      const { particles, sensors } = rally.vfx.stats;
      if (particles > maxActiveParticles || sensors > 12) throw new Error(`${particles} hạt, ${sensors} cảm biến ở khung ${i}`);
      const minute = Math.floor(i / 3600);
      peaks[minute] = Math.max(peaks[minute], particles);
    }
    expect(peaks[4]).toBeGreaterThan(0);
    expect(peaks[4]).toBeLessThan(Math.max(...peaks.slice(0, 4)) * 1.15);
    expect(rally.peakDrawCalls).toBeLessThanOrEqual(MAX_DRAW_CALLS);
    getBuffers(rally).forEach((buffer, i) => expect(buffer).toBe(buffers[i]));
    expect(buffers.every((buffer) => Array.from(buffer).every(Number.isFinite))).toBe(true);
    rally.rest();
    rally.frame.actors.length = 0;
    rally.run(16);
    expect(rally.vfx.stats.particles).toBe(0);
    expect(rally.vfx.isActive).toBe(false);
  }, 60_000);

  it("thay người liên tục thì cảm biến được dùng lại", () => {
    const rally = createRally();
    const take = getTake("A05");
    for (let i = 0; i < 600; i++) {
      rally.frame.actors.length = 0;
      const first = Math.floor(i / 10);
      for (let n = 0; n < 12; n++) rally.pose(first + n, take, i % take.poses.length);
      rally.step();
      expect(rally.vfx.stats.sensors).toBeLessThanOrEqual(13);
    }
  });
});

describe("trần số hạt", () => {
  it.each([0, 1, 60, 300])("đặt trần %i thì không lúc nào vượt", (limit) => {
    const rally = createRally("ultra");
    rally.vfx.configure({ global: { maxActiveParticles: limit } });
    rally.cheer("matchVictory");
    let peak = 0;
    for (let i = 0; i < 120; i++) {
      rally.land(20);
      rally.hit("spike");
      rally.step();
      peak = Math.max(peak, rally.vfx.stats.particles);
    }
    expect(peak).toBeLessThanOrEqual(limit);
    expect(peak).toBeGreaterThanOrEqual(Math.floor(limit * 0.5));
  });

  it.each(VISIBLE)("lễ chiến thắng ở mức %s: kho giấy không bao giờ đầy nên không tờ nào biến mất giữa chừng", (quality) => {
    const rally = createRally(quality);
    rally.cheer("matchVictory");
    const capacity = rally.find("Vfx_Particles_paper").geometry.getAttribute("aCenter").count;
    for (let i = 0; i < 8 * 60; i++) {
      rally.step();
      expect(rally.count("Vfx_Particles_paper")).toBeLessThan(capacity);
    }
  });

  it("bụi chân của 12 người không chiếm chỗ của bóng chạm sàn", () => {
    const rally = createRally();
    rally.vfx.configure({ global: { maxActiveParticles: 80 } });
    const run = getTake("A05");
    for (let i = 0; i < 180; i++) {
      for (let index = 0; index < 12; index++) rally.pose(index, run, (i + index * 5) % run.poses.length);
      rally.step();
    }
    const capacity = rally.find("Vfx_Particles_dust").geometry.getAttribute("aCenter").count;
    const crowded = rally.count("Vfx_Particles_dust");
    expect(crowded).toBeGreaterThan(0);
    expect(crowded).toBeLessThanOrEqual(Math.ceil(capacity * 0.6));
    rally.frame.actors.length = 0;
    rally.land(20);
    rally.step();
    expect(rally.count("Vfx_Particles_dust") - crowded).toBeGreaterThanOrEqual(8);
  });
});

describe("mức chất lượng", () => {
  it("mặc định là mức cao", () => {
    expect(VFX_CONFIG.global.quality).toBe("high");
  });

  it("đổi qua lại nhiều lần không để sót mesh, hạt cũ mất ngay", () => {
    const rally = createRally();
    const sizes = new Map<VfxQuality, number>();
    // Bắt đầu khác mức cao đang dùng: chọn lại đúng mức cũ thì cố ý không dựng lại.
    for (const quality of [...QUALITIES, "medium", "low", "high", ...QUALITIES] as const) {
      rally.vfx.setQuality(quality);
      expect(rally.vfx.stats).toEqual({ particles: 0, sensors: 0 });
      expect(rally.meshes().length).toBe(sizes.get(quality) ?? rally.meshes().length);
      sizes.set(quality, rally.meshes().length);
      rally.hit("spike");
      rally.land(20);
      rally.step();
      expect(rally.vfx.stats.particles > 0).toBe(quality !== "off");
    }
    expect(sizes.get("off")).toBe(0);
    expect(Math.max(...sizes.values())).toBeLessThanOrEqual(MAX_DRAW_CALLS);
  });

  it("càng cao thì vệt bóng càng nhiều đốt và nhiều sợi", () => {
    const shapes = VISIBLE.map((quality) => {
      const { geometry } = getBallTrail(createRally(quality));
      const { trailSegments, trailStrands } = QUALITY_PRESETS[quality];
      expect(geometry.getIndex()!.count).toBe(trailSegments * trailStrands * 6);
      return { trailSegments, trailStrands };
    });
    expect(shapes.map(({ trailStrands }) => trailStrands)).toEqual([1, 1, 3, 5]);
    shapes.slice(1).forEach(({ trailSegments }, i) => expect(trailSegments).toBeGreaterThan(shapes[i].trailSegments));
  });

  it("rung camera: mức thấp chỉ rất nhẹ, tắt thì không rung", () => {
    const getPeak = (quality: VfxQuality) => {
      const rally = createRally(quality);
      rally.hit("spike", { speed: 28 });
      let peak = 0;
      for (let i = 0; i < 15; i++) {
        rally.step();
        peak = Math.max(peak, Math.abs(rally.vfx.shake.x));
      }
      return peak;
    };
    const [off, low, medium, high, ultra] = QUALITIES.map(getPeak);
    expect(off).toBe(0);
    expect(low).toBeGreaterThan(0);
    expect(low).toBeLessThan(high * 0.4);
    expect(medium).toBeLessThan(high);
    expect(ultra).toBeCloseTo(high);
  });

  it("chỉ mức rất cao có lớp bụi mỏng, và chỉ sau cú va chạm mạnh", () => {
    const countBig = (quality: VfxQuality, speed: number) => {
      const rally = createRally(quality);
      rally.land(speed);
      rally.step();
      const shape = rally.find("Vfx_Particles_dust").geometry.getAttribute("aShape");
      return Array.from({ length: rally.count("Vfx_Particles_dust") }, (_, i) => shape.getX(i)).filter((size) => size > 0.2).length;
    };
    expect(countBig("high", 20)).toBe(0);
    expect(countBig("ultra", 20)).toBeGreaterThan(0);
    expect(countBig("ultra", 6)).toBe(0);
  });
});

describe("khoảng cách tới camera", () => {
  const land = (metres: number, patch: VfxConfigPatch = {}) => {
    const rally = createRally();
    rally.vfx.configure(patch);
    const point = new Vector3(-6, 0, 1);
    rally.camera.position.set(point.x + metres, 0, point.z);
    rally.step();
    rally.land(20, { point });
    rally.step();
    return { dust: rally.count("Vfx_Particles_dust"), rings: rally.count("Vfx_Floor_ring") };
  };

  it("mọi camera khi chơi đều đủ hạt, góc toàn sân nhìn sang cuối sân bên kia vẫn còn trên 80%", () => {
    const meter = createDetailMeter(distance);
    meter.aim(new Vector3());
    for (const metres of [5, 10, 15, 18]) expect(meter.at(new Vector3(metres, 0, 0))).toBe(1);
    expect(meter.at(new Vector3(28, 0, 0))).toBeGreaterThan(0.8);
  });

  it("càng xa càng ít hạt, quá xa thì bỏ hẳn", () => {
    const [near, far, gone] = [10, 45, distance.cull + 1].map((metres) => land(metres));
    expect(near.dust).toBeGreaterThan(8);
    expect(far.dust).toBeGreaterThan(0);
    expect(far.dust).toBeLessThan(near.dust * 0.7);
    expect(gone).toEqual({ dust: 0, rings: 0 });
  });

  it("tắt công tắc thì ở đâu cũng đủ hạt, đổi được khoảng cách", () => {
    expect(land(200, { global: { distance: { isEnabled: false } } })).toEqual(land(10));
    expect(land(10, { global: { distance: { full: 2, cull: 8 } } }).dust).toBe(0);
  });

  it("chưa có khung hình nào thì chưa biết camera ở đâu, cứ phát đủ", () => {
    expect(createDetailMeter(distance).at(new Vector3(500, 0, 0))).toBe(1);
  });
});

describe("vệt chuyển động", () => {
  /** Bóng bay thẳng ngang tầm mắt, đo quãng dài nhất và độ đậm nhất của dải. */
  const fly = (speed: number, quality: VfxQuality = "high", float = 0) => {
    const rally = createRally(quality);
    Object.assign(rally.ball, { state: "flying", flight: 1, float });
    rally.camera.position.set(0, 2.5, 12);
    rally.ball.position.set(6, 2.5, 0);
    rally.ball.velocity.set(-speed, 0, 0);
    rally.run(0.4);
    const ribbon = getBallTrail(rally);
    if (!isDrawn(ribbon)) return { length: 0, alpha: 0 };
    const points = ribbon.geometry.getAttribute("position");
    const xs = Array.from({ length: points.count }, (_, i) => points.getX(i));
    const { uOpacity } = (ribbon.material as unknown as { uniforms: { uOpacity: { value: number } } }).uniforms;
    return { length: Math.max(...xs) - Math.min(...xs), alpha: Math.max(...ribbon.geometry.getAttribute("aAlpha").array) * uOpacity.value };
  };
  const { ballTrail } = VFX_CONFIG;

  it("dài dần đều theo tốc độ, không bao giờ quá 1,2 m, không quá thời gian và độ đậm đã đặt", () => {
    const speeds = Array.from({ length: 36 }, (_, i) => 5 + i);
    const flights = speeds.map((speed) => fly(speed));
    flights.forEach(({ length, alpha }, i) => {
      expect(length).toBeLessThanOrEqual(ballTrail.length[1] + 1e-3);
      expect(length / speeds[i]).toBeLessThanOrEqual(ballTrail.lifetime[1] + 1e-3);
      expect(alpha).toBeLessThanOrEqual(ballTrail.opacity[1] + 1e-6);
    });
    const shown = flights.filter(({ length }) => length > 0);
    expect(shown.length).toBeGreaterThan(30);
    shown.slice(1).forEach(({ length }, i) => {
      expect(length).toBeGreaterThanOrEqual(shown[i].length - 1e-3);
      expect(length - shown[i].length).toBeLessThan(0.12);
    });
    expect(shown[0].length).toBeGreaterThanOrEqual(ballTrail.length[0] - 1e-3);
    expect(flights[0].length).toBe(0);
  });

  it("mức thấp thì vệt ngắn hơn", () => {
    expect(fly(20, "low").length).toBeLessThan(fly(20).length * 0.7);
  });

  it("bóng float để lại vệt ngắn và mờ hơn hẳn bóng thường cùng tốc độ", () => {
    const [plain, float] = [fly(16), fly(16, "high", 1)];
    expect(float.alpha).toBeGreaterThan(0);
    expect(float.alpha).toBeLessThan(plain.alpha * 0.7);
    expect(float.length).toBeLessThan(plain.length * 0.8);
  });

  it("tắt thì mất ngay và không hiện lại, hiệu ứng khác vẫn chạy, bật lại không phải dựng kho mới", () => {
    const rally = createRally();
    const before = [...rally.meshes()];
    rally.hit("spike");
    for (let i = 0; i < 3; i++) rally.step();
    expect(rally.names()).toContain("Vfx_Ribbon");
    rally.vfx.setTrailsEnabled(false);
    expect(rally.names()).not.toContain("Vfx_Ribbon");
    const seen = new Set<string>();
    playSpike(rally, { onStep: () => rally.names().forEach((name) => seen.add(name)) });
    expect(seen).not.toContain("Vfx_Ribbon");
    expect(seen).toContain("Vfx_Impact_Flash");
    rally.vfx.setTrailsEnabled(true);
    playSpike(rally, { onStep: () => rally.names().forEach((name) => seen.add(name)) });
    expect(seen).toContain("Vfx_Ribbon");
    expect(rally.meshes()).toEqual(before);
  });

  it("bật lại vệt khi bóng đã nảy sang hướng khác thì không kéo về chỗ đánh cũ", () => {
    const rally = createRally();
    Object.assign(rally.ball, { state: "flying" });
    rally.vfx.setTrailsEnabled(false);
    // Bóng đã ở sát chỗ đánh, nếu không vệt sẽ bị cắt vì tưởng bóng vừa được đặt sang chỗ khác.
    rally.ball.position.set(3, 2.95, 0);
    rally.step();
    rally.hit("spike", { point: new Vector3(3, 2.9, 0), outgoing: new Vector3(-22, -9, 0) });
    rally.run(0.3);
    // Nảy lên từ sàn: vẫn là đường bay cũ, không có cú chạm mới nào báo cho vệt.
    rally.ball.position.y = 0.105;
    rally.ball.velocity.set(-12, 6, 0);
    rally.run(0.1);
    const { x, y } = rally.ball.position;
    rally.vfx.setTrailsEnabled(true);
    for (let i = 0; i < 8; i++) {
      rally.step();
      const { geometry } = getBallTrail(rally);
      if (!isDrawn(getBallTrail(rally))) continue;
      const points = geometry.getAttribute("position");
      for (let n = 0; n < points.count; n++) {
        expect(points.getX(n)).toBeLessThan(x + 0.2);
        expect(points.getY(n)).toBeGreaterThan(y - 0.2);
      }
    }
    expect(isDrawn(getBallTrail(rally))).toBe(true);
  });

  it("bóng bay thẳng ra xa camera: hai sợi bên vẫn thấy rõ và không sợi nào phủ lên bóng", () => {
    const rally = createRally();
    Object.assign(rally.ball, { state: "flying", flight: 1 });
    rally.camera.position.set(9, 2.5, 0);
    rally.ball.position.set(4, 2.5, 0);
    rally.ball.velocity.set(-22, 0, 0);
    for (let i = 0; i < 24; i++) {
      rally.step();
      if (i < 2) continue;
      const { geometry } = getBallTrail(rally);
      const [points, alphas] = [geometry.getAttribute("position"), geometry.getAttribute("aAlpha")];
      const eye = rally.camera.position;
      const depth = eye.x - rally.ball.position.x;
      const rows = QUALITY_PRESETS.high.trailSegments + 1;
      const peaks = [0, 0, 0];
      for (let n = 0; n < points.count; n++) {
        const strand = Math.floor(n / (rows * 2));
        peaks[strand] = Math.max(peaks[strand], alphas.getX(n));
        // Khoảng hở tới tâm bóng khi chiếu ra ngang bóng, như mắt nhìn thấy.
        const zoom = depth / (eye.x - points.getX(n));
        const gap = Math.hypot(points.getY(n) - eye.y, points.getZ(n) - eye.z) * zoom;
        if (alphas.getX(n) > 0.05) expect(gap).toBeGreaterThan(0.08);
      }
      expect(peaks[0]).toBeLessThan(0.01);
      expect(Math.min(peaks[1], peaks[2])).toBeGreaterThan(0.5);
    }
  });

  it("đổi mức chất lượng vẫn nhớ hai công tắc rung và vệt", () => {
    const rally = createRally("low");
    rally.vfx.setTrailsEnabled(false);
    rally.vfx.setShakeEnabled(false);
    rally.vfx.setQuality("ultra");
    rally.hit("spike");
    for (let i = 0; i < 3; i++) rally.step();
    expect(rally.names()).not.toContain("Vfx_Ribbon");
    expect(rally.vfx.shake).toEqual({ x: 0, y: 0, roll: 0 });
  });
});

describe("cấu hình", () => {
  it.each([
    ["footstep", "A05"], ["jump", "B02"], ["landing", "A12"], ["dive", "D07"],
  ] as const)("hệ số %s: 0 là tắt, 0,5 là ít hơn", (key, id) => {
    const [none, half, full] = [0, 0.5, 1].map((weight) => {
      const rally = createRally();
      // Chỉ để lại đúng nhóm đang xét.
      rally.vfx.configure({ character: { footstep: 0, jump: 0, landing: 0, dive: 0, spike: 0, [key]: weight } });
      return perform(rally, id).dust;
    });
    expect(none).toBe(0);
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(full);
  });

  it("hệ số cú đập: 0 thì không chớp, không vòng báo trước, không rung", () => {
    const rally = createRally();
    rally.vfx.configure({ character: { spike: 0 } });
    playSpike(rally, {
      onStep() {
        expect(rally.count("Vfx_Impact_Flash")).toBe(0);
      },
    });
    rally.hit("serve");
    rally.step();
    expect(rally.count("Vfx_Impact_Flash")).toBeGreaterThan(0);
  });

  it("tắt toàn bộ bằng `global.isEnabled`, bật lại thì chạy tiếp", () => {
    const rally = createRally();
    rally.vfx.configure({ global: { isEnabled: false } });
    expect(rally.meshes()).toEqual([]);
    rally.vfx.configure({ global: { isEnabled: true } });
    rally.land(20);
    expect(rally.vfx.isActive).toBe(true);
  });

  it("thêm được giá trị mà cấu hình gốc bỏ trống", () => {
    const rally = createRally();
    rally.vfx.configure({ feedback: { moments: { pointScored: { sweep: 1 } } } });
    rally.cheer("pointScored");
    rally.step();
    expect(rally.count("Vfx_Floor_sweep")).toBe(1);
  });

  it.each(["high", "ultra"] as const)("mức %s: số bụi thật sự bốc lên nằm trong khoảng đề bài, tính cả lớp bụi mỏng", (quality) => {
    const rally = createRally(quality);
    rally.vfx.configure({ character: { footstep: 0 } });
    rally.step();
    const count = () => rally.count("Vfx_Particles_dust");
    /** Lặp nhiều lần vì phần lẻ của số hạt được cộng dồn sang lần sau. */
    const repeat = (range: Range, getBorn: () => number) => {
      for (let i = 0; i < 6; i++) {
        rally.rest();
        rally.frame.actors.length = 0;
        rally.run(1.5);
        const born = getBorn();
        expect(born).toBeGreaterThanOrEqual(range[0]);
        expect(born).toBeLessThanOrEqual(range[1]);
      }
    };
    for (const speed of [3, 12, 22]) {
      repeat([5, 15], () => {
        rally.land(speed);
        rally.step();
        return count();
      });
    }
    for (const id of ["O07", "B03", "SV06"]) {
      const take = getTake(id);
      const [jump] = take.def.jumps!;
      const getBorn = (at: number) => () => {
        let most = 0;
        take.poses.forEach((_, i) => {
          const before = count();
          rally.pose(0, take, i);
          rally.step();
          if (Math.abs(i * STEP - at) < 0.09) most = Math.max(most, count() - before);
        });
        return most;
      };
      repeat([5, 12], getBorn(jump.takeoff));
      repeat([8, 20], getBorn(jump.land));
    }
  });

  /** Khoảng đề bài gợi ý; các số lệch có chủ đích được ghi trong README. */
  it("các con số nằm trong khoảng đề bài, kể cả ở mức rất cao", () => {
    const { footstep, takeoff, landing, hitFlash, block, floorHit, armTrail, ballTrail: ball, softHit } = VFX_CONFIG;
    const most = QUALITY_PRESETS.ultra.particleScale;
    const within = (value: number, [min, max]: Range) => {
      expect(value).toBeGreaterThanOrEqual(min);
      expect(value).toBeLessThanOrEqual(max);
    };
    const counts: [Range, Range][] = [[footstep.count, [3, 8]], [takeoff.count, [5, 12]], [landing.count, [8, 20]], [floorHit.count, [5, 15]]];
    for (const [[low, high], range] of counts) {
      within(low, range);
      within(high * most, range);
    }
    within(hitFlash.count[0], [8, 18]);
    within(hitFlash.count[1] * most * hitFlash.gradeStrength.perfect, [8, 18]);
    within(footstep.dust.life, [0.15, 0.35]);
    within(footstep.dust.size, [0.03, 0.1]);
    for (const { dust } of [takeoff, landing]) within(dust.life, [0.2, 0.5]);
    within(landing.ring.life, [0.15, 0.3]);
    for (const { flash } of [hitFlash, block, softHit]) within(flash.life, [0.04, 0.1]);
    within(hitFlash.grain.life, [0.15, 0.35]);
    for (const seconds of armTrail.lifetime) within(seconds, [0.08, 0.18]);
    for (const seconds of ball.lifetime) within(seconds, [0.08, 0.22]);
    for (const opacity of ball.opacity) within(opacity, [0.2, 0.55]);
    within(ball.width, [0.015, 0.045]);
    within(ball.length[1], [0.5, 1.2]);
    within(floorHit.dust.life, [0.15, 0.35]);
    within(floorHit.dust.size, [0.02, 0.08]);
    within(floorHit.ring.life, [0.12, 0.25]);
    // `size` là đường kính, đề bài cho bán kính.
    within((floorHit.ring.size[1] / 2) * floorHit.scale[1], [0.1, 0.36]);
  });
});

it("mọi mức chất lượng đều chạy được khi không có ai trên sân và camera đứng ngay tại chỗ va chạm", () => {
  for (const quality of VISIBLE) {
    const rally = createRally(quality);
    rally.frame.camera = new PerspectiveCamera();
    rally.frame.focus = -1;
    rally.land(20, { point: new Vector3() });
    expect(() => rally.run(0.5)).not.toThrow();
  }
});
