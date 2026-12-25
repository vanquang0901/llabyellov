import { Color, Quaternion, SRGBColorSpace, Vector3, type Mesh } from "three";
import { describe, expect, it } from "vitest";
import { getSpin } from "@/features/gameplay/shot";
import type { FeedbackId, HitKind } from "./events";
import { getFeedbackLevel } from "./feedback-effects";
import { createRally, FEEDBACK_IDS, getTake, isDrawn, playSpike, STEP, type Rally } from "./test-rally";
import { PALETTE, VFX_CONFIG } from "./vfx-config";

const { feedback } = VFX_CONFIG;
const RING = 1;
const BURST = 2;

/** Các chớp đang hiện; `shape` là 0 chớp mềm, 1 vòng, 2 chùm tia. */
function getFlashes(rally: Rally) {
  const { geometry } = rally.find("Vfx_Impact_Flash");
  const [center, size, color] = ["aCenter", "aSize", "aColor"].map((name) => geometry.getAttribute(name));
  return Array.from({ length: rally.count("Vfx_Impact_Flash") }, (_, i) => ({
    center: new Vector3().fromBufferAttribute(center, i),
    size: size.getY(i),
    shape: size.getW(i),
    color: new Color().fromBufferAttribute(color as Parameters<Color["fromBufferAttribute"]>[0], i),
    alpha: color.getW(i),
  }));
}

const getCenters = (rally: Rally, name: string) => {
  const center = rally.find(name).geometry.getAttribute("aCenter");
  return Array.from({ length: rally.count(name) }, (_, i) => new Vector3().fromBufferAttribute(center, i));
};
const getMean = (points: Vector3[]) => points.reduce((sum, point) => sum.add(point), new Vector3()).divideScalar(points.length);
const isColor = (color: Color, expected: Color) => Math.hypot(color.r - expected.r, color.g - expected.g, color.b - expected.b) < 1e-3;

describe("bậc ăn mừng", () => {
  const getLevel = (id: FeedbackId) => getFeedbackLevel(feedback, id);

  it("ghi điểm thường không có gì đặc biệt: một vòng nhỏ, không chớp, không giấy, không dải sáng", () => {
    expect(getLevel("pointScored")).toMatchObject({ tier: "normal", rings: 1, burst: 0, halo: 0, sweep: 0, paperPerSecond: 0 });
    const { normal, strong, perfect } = feedback.tiers;
    expect(normal.scale).toBeLessThan(strong.scale);
    expect(strong.scale).toBeLessThan(perfect.scale);
    expect(strong.burst).toBeLessThan(perfect.burst);
    expect(strong.halo).toBe(0);
  });

  it("chỉ bậc hoàn hảo có màu vàng, pha phòng thủ màu xanh", () => {
    for (const id of FEEDBACK_IDS) {
      const { tier, color } = getLevel(id);
      expect(color === PALETTE.perfect).toBe(tier === "perfect");
      expect(color === PALETTE.defence).toBe(id === "successfulBlock" || id === "divingSave");
    }
  });

  it.each(FEEDBACK_IDS)("%s hiện đúng hình và đúng màu của bậc, ngay tại điểm được khen", (id) => {
    const rally = createRally();
    rally.cheer(id);
    const { color, burst, halo } = getLevel(id);
    const shapes: number[] = [];
    for (let i = 0; i < 40; i++) {
      rally.step();
      const flashes = getFlashes(rally);
      // Vòng nằm trong chùm tia trông như hình mặt trời, nên hai hình không bao giờ hiện cùng lúc.
      expect(flashes.length).toBeLessThanOrEqual(1);
      for (const flash of flashes) {
        if (shapes.at(-1) !== flash.shape) shapes.push(flash.shape);
        expect(isColor(flash.color, color)).toBe(true);
        expect(flash.center.x).toBeCloseTo(2);
        expect(flash.center.z).toBeCloseTo(1);
      }
      if (i === 0) expect(getCenters(rally, "Vfx_Floor_ring")[0].x).toBeCloseTo(2);
    }
    expect(shapes).toEqual([...(burst > 0 ? [BURST] : []), ...(halo > 0 ? [RING] : [])]);
  });

  it("vẽ trên sàn thì dùng màu nổi trên sàn cam, kể cả khoảnh khắc màu cam và vàng", () => {
    /** Màu sàn thi đấu trong `arena/materials.ts`. */
    const court = new Color("#fa8f6b").getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace);
    const getContrast = (color: Color) => {
      const { r, g, b } = color.getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace);
      return Math.max(Math.abs(r - court.r), Math.abs(g - court.g), Math.abs(b - court.b)) * 255;
    };
    // Đo trên màn hình: chênh dưới chừng này thì vòng lan mờ hơn cả vòng của bậc thường.
    const minContrast = 100;
    expect(getContrast(PALETTE.power)).toBeLessThan(minContrast);
    expect(getContrast(VFX_CONFIG.ballTrail.color)).toBeGreaterThan(minContrast);
    for (const id of FEEDBACK_IDS) {
      const { floorColor, sweep } = getLevel(id);
      expect(getContrast(floorColor)).toBeGreaterThan(minContrast);
      const rally = createRally();
      rally.cheer(id);
      rally.step();
      for (const name of ["Vfx_Floor_ring", ...(sweep > 0 ? ["Vfx_Floor_sweep"] : [])]) {
        const shown = new Color().fromArray(rally.find(name).geometry.getAttribute("aColor").array);
        expect(isColor(shown, floorColor)).toBe(true);
      }
    }
  });
});

