import { Vector3, type Mesh, type ShaderMaterial } from "three";
import { describe, expect, it } from "vitest";
import { createVfx } from "./create-vfx";
import type { FeedbackId, HitEvent, HitKind, VfxBall } from "./events";
import { createRally, FEEDBACK_IDS, getTake, isDrawn, MAX_DRAW_CALLS, playSpike, STEP, type Rally } from "./test-rally";
import { getFeedbackLevel } from "./feedback-effects";
import { QUALITIES, QUALITY_PRESETS, VFX_CONFIG, type VfxQuality } from "./vfx-config";

const snapshot = (rally: Rally) =>
  rally.meshes().map(({ geometry, visible, quaternion }) => ({
    visible,
    rotation: quaternion.toArray(),
    data: Object.values(geometry.attributes).map(({ array }) => Array.from(array)),
  }));

describe("đập bóng uy lực", () => {
  it("loé sáng đúng lúc chạm, rung nhẹ, có vệt tay và vệt bóng, rồi tắt hẳn", () => {
    const rally = createRally();
    const seen = new Map<string, number[]>();
    let shake = 0;
    playSpike(rally, {
      onStep(time) {
        for (const name of rally.names()) seen.set(name, [...(seen.get(name) ?? []), time]);
        shake = Math.max(shake, Math.abs(rally.vfx.shake.x));
      },
    });
    // Vòng mảnh báo trước hiện sớm nhất `windUp.lead` giây trước lúc chạm (0,62), chớp và vòng tắt ngay sau đó.
    const flashes = seen.get("Vfx_Impact_Flash")!;
    expect(flashes[0]).toBeGreaterThanOrEqual(0.62 - VFX_CONFIG.windUp.lead - STEP);
    expect(flashes[0]).toBeLessThan(0.62);
    expect(flashes.at(-1)! - 0.62).toBeLessThan(0.2);
    expect(seen.has("Vfx_Particles_grain")).toBe(true);
    expect(seen.has("Vfx_Floor_ring")).toBe(true);
    expect(shake).toBeGreaterThan(0.002);
    expect(shake).toBeLessThanOrEqual(VFX_CONFIG.shake.maxOffset);

    rally.rest();
    rally.run(2);
    expect(rally.vfx.isActive).toBe(false);
    expect(rally.names()).toEqual([]);
    expect(rally.meshes().every(({ visible }) => !visible)).toBe(true);
    expect(rally.vfx.shake).toEqual({ x: 0, y: 0, roll: 0 });
  });

  it("vệt tay chỉ hiện quanh lúc đánh, không hiện khi vung tay lấy đà", () => {
    const rally = createRally();
    const arm = rally.meshes().filter(({ name }) => name === "Vfx_Ribbon")[0];
    const times: number[] = [];
    playSpike(rally, { onStep: (time) => isDrawn(arm) && times.push(time) });
    expect(times[0]).toBeGreaterThan(0.4);
    expect(times[0]).toBeLessThan(0.55);
    expect(times.at(-1)).toBeGreaterThan(0.7);
    expect(times.at(-1)).toBeLessThan(0.95);
  });

  it("đập nhẹ không rung camera, vệt bóng ngắn, mờ và không có sợi cam", () => {
    const measure = (speed: number) => {
      const rally = createRally();
      rally.hit("spike", { speed });
      let shake = 0;
      for (let i = 0; i < 20; i++) {
        rally.step();
        shake = Math.max(shake, Math.abs(rally.vfx.shake.x));
      }
      const { geometry, material } = rally.meshes().find((mesh) => mesh.name === "Vfx_Ribbon" && isDrawn(mesh))!;
      geometry.computeBoundingBox();
      return {
        shake,
        length: geometry.boundingBox!.getSize(new Vector3()).x,
        alpha: Math.max(...geometry.getAttribute("aAlpha").array),
        color: (material as ShaderMaterial).uniforms.uColor.value.clone(),
        accent: (material as ShaderMaterial).uniforms.uAccent.value.clone(),
      };
    };
    const [soft, hard] = [measure(13), measure(27)];
    expect(soft.shake).toBe(0);
    expect(hard.shake).toBeGreaterThan(0);
    expect(hard.length).toBeGreaterThan(soft.length * 1.8);
    expect(hard.length).toBeLessThanOrEqual(VFX_CONFIG.ballTrail.length[1] + 1e-3);
    expect(hard.alpha).toBeGreaterThan(soft.alpha * 1.7);
    expect(soft.color).toEqual(VFX_CONFIG.ballTrail.color);
    expect(soft.accent).toEqual(VFX_CONFIG.ballTrail.color);
    // Sợi giữa không đổi màu: cam chìm vào sàn cam đúng lúc bóng sắp chạm sàn.
    expect(hard.color).toEqual(VFX_CONFIG.ballTrail.color);
    expect(hard.accent).toEqual(VFX_CONFIG.ballTrail.powerfulColor);
  });
});

describe("vệt bóng khi đổi đường bay", () => {
  const getTrail = (rally: Rally) => rally.meshes().filter(({ name }) => name === "Vfx_Ribbon").at(-1)!;
  const getRows = ({ geometry }: Mesh) => {
    const [points, alphas] = [geometry.getAttribute("position"), geometry.getAttribute("aAlpha")];
    // Chỉ đọc sợi giữa, các sợi phụ cố ý chạy lệch sang bên.
    return Array.from({ length: QUALITY_PRESETS.high.trailSegments + 1 }, (_, row) => ({
      center: new Vector3().fromBufferAttribute(points, row * 2).add(new Vector3().fromBufferAttribute(points, row * 2 + 1)).divideScalar(2),
      alpha: alphas.getX(row * 2),
    }));
  };
  const getPeak = (rally: Rally) => (isDrawn(getTrail(rally)) ? Math.max(...getRows(getTrail(rally)).map(({ alpha }) => alpha)) : 0);

  it("đập bóng: vệt mới kéo ra từ chỗ chạm, không làm sáng lại quãng bóng rơi chậm trước đó", () => {
    const rally = createRally();
    const point = new Vector3(3, 2.9, 0);
    Object.assign(rally.ball, { state: "flying", flight: 1 });
    rally.ball.position.set(3, 5, 0);
    rally.ball.velocity.set(0, -8, 0);
    while (rally.ball.position.y > point.y + 0.1) rally.step();
    rally.hit("spike", { speed: 27, point });
    for (let i = 0; i < 12; i++) {
      rally.step();
      expect(isDrawn(getTrail(rally))).toBe(true);
      const rows = getRows(getTrail(rally));
      expect(rows[0].center.x).toBeCloseTo(rally.ball.position.x);
      if (i === 0) expect(rows.at(-1)!.center.x).toBeCloseTo(point.x);
      for (const { center } of rows) {
        expect(center.y).toBeCloseTo(point.y);
        expect(center.x).toBeLessThanOrEqual(point.x + 1e-6);
      }
    }
  });

  it.each([1 / 30, 1 / 60, 1 / 144])("bóng nhanh bị đỡ chậm lại thì vệt mờ dần chứ không tắt phụt, khung hình %f giây", (step) => {
    const rally = createRally();
    Object.assign(rally.ball, { state: "flying", flight: 1 });
    rally.ball.position.set(-8, 2, 3);
    rally.ball.velocity.set(25, 0, 0);
    for (let time = 0; time < 0.3; time += step) rally.step(step);
    const before = getPeak(rally);
    // Trọn khung hình này bóng vẫn bay ở tốc độ cũ, tới cuối mới chạm tay.
    const point = rally.ball.position.clone().addScaledVector(rally.ball.velocity, step);
    rally.hit("receive", { point, outgoing: new Vector3(-2, 5, 0) });
    rally.ball.position.copy(point).addScaledVector(rally.ball.velocity, -step);
    rally.step(step);
    expect(before).toBeGreaterThan(0.2);
    expect(getPeak(rally)).toBeGreaterThan(before * 0.4);
    for (let time = 0; time < 0.2; time += step) rally.step(step);
    expect(getPeak(rally)).toBeLessThan(before * 0.15);
  });
});