describe("màu của cú chạm", () => {
  const getRing = (kind: HitKind, options: Parameters<Rally["hit"]>[1]) => {
    const rally = createRally();
    rally.hit(kind, options);
    rally.step();
    const flashes = getFlashes(rally);
    expect(flashes.filter(({ shape }) => shape === 0).every(({ color }) => isColor(color, PALETTE.contact))).toBe(true);
    return flashes.find(({ shape }) => shape === RING)!.color;
  };

  it("cú đánh uy lực màu cam, cú đánh vừa màu trắng, đỡ và chắn màu xanh, chuyền màu trắng", () => {
    expect(isColor(getRing("spike", { speed: 26 }), PALETTE.power)).toBe(true);
    expect(isColor(getRing("serve", { speed: 26 }), PALETTE.power)).toBe(true);
    expect(isColor(getRing("spike", { speed: 18 }), PALETTE.contact)).toBe(true);
    expect(isColor(getRing("block", { incoming: 22, speed: 9 }), PALETTE.defence)).toBe(true);
    expect(isColor(getRing("receive", { incoming: 20, speed: 8 }), PALETTE.defence)).toBe(true);
    expect(isColor(getRing("dive", { incoming: 20, speed: 8 }), PALETTE.defence)).toBe(true);
    expect(isColor(getRing("set", { incoming: 18, speed: 9 }), PALETTE.contact)).toBe(true);
  });
});

describe("thời lượng", () => {
  const time = (start: (rally: Rally) => void, isOn: (rally: Rally) => boolean) => {
    const rally = createRally();
    start(rally);
    let frames = 0;
    for (let i = 0; i < 60; i++) {
      rally.step(1 / 240);
      if (isOn(rally)) frames++;
    }
    return frames / 240;
  };
  const isShaking = ({ vfx }: Rally) => vfx.shake.x !== 0 || vfx.shake.y !== 0;

  it("rung camera từ 0,05 tới 0,15 giây", () => {
    const hits: [HitKind, Parameters<Rally["hit"]>[1]][] = [
      ["spike", { speed: 20 }], ["spike", { speed: 30 }], ["block", { incoming: 10 }], ["block", { incoming: 28 }],
    ];
    for (const [kind, options] of hits) {
      const seconds = time((rally) => rally.hit(kind, options), isShaking);
      expect(seconds).toBeGreaterThanOrEqual(0.05);
      expect(seconds).toBeLessThanOrEqual(0.15);
    }
  });

  it("chớp trắng ở chỗ chạm từ 0,04 tới 0,1 giây", () => {
    for (const kind of ["spike", "receive", "block", "set"] as const) {
      const seconds = time((rally) => rally.hit(kind, { incoming: 20 }), (rally) => getFlashes(rally).some(({ shape }) => shape === 0));
      expect(seconds).toBeGreaterThanOrEqual(0.04);
      expect(seconds).toBeLessThanOrEqual(0.105);
    }
  });
});