describe("các cú chạm khác", () => {
  const getFlash = (kind: HitKind, options: Parameters<Rally["hit"]>[1] = {}) => {
    const rally = createRally();
    rally.hit(kind, options);
    rally.step();
    const flash = rally.find("Vfx_Impact_Flash").geometry.getAttribute("aColor");
    return { rally, alpha: rally.count("Vfx_Impact_Flash") > 0 ? flash.getW(0) : 0, trauma: rally.vfx.shake.x };
  };

  it("bắt bóng không có gì, chuyền bóng chỉ thoáng qua", () => {
    const caught = getFlash("catch", { speed: 0 });
    expect(caught.rally.vfx.isActive).toBe(false);
    const set = getFlash("set", { speed: 9 });
    expect(set.alpha).toBeGreaterThan(0);
    expect(set.alpha).toBeLessThan(getFlash("spike").alpha / 2);
    expect(set.trauma).toBe(0);
  });

  it("canh giờ chuẩn thì rõ hơn, sớm hoặc muộn thì yếu hơn", () => {
    const [perfect, good, early, late] = (["perfect", "good", "early", "late"] as const).map((grade) => getFlash("spike", { speed: 15, grade }).alpha);
    expect(perfect).toBeGreaterThan(good);
    expect(good).toBeGreaterThan(early);
    expect(early).toBe(late);
  });

  it("đỡ bóng càng nhanh thì bụi ở cẳng tay càng nhiều", () => {
    const [slow, fast] = [6, 22].map((incoming) => getFlash("receive", { incoming, speed: 8 }).rally.count("Vfx_Particles_dust"));
    expect(slow).toBeGreaterThan(0);
    expect(fast).toBeGreaterThan(slow);
  });

  it("chắn bóng rải vụn dọc theo mặt lưới và rung nhẹ", () => {
    const { rally, trauma } = getFlash("block", { incoming: 24, speed: 9, point: new Vector3(0.2, 2.7, 0) });
    expect(trauma).not.toBe(0);
    for (let i = 0; i < 6; i++) rally.step();
    const centers = rally.find("Vfx_Particles_grain").geometry.getAttribute("aCenter");
    const spread = (axis: "getX" | "getZ") => {
      const values = Array.from({ length: rally.count("Vfx_Particles_grain") }, (_, i) => centers[axis](i));
      return Math.max(...values) - Math.min(...values);
    };
    expect(spread("getZ")).toBeGreaterThan(spread("getX") * 1.3);
  });
});

describe("bóng chạm vật cản", () => {
  it("chạm sàn: mạnh thì có vòng lan, yếu thì im lặng", () => {
    const rally = createRally();
    rally.land(1.2);
    expect(rally.vfx.isActive).toBe(false);
    rally.land(20);
    rally.step();
    expect(rally.names()).toEqual(expect.arrayContaining(["Vfx_Particles_dust", "Vfx_Floor_ring", "Vfx_Floor_smudge"]));
  });

  it("nảy lắt nhắt hoặc lăn không làm bụi bốc liên tục", () => {
    const rally = createRally();
    for (let i = 0; i < 60; i++) {
      rally.land(4, { isLanding: i === 0 });
      rally.step();
      expect(rally.count("Vfx_Floor_smudge")).toBeLessThanOrEqual(1);
    }
    expect(rally.vfx.isActive).toBe(false);
  });

  it("chạm lưới chỉ có vụn vải và bụi, không loé sáng, chạm nhẹ thì không có gì", () => {
    const rally = createRally();
    rally.land(5, { surface: "net", point: new Vector3(0, 2.2, 0) });
    rally.step();
    expect(rally.names()).toEqual([]);
    rally.run(0.5);
    rally.land(15, { surface: "net", point: new Vector3(0, 2.2, 0) });
    rally.step();
    expect(rally.names().sort()).toEqual(["Vfx_Particles_dust", "Vfx_Particles_grain"]);
  });

  it.each(["post", "antenna", "barrier", "stand", "wall", "ceiling", "furniture", "player"] as const)("chạm %s chỉ có một làn bụi khô", (surface) => {
    const rally = createRally();
    rally.land(12, { surface, point: new Vector3(0, 1.5, 5.2) });
    rally.step();
    expect(rally.names()).toEqual(["Vfx_Particles_dust"]);
  });
});