describe("vòng báo trước cú đập", () => {
  const spike = getTake("O07");
  const contactAt = spike.def.ball!.contact!.at;
  /** Đặt nhân vật vào đúng một thời điểm của clip rồi chạy một khung hình. */
  const poseAt = (rally: Rally, take: typeof spike, time: number, delta = STEP) => {
    const i = Math.round(time / STEP);
    rally.pose(0, take, i);
    rally.frame.actors[0].clip!.time = time;
    rally.step(delta, STEP);
    return getFlashes(rally).filter(({ shape }) => shape === RING);
  };
  const warm = (take = spike) => {
    const rally = createRally();
    for (let i = 0; i < 10; i++) {
      rally.pose(0, take, i);
      rally.step();
    }
    return rally;
  };

  it("thu nhỏ dần về bàn tay, chỉ hiện trong khoảng `lead` giây trước lúc chạm", () => {
    const rally = warm();
    expect(poseAt(rally, spike, contactAt - VFX_CONFIG.windUp.lead - 0.03)).toEqual([]);
    const sizes: number[] = [];
    for (let time = contactAt - 0.1; time < contactAt - 0.01; time += STEP) {
      const rings = poseAt(rally, spike, time);
      expect(rings).toHaveLength(1);
      expect(rings[0].center.distanceTo(rally.frame.actors[0].bones.rightHand)).toBeLessThan(0.25);
      expect(isColor(rings[0].color, PALETTE.motion)).toBe(true);
      sizes.push(rings[0].size);
    }
    sizes.slice(1).forEach((size, i) => expect(size).toBeLessThan(sizes[i]));
    expect(poseAt(rally, spike, contactAt + 0.02)).toEqual([]);
  });

  it("đi theo thời gian của clip: quay chậm thì to đúng bằng lúc chạy thường, tạm dừng thì đứng yên", () => {
    const time = contactAt - 0.06;
    const [normal] = poseAt(warm(), spike, time);
    const slow = warm();
    poseAt(slow, spike, time - 0.002, 0.002);
    const [slowed] = poseAt(slow, spike, time, 0.002);
    expect(slowed.size).toBeCloseTo(normal.size, 3);
    for (let i = 0; i < 5; i++) expect(poseAt(slow, spike, time, 0)).toHaveLength(1);
  });

  it.each(["SV04", "S01", "D02", "B03"])("%s không phải cú đập nên không có vòng báo trước", (id) => {
    const take = getTake(id);
    const rally = createRally();
    take.poses.forEach((_, i) => {
      rally.pose(0, take, i);
      rally.step();
      expect(getFlashes(rally)).toEqual([]);
    });
  });
});