describe("bóng đang bay", () => {
  const fly = (speed: number, options: Partial<VfxBall> = {}, quality: VfxQuality = "high") => {
    const rally = createRally(quality);
    Object.assign(rally.ball, { state: "flying", flight: 1, ...options });
    rally.ball.position.set(8, 2.5, 0);
    rally.ball.velocity.set(-speed, 0, 0);
    rally.run(0.4);
    return rally;
  };

  it("bóng chậm hoặc đang cầm trên tay thì không có vệt", () => {
    expect(fly(6).names()).toEqual([]);
    expect(fly(20).names()).toEqual(["Vfx_Ribbon"]);
    expect(fly(20, { isHeld: true }).names()).toEqual([]);
  });

  it("nét xoáy quay quanh đúng trục, ẩn khi xoáy yếu hoặc bóng chậm", () => {
    const [topspin, sidespin] = [new Vector3(0, 0, 40), new Vector3(0, 40, 0)];
    for (const spin of [topspin, sidespin]) {
      const arcs = fly(12, { spin }).find("Vfx_Spin_Arcs");
      expect(isDrawn(arcs)).toBe(true);
      expect(new Vector3(0, 1, 0).applyQuaternion(arcs.quaternion).dot(spin)).toBeCloseTo(40);
    }
    const getOpacity = (spin: number) => {
      const { material } = fly(12, { spin: new Vector3(0, 0, spin) }).find("Vfx_Spin_Arcs");
      return Array.isArray(material) ? 0 : material.opacity;
    };
    expect(getOpacity(50)).toBeGreaterThan(getOpacity(25) * 1.5);
    expect(fly(12, { spin: new Vector3(0, 0, 10) }).names()).not.toContain("Vfx_Spin_Arcs");
    expect(fly(2, { spin: topspin }).names()).not.toContain("Vfx_Spin_Arcs");
    expect(fly(12, { spin: topspin, state: "rolling" }).names()).not.toContain("Vfx_Spin_Arcs");
  });

  it.each(["bouncing", "outOfBounds"] as const)("bóng đã chạm sàn (%s) thì nét xoáy tan ngay dù sàn làm bóng xoáy nhanh hơn", (state) => {
    const rally = fly(12, { spin: new Vector3(0, 0, 40), state: "spinning" });
    expect(rally.names()).toContain("Vfx_Spin_Arcs");
    rally.ball.state = state;
    rally.ball.spin.set(0, 0, 110);
    rally.step();
    expect(rally.names()).toContain("Vfx_Spin_Arcs");
    rally.run(VFX_CONFIG.spinLines.fade + STEP);
    expect(rally.names()).not.toContain("Vfx_Spin_Arcs");
  });

  it("chỉ bóng float có vài sợi khí", () => {
    expect(fly(14).names()).not.toContain("Vfx_Particles_dust");
    const wisps = fly(14, { float: 1 }).count("Vfx_Particles_dust");
    expect(wisps).toBeGreaterThan(0);
    expect(wisps).toBeLessThan(8);
  });

  it("bóng bị đặt sang chỗ khác thì vệt không kéo ngang sân", () => {
    const rally = fly(20);
    rally.ball.flight++;
    rally.ball.position.set(8, 2.5, 3);
    rally.step();
    rally.step();
    const ribbon = rally.meshes().find((mesh) => mesh.name === "Vfx_Ribbon" && isDrawn(mesh));
    const positions = ribbon?.geometry.getAttribute("position");
    for (let i = 0; i < (positions?.count ?? 0); i++) expect(positions!.getX(i)).toBeGreaterThan(7);
  });
});

describe("nhân vật", () => {
  const perform = (id: string, quality: VfxQuality = "high", index = 0) => {
    const rally = createRally(quality);
    const take = getTake(id);
    const seen = new Set<string>();
    take.poses.forEach((_, i) => {
      rally.pose(index, take, i);
      rally.step();
      rally.names().forEach((name) => seen.add(name));
    });
    return { rally, seen };
  };

  it("lao người có bụi, vụn ma sát và vệt trượt, không loé sáng", () => {
    const { rally, seen } = perform("D07");
    for (const name of ["Vfx_Particles_dust", "Vfx_Particles_grain", "Vfx_Floor_skid", "Vfx_Floor_smudge"]) expect(seen).toContain(name);
    expect(seen).not.toContain("Vfx_Impact_Flash");
    rally.run(3);
    expect(rally.vfx.isActive).toBe(false);
  });

  it("bụi không bao giờ che bóng", () => {
    const rally = createRally();
    const take = getTake("D07");
    let covered = 0;
    take.poses.forEach((bones, i) => {
      rally.pose(0, take, i);
      rally.ball.position.copy(bones.chest).setY(0.105);
      rally.step();
      const { geometry } = rally.find("Vfx_Particles_dust");
      const [center, color] = [geometry.getAttribute("aCenter"), geometry.getAttribute("aColor")];
      for (let n = 0; n < rally.count("Vfx_Particles_dust"); n++) {
        const distance = new Vector3().fromBufferAttribute(center, n).distanceTo(rally.ball.position);
        if (distance > 0.1) continue;
        covered++;
        expect(color.getW(n)).toBe(0);
      }
    });
    expect(covered).toBeGreaterThan(0);
  });

  it("chạy có bụi chân, chỉ mức cao mới có vệt nhoè, đi bộ và đứng yên thì không có gì", () => {
    expect([...perform("A05").seen].sort()).toEqual(["Vfx_Floor_smudge", "Vfx_Particles_dust", "Vfx_Ribbon"]);
    expect(perform("A05", "medium").seen).not.toContain("Vfx_Ribbon");
    expect(perform("A05", "high", 1).seen).not.toContain("Vfx_Ribbon");
    expect(perform("A03").seen.size).toBe(0);
    expect(perform("A02").seen.size).toBe(0);
  });

  it("chỉ cú nhảy hết sức mới có vòng xung kích và rung khi tiếp đất", () => {
    const land = (id: string) => {
      const rally = createRally();
      const take = getTake(id);
      let shake = 0;
      const rings = take.poses.map((_, i) => {
        rally.pose(0, take, i);
        rally.step();
        shake = Math.max(shake, Math.abs(rally.vfx.shake.y));
        return rally.count("Vfx_Floor_ring");
      });
      return { hasRing: Math.max(...rings) > 0, hasShake: shake > 0 };
    };
    expect(land("O07")).toEqual({ hasRing: true, hasShake: true });
    expect(land("A11")).toEqual({ hasRing: false, hasShake: false });
  });

  it("đang chạy mà bị đặt sang chỗ khác không báo trước thì không có vết phanh hay vệt nhoè ngang sân", () => {
    const { rally } = perform("A05");
    const moved = getTake("A02", 5).poses[0];
    rally.frame.actors[0].bones = moved;
    rally.frame.actors[0].clip = null;
    rally.step();
    expect(rally.names()).not.toContain("Vfx_Ribbon");
    for (let i = 0; i < 30; i++) {
      rally.step();
      expect(rally.names()).not.toContain("Vfx_Floor_skid");
      expect(rally.names()).not.toContain("Vfx_Ribbon");
    }
  });

  it("ẩn rồi hiện lại ở chỗ khác không sinh hiệu ứng", () => {
    const { rally } = perform("A05");
    const [actor] = rally.frame.actors.splice(0);
    rally.run(2);
    actor.bones = getTake("A02", 5).poses[0];
    rally.frame.actors.push(actor);
    rally.run(0.2);
    expect(rally.vfx.isActive).toBe(false);
  });
});