describe("hiệu ứng nổ ra đúng chỗ", () => {
  it("bóng chạm sàn, chạm lưới và chạm tay", () => {
    const rally = createRally();
    const floor = new Vector3(-6.3, 0, 2.1);
    rally.land(18, { point: floor });
    rally.step();
    expect(getMean(getCenters(rally, "Vfx_Particles_dust")).setY(0).distanceTo(floor)).toBeLessThan(0.12);
    expect(getCenters(rally, "Vfx_Floor_ring")[0].setY(0).distanceTo(floor)).toBeLessThan(1e-5);

    const net = new Vector3(0, 2.1, -1.4);
    const other = createRally();
    other.land(16, { surface: "net", point: net });
    other.step();
    expect(getMean(getCenters(other, "Vfx_Particles_grain")).distanceTo(net)).toBeLessThan(0.2);

    const hand = new Vector3(0.6, 2.95, 1.2);
    const third = createRally();
    third.hit("spike", { point: hand });
    third.step();
    for (const { center } of getFlashes(third)) expect(center.distanceTo(hand)).toBeLessThan(1e-5);
  });

  it("nhảy và tiếp đất: bụi nằm ở bàn chân, lúc đang bay không sinh thêm hạt nào", () => {
    const rally = createRally();
    const take = getTake("O07");
    const [{ takeoff, land }] = take.def.jumps!;
    let [before, landed] = [0, false];
    take.poses.forEach((bones, i) => {
      const time = i * STEP;
      rally.pose(0, take, i);
      rally.step();
      const count = rally.count("Vfx_Particles_dust");
      if (time > takeoff + 0.1 && time < land - 0.05) expect(count).toBeLessThanOrEqual(before);
      if (!landed && time > land - 0.05 && count > before) {
        landed = true;
        const feet = bones.leftToes.clone().add(bones.rightToes).divideScalar(2).setY(0);
        expect(getMean(getCenters(rally, "Vfx_Particles_dust").slice(before)).setY(0).distanceTo(feet)).toBeLessThan(0.35);
        expect(rally.count("Vfx_Floor_ring")).toBe(1);
      }
      if (!landed) expect(rally.count("Vfx_Floor_ring")).toBe(0);
      before = count;
    });
    expect(landed).toBe(true);
  });

  it("lao người: bụi đạp chân bốc lên ở bàn chân trước khi thân chạm sàn", () => {
    const rally = createRally();
    const take = getTake("D07");
    const firstAt = take.poses.findIndex((bones, i) => {
      rally.pose(0, take, i);
      rally.step();
      if (rally.count("Vfx_Particles_dust") === 0) return false;
      const spot = getMean(getCenters(rally, "Vfx_Particles_dust")).setY(0);
      const nearest = Math.min(...[bones.leftToes, bones.rightToes].map((toe) => toe.clone().setY(0).distanceTo(spot)));
      expect(nearest).toBeLessThan(0.45);
      expect(bones.chest.y).toBeGreaterThan(0.35);
      return true;
    });
    expect(firstAt).toBeGreaterThan(0);
  });
});

describe("xoáy của bóng", () => {
  const FORWARD = new Vector3(-1, 0, 0);
  /** Vận tốc góc đọc từ chính các nét đang vẽ, không đọc từ dữ liệu của bóng. */
  const watchArcs = (topspin: number, sidespin: number, float = 0) => {
    const rally = createRally();
    const spin = getSpin(FORWARD, topspin, sidespin);
    Object.assign(rally.ball, { state: "spinning", flight: 1, float });
    rally.ball.position.set(8, 2.5, 0);
    rally.ball.velocity.copy(FORWARD).multiplyScalar(14);
    rally.ball.spin.copy(spin);
    for (let i = 0; i < 5; i++) rally.step();
    const arcs = rally.find("Vfx_Spin_Arcs") as Mesh;
    if (!isDrawn(arcs)) return null;
    const delta = 1 / 240;
    const before = arcs.quaternion.clone();
    rally.step(delta);
    const turn = new Quaternion().multiplyQuaternions(arcs.quaternion, before.invert());
    if (turn.w < 0) turn.set(-turn.x, -turn.y, -turn.z, -turn.w);
    const drawn = new Vector3(turn.x, turn.y, turn.z).normalize().multiplyScalar((2 * Math.acos(Math.min(1, turn.w))) / delta);
    return { drawn, spin };
  };
  /** Vận tốc của một điểm trên mặt bóng do xoáy. */
  const getSurface = (omega: Vector3, x: number, y: number, z: number) => new Vector3().crossVectors(omega, new Vector3(x, y, z));

  it("topspin: đỉnh bóng quay tới trước theo hướng bay", () => {
    const { drawn, spin } = watchArcs(40, 0)!;
    expect(drawn.distanceTo(spin)).toBeLessThan(0.5);
    expect(getSurface(drawn, 0, 1, 0).dot(FORWARD)).toBeGreaterThan(30);
  });

  it("backspin: đỉnh bóng quay ngược về sau", () => {
    const { drawn, spin } = watchArcs(-40, 0)!;
    expect(drawn.distanceTo(spin)).toBeLessThan(0.5);
    expect(getSurface(drawn, 0, 1, 0).dot(FORWARD)).toBeLessThan(-30);
  });

  it("sidespin: quay quanh trục đứng, đổi dấu thì đổi chiều", () => {
    const [left, right] = [watchArcs(0, 40)!, watchArcs(0, -40)!];
    for (const { drawn, spin } of [left, right]) {
      expect(drawn.distanceTo(spin)).toBeLessThan(0.5);
      expect(Math.abs(drawn.y)).toBeGreaterThan(30);
      expect(Math.hypot(drawn.x, drawn.z)).toBeLessThan(5);
    }
    expect(Math.sign(left.drawn.y)).toBe(-Math.sign(right.drawn.y));
  });

  it("bóng float không có nét xoáy dù dữ liệu còn sót chút xoáy", () => {
    expect(watchArcs(40, 0, 1)).toBeNull();
    expect(watchArcs(40, 0, 0.3)).toBeNull();
  });
});

describe("người đang được điều khiển", () => {
  const seeRibbon = (focus: number, index: number) => {
    const rally = createRally();
    rally.frame.focus = focus;
    const take = getTake("A05");
    let isSeen = false;
    take.poses.forEach((_, i) => {
      rally.pose(index, take, i);
      rally.step();
      isSeen ||= rally.names().includes("Vfx_Ribbon");
    });
    return isSeen;
  };

  it("vệt nhoè chân theo `focus`, không gắn với người số 0", () => {
    expect(seeRibbon(0, 0)).toBe(true);
    expect(seeRibbon(7, 7)).toBe(true);
    expect(seeRibbon(7, 0)).toBe(false);
    expect(seeRibbon(-1, 0)).toBe(false);
  });

  it("chỉ cú tiếp đất của người đó mới rung camera, bụi thì ai cũng có", () => {
    const land = (focus: number) => {
      const rally = createRally();
      rally.frame.focus = focus;
      const take = getTake("O07");
      let [shake, dust] = [0, 0];
      take.poses.forEach((_, i) => {
        rally.pose(3, take, i);
        rally.step();
        shake = Math.max(shake, Math.abs(rally.vfx.shake.y));
        dust = Math.max(dust, rally.count("Vfx_Particles_dust"));
      });
      return { shake, dust };
    };
    const [own, other] = [land(3), land(0)];
    expect(own.shake).toBeGreaterThan(0);
    expect(other.shake).toBe(0);
    expect(other.dust).toBe(own.dust);
  });

  it("nhiều người cùng vung tay thì vệt tay thuộc về người vừa đánh trúng bóng", () => {
    const rally = createRally();
    const [near, far] = [getTake("O07", -3), getTake("O07", 3)];
    const hitFrame = Math.round(near.def.ball!.contact!.at / STEP);
    for (let i = 0; i <= hitFrame + 4; i++) {
      rally.pose(0, near, i);
      rally.pose(1, far, i);
      if (i === hitFrame) rally.hit("spike", { actor: 1, point: far.poses[i].rightFingers.clone() });
      rally.step();
    }
    const arm = rally.meshes().filter(({ name }) => name === "Vfx_Ribbon")[0];
    expect(isDrawn(arm)).toBe(true);
    expect(arm.geometry.getAttribute("position").getZ(0)).toBeGreaterThan(1.5);
  });
});

describe("ma sát khi di chuyển", () => {
  it("lướt ngang có vệt giày và vụn, chạy thẳng cùng tốc độ thì không", () => {
    const look = (id: string) => {
      const rally = createRally();
      const seen = new Set<string>();
      const take = getTake(id);
      for (let i = 0; i < 90; i++) {
        rally.pose(0, take, i % take.poses.length || 1);
        rally.step();
        rally.names().forEach((name) => seen.add(name));
      }
      return seen;
    };
    expect(look("A07")).toContain("Vfx_Floor_skid");
    expect(look("A07")).toContain("Vfx_Particles_grain");
    expect(look("A05")).not.toContain("Vfx_Floor_skid");
  });
});

it("cú đập trọn vẹn: chớp trắng tắt trước khi người tiếp đất", () => {
  const rally = createRally();
  const [{ land }] = getTake("O07").def.jumps!;
  let last = 0;
  playSpike(rally, { onStep: (time) => getFlashes(rally).some(({ shape }) => shape === 0) && (last = time) });
  expect(last).toBeGreaterThan(0);
  expect(last).toBeLessThan(land);
});