describe("ăn mừng", () => {
  it.each(FEEDBACK_IDS)("%s có vòng lan trên sàn rồi tự tắt", (id) => {
    const rally = createRally();
    rally.cheer(id);
    expect(rally.vfx.isActive).toBe(true);
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) {
      rally.step();
      rally.names().forEach((name) => seen.add(name));
    }
    expect(seen).toContain("Vfx_Floor_ring");
    expect(seen.has("Vfx_Particles_paper")).toBe(["ace", "matchVictory"].includes(id));
    expect(seen.has("Vfx_Floor_sweep")).toBe(["ace", "matchPoint", "matchVictory"].includes(id));
    expect(seen.has("Vfx_Impact_Flash")).toBe(getFeedbackLevel(VFX_CONFIG.feedback, id).tier !== "normal");
    rally.run(16);
    expect(rally.vfx.isActive).toBe(false);
  });

  it("chiến thắng có nhiều giấy và kéo dài nhất, ăn điểm trực tiếp chỉ lác đác", () => {
    const measure = (id: FeedbackId, intensity = 1) => {
      const rally = createRally();
      rally.cheer(id, intensity);
      let [peak, seconds] = [0, 0];
      while (rally.vfx.isActive) {
        rally.step();
        seconds += STEP;
        peak = Math.max(peak, rally.count("Vfx_Particles_paper"));
      }
      return { peak, seconds };
    };
    const [ace, victory] = [measure("ace"), measure("matchVictory")];
    expect(ace.peak).toBeLessThan(15);
    expect(victory.peak).toBeGreaterThan(120);
    expect(victory.seconds).toBeGreaterThan(ace.seconds);
    expect(measure("perfectReceive").seconds).toBeLessThan(1);
    expect(measure("perfectReceive", 0.2).seconds).toBeLessThan(measure("perfectReceive").seconds);
  });

  it("nhiều khoảnh khắc cùng lúc vẫn hiện đủ và không vượt số lệnh vẽ", () => {
    const rally = createRally();
    FEEDBACK_IDS.forEach((id) => rally.cheer(id));
    rally.step();
    expect(rally.count("Vfx_Floor_ring")).toBe(FEEDBACK_IDS.length);
    playSpike(rally);
    expect(rally.peakDrawCalls).toBeLessThanOrEqual(MAX_DRAW_CALLS);
  });
});

describe("điều khiển chung", () => {
  const stirEverything = (rally: Rally) => {
    playSpike(rally);
    rally.hit("spike");
    rally.ball.spin.set(0, 0, 50);
    rally.land(20);
    rally.cheer("matchVictory");
    rally.run(0.1);
  };

  it("tắt hiệu ứng thì không phát và không vẽ gì", () => {
    const rally = createRally("off");
    stirEverything(rally);
    expect(rally.vfx.group.children).toEqual([]);
    expect(rally.vfx.isActive).toBe(false);
    expect(rally.vfx.shake).toEqual({ x: 0, y: 0, roll: 0 });
  });

  it("mức càng cao càng nhiều hạt, mức nào cũng nằm trong giới hạn lệnh vẽ", () => {
    const amounts = QUALITIES.slice(1).map((quality) => {
      const rally = createRally(quality);
      stirEverything(rally);
      expect(rally.meshes().length).toBeLessThanOrEqual(MAX_DRAW_CALLS);
      return rally.count("Vfx_Particles_dust") + rally.count("Vfx_Particles_grain");
    });
    expect(amounts[0]).toBeGreaterThan(0);
    amounts.slice(1).forEach((amount, i) => expect(amount).toBeGreaterThan(amounts[i]));
  });

  it("đổi mức chất lượng thì dựng lại, chọn lại mức cũ thì giữ nguyên, tham chiếu rung camera không đổi", () => {
    const rally = createRally("high");
    const [{ shake }, before] = [rally.vfx, [...rally.meshes()]];
    rally.vfx.setQuality("high");
    expect(rally.meshes()).toEqual(before);
    rally.vfx.setQuality("low");
    expect(rally.meshes().some((mesh) => before.includes(mesh))).toBe(false);
    rally.vfx.setQuality("medium");
    rally.hit("spike");
    rally.step();
    expect(rally.vfx.shake).toBe(shake);
    expect(shake.x).not.toBe(0);
  });

  it("khung hình đầu để hiện mọi mesh rỗng cho shader được dịch, sau đó ẩn hết", () => {
    const vfx = createVfx();
    const { frame } = createRally();
    vfx.update(frame);
    expect(vfx.group.children.every(({ visible }) => visible)).toBe(true);
    expect((vfx.group.children as Mesh[]).some(isDrawn)).toBe(false);
    vfx.update(frame);
    expect(vfx.group.children.some(({ visible }) => visible)).toBe(false);
  });

  it("tạm dừng thì mọi thứ đứng yên, riêng rung camera chạy theo thời gian thật rồi tắt", () => {
    const rally = createRally();
    stirEverything(rally);
    rally.hit("spike");
    rally.step(0, STEP);
    const before = snapshot(rally);
    expect(rally.vfx.shake.x).not.toBe(0);
    for (let i = 0; i < 60; i++) rally.step(0, STEP);
    expect(snapshot(rally)).toEqual(before);
    expect(rally.vfx.shake).toEqual({ x: 0, y: 0, roll: 0 });
  });

  it("tắt rung camera thì đứng yên ngay và không rung lại", () => {
    const rally = createRally();
    rally.hit("spike");
    rally.step();
    rally.vfx.setShakeEnabled(false);
    expect(rally.vfx.shake).toEqual({ x: 0, y: 0, roll: 0 });
    rally.hit("spike");
    rally.step();
    expect(rally.vfx.shake).toEqual({ x: 0, y: 0, roll: 0 });
  });

  it("clear() xoá sạch ngay, kể cả vòng lan và giấy còn đang chờ", () => {
    const rally = createRally();
    stirEverything(rally);
    rally.vfx.clear();
    expect(rally.vfx.isActive).toBe(false);
    expect(rally.names()).toEqual([]);
    rally.rest();
    rally.frame.actors.length = 0;
    rally.run(1);
    expect(rally.vfx.isActive).toBe(false);
  });

  it("chỉ đọc, không sửa dữ liệu của luật chơi", () => {
    const rally = createRally();
    const freeze = () => JSON.stringify([rally.ball, rally.frame.actors.map(({ bones, clip, teleports }) => ({ bones, time: clip?.time, teleports }))]);
    rally.pose(0, getTake("D07"), 20);
    Object.assign(rally.ball, { float: 1, state: "flying" });
    rally.ball.velocity.set(-20, 0, 0);
    rally.ball.spin.set(0, 0, 40);
    rally.step();
    const before = freeze();
    rally.step(0);
    expect(freeze()).toBe(before);
    const event: HitEvent = { kind: "spike", actor: 0, point: new Vector3(1, 3, 0), incoming: new Vector3(0, -4, 0), outgoing: new Vector3(-26, -5, 0), power: 1 };
    const copy = JSON.stringify(event);
    rally.vfx.hit(event);
    rally.step(0);
    expect(JSON.stringify(event)).toBe(copy);
  });

  it("configure() chỉ đổi phần được chỉ định và không đụng cấu hình gốc", () => {
    const rally = createRally();
    const original = VFX_CONFIG.landing.ring.opacity;
    rally.vfx.configure({ hitFlash: { kindStrength: { spike: 0 } }, pools: { dust: 8 }, landing: { ring: { opacity: 0 } } });
    expect(rally.find("Vfx_Particles_dust").geometry.getAttribute("aCenter").count).toBe(8);
    expect(rally.find("Vfx_Particles_grain").geometry.getAttribute("aCenter").count).toBe(VFX_CONFIG.pools.grain);
    rally.vfx.hit({ kind: "spike", actor: 0, point: new Vector3(), incoming: new Vector3(), outgoing: new Vector3(-28, 0, 0), power: 1 });
    expect(rally.vfx.isActive).toBe(false);
    rally.hit("serve");
    expect(rally.vfx.isActive).toBe(true);
    expect(VFX_CONFIG.landing.ring.opacity).toBe(original);
  });

  it("dispose() dọn sạch và gọi tiếp cũng không lỗi", () => {
    const rally = createRally();
    stirEverything(rally);
    rally.vfx.dispose();
    expect(rally.vfx.group.children).toEqual([]);
    expect(() => stirEverything(rally)).not.toThrow();
    expect(rally.vfx.isActive).toBe(false);
  });
});
