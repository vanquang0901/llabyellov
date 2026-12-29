import type { InstancedBufferGeometry, Mesh } from "three";
import { afterEach, describe, expect, it } from "vitest";
import { KEY_LIGHT_POSITION } from "@/features/arena/assets/arena-lighting";
import { BALL_CONFIG } from "@/features/ball/ball-config";
import { AUTO_STEPS, DEFAULT_GRAPHICS, graphicsSettings } from "@/features/gameplay/graphics-settings";
import { createRally, getTake, MAX_DRAW_CALLS, type Rally } from "./test-rally";
import { limitQuality, QUALITIES, QUALITY_PRESETS, type VfxQuality } from "./vfx-config";

const BLOBS = "Vfx_Blob_Shadows";
/** Vệt bóng là dải vệt được thêm sau cùng. */
const getBallTrail = (rally: Rally) => rally.meshes().filter(({ name }) => name === "Vfx_Ribbon").at(-1)!;
const getTrailIndexCount = (rally: Rally) => getBallTrail(rally).geometry.getIndex()!.count;
const getExpectedIndexCount = (quality: VfxQuality) => QUALITY_PRESETS[quality].trailSegments * QUALITY_PRESETS[quality].trailStrands * 6;
const getBlobs = (rally: Rally) => rally.meshes().find(({ name }) => name === BLOBS) as Mesh<InstancedBufferGeometry> | undefined;
/** Bóng tròn thứ `i`: tâm trên sàn, bán kính và độ đậm. */
const readBlob = (rally: Rally, i: number) => {
  const { aSpot, aAlpha } = getBlobs(rally)!.geometry.attributes;
  return { x: aSpot.getX(i), z: aSpot.getY(i), radius: aSpot.getZ(i), alpha: aAlpha.getX(i) };
};

afterEach(() => {
  graphicsSettings.update(DEFAULT_GRAPHICS);
  graphicsSettings.setAutoStep(0);
});

describe("trần hiệu ứng của cài đặt đồ hoạ", () => {
  it("`limitQuality` lấy mức nhẹ hơn trong hai mức", () => {
    expect(QUALITIES).toEqual(["off", "low", "medium", "high", "ultra"]);
    expect(limitQuality("ultra", "low")).toBe("low");
    expect(limitQuality("low", "ultra")).toBe("low");
    expect(limitQuality("off", "medium")).toBe("off");
    expect(limitQuality("high", "high")).toBe("high");
  });

  it("đồ hoạ cao và tự động (bậc đầu) không giới hạn lựa chọn của người chơi", () => {
    for (const quality of ["auto", "high"] as const) {
      graphicsSettings.update({ quality });
      expect(getTrailIndexCount(createRally("ultra"))).toBe(getExpectedIndexCount("ultra"));
    }
  });

  it("đồ hoạ thấp giữ hiệu ứng ở mức thấp, vừa ở mức vừa; chọn thấp hơn trần thì theo người chơi", () => {
    graphicsSettings.update({ quality: "low" });
    expect(getTrailIndexCount(createRally("ultra"))).toBe(getExpectedIndexCount("low"));
    graphicsSettings.update({ quality: "medium" });
    expect(getTrailIndexCount(createRally("ultra"))).toBe(getExpectedIndexCount("medium"));
    expect(getTrailIndexCount(createRally("low"))).toBe(getExpectedIndexCount("low"));
    const off = createRally("off");
    expect(off.meshes()).toEqual([]);
  });

  it("đổi mức đồ hoạ lúc đang chơi thì hiệu ứng đổi theo ngay, và chỉ dựng lại khi mức thật sự dùng đổi", () => {
    const rally = createRally("high");
    const trail = getBallTrail(rally);
    graphicsSettings.update({ quality: "high" });
    graphicsSettings.update({ frameRate: 30 });
    expect(getBallTrail(rally)).toBe(trail);

    graphicsSettings.update({ quality: "low" });
    expect(getBallTrail(rally)).not.toBe(trail);
    expect(getTrailIndexCount(rally)).toBe(getExpectedIndexCount("low"));
    // Đang bị giữ ở mức thấp: người chơi chọn mức nào cao hơn cũng không dựng lại gì.
    const limited = getBallTrail(rally);
    rally.vfx.setQuality("ultra");
    rally.vfx.setQuality("medium");
    expect(getBallTrail(rally)).toBe(limited);

    // Lựa chọn của người chơi vẫn được nhớ: bỏ trần thì dùng lại đúng mức vừa chọn.
    graphicsSettings.update({ quality: "high" });
    expect(getTrailIndexCount(rally)).toBe(getExpectedIndexCount("medium"));
  });

  it("chế độ tự động chỉ cắt hiệu ứng ở bậc cuối cùng", () => {
    const rally = createRally("high");
    const counts = AUTO_STEPS.map((_, step) => {
      graphicsSettings.setAutoStep(step);
      return getTrailIndexCount(rally);
    });
    const [full, low] = [getExpectedIndexCount("high"), getExpectedIndexCount("low")];
    expect(counts).toEqual([full, full, full, full, full, low]);
  });

  it("hiệu ứng đã huỷ thì không còn nghe cài đặt đồ hoạ", () => {
    const rally = createRally("high");
    rally.vfx.dispose();
    graphicsSettings.update({ quality: "low" });
    expect(rally.meshes()).toEqual([]);
  });
});

describe("bóng tròn thay bóng đổ", () => {
  const pose = (rally: Rally, actors = 1) => {
    const take = getTake("O07");
    for (let i = 0; i < actors; i++) rally.pose(i, take, 0);
    rally.step();
    return take;
  };

  it("chỉ có khi cài đặt đồ hoạ tắt bóng đổ, và mất ngay khi bóng đổ thật trở lại", () => {
    const rally = createRally("high");
    expect(getBlobs(rally)).toBeUndefined();
    graphicsSettings.update({ quality: "low" });
    expect(getBlobs(rally)).toBeDefined();
    graphicsSettings.update({ quality: "medium" });
    expect(getBlobs(rally)).toBeUndefined();

    const shown = AUTO_STEPS.map((_, step) => {
      graphicsSettings.update({ quality: "auto" });
      graphicsSettings.setAutoStep(step);
      return getBlobs(rally) !== undefined;
    });
    expect(shown).toEqual(AUTO_STEPS.map(({ shadowMapSize }) => shadowMapSize === 0));
    expect(shown).toEqual([false, false, false, false, true, true]);
  });

  it("một lệnh vẽ cho cả 12 người và quả bóng, kể cả khi hiệu ứng đang tắt", () => {
    graphicsSettings.update({ quality: "low" });
    const rally = createRally("off");
    expect(rally.meshes().map(({ name }) => name)).toEqual([BLOBS]);
    pose(rally, 12);
    expect(rally.count(BLOBS)).toBe(13);
    // Thừa người (không có trong luật chơi) thì quả bóng vẫn phải có bóng.
    pose(rally, 14);
    expect(rally.count(BLOBS)).toBe(13);

    const busy = createRally("high");
    pose(busy, 12);
    busy.hit("spike");
    busy.land(20);
    busy.run(0.5);
    expect(busy.peakDrawCalls).toBeLessThanOrEqual(MAX_DRAW_CALLS + 1);
  });

  it("nằm dưới hông người đứng, lệch về phía ngược đèn chính", () => {
    graphicsSettings.update({ quality: "low" });
    const rally = createRally("high");
    const take = pose(rally);
    const { hips } = take.poses[0];
    const blob = readBlob(rally, 0);
    const [lightX, lightY, lightZ] = KEY_LIGHT_POSITION;
    expect(Math.hypot(blob.x - hips.x, blob.z - hips.z)).toBeLessThan(0.25);
    // Đèn ở phía +x, -z nên bóng ngả về -x, +z, đúng tỉ lệ của tia sáng.
    expect((blob.x - hips.x) / (blob.z - hips.z)).toBeCloseTo(lightX / lightZ, 5);
    expect(Math.sign(blob.x - hips.x)).toBe(-Math.sign(lightX));
    expect(lightY).toBeGreaterThan(0);
    expect(blob.radius).toBeGreaterThan(0.3);
    expect(blob.radius).toBeLessThan(0.6);
    expect(blob.alpha).toBeGreaterThan(0.3);
    expect(blob.alpha).toBeLessThan(0.5);
  });

  it("người bật nhảy thì bóng nhạt đi, to ra và trôi xa hơn; tiếp đất thì trở lại như cũ", () => {
    graphicsSettings.update({ quality: "low" });
    const rally = createRally("high");
    const take = getTake("O07");
    const feet = take.poses.map(({ leftFoot, rightFoot }) => Math.min(leftFoot.y, rightFoot.y));
    const top = feet.indexOf(Math.max(...feet));
    expect(feet[top]).toBeGreaterThan(0.4);
    const read = (i: number) => {
      rally.pose(0, take, i);
      rally.step();
      return { blob: readBlob(rally, 0), hips: take.poses[i].hips };
    };
    const [ground, air, landed] = [read(0), read(top), read(take.poses.length - 1)];
    expect(air.blob.alpha).toBeLessThan(ground.blob.alpha * 0.9);
    expect(air.blob.radius).toBeGreaterThan(ground.blob.radius);
    const drift = ({ blob, hips }: typeof air) => Math.hypot(blob.x - hips.x, blob.z - hips.z);
    expect(drift(air)).toBeGreaterThan(drift(ground));
    expect(landed.blob.alpha).toBeCloseTo(ground.blob.alpha, 1);
  });

  it("bóng của quả bóng: sát sàn thì nhỏ và đậm ngay dưới bóng, bay cao thì to, nhạt và lệch theo đèn", () => {
    graphicsSettings.update({ quality: "low" });
    const rally = createRally("high");
    const read = (height: number) => {
      rally.ball.position.set(3, height, 2);
      rally.step();
      return readBlob(rally, 0);
    };
    const resting = read(BALL_CONFIG.radius);
    expect(resting.x).toBeCloseTo(3, 5);
    expect(resting.z).toBeCloseTo(2, 5);
    expect(resting.radius).toBeCloseTo(0.14, 5);
    const high = read(6);
    expect(high.radius).toBeGreaterThan(resting.radius * 1.5);
    expect(high.alpha).toBeLessThan(resting.alpha * 0.5);
    const [lightX, lightY, lightZ] = KEY_LIGHT_POSITION;
    const lift = 6 - BALL_CONFIG.radius;
    expect(high.x).toBeCloseTo(3 - (lightX / lightY) * lift, 4);
    expect(high.z).toBeCloseTo(2 - (lightZ / lightY) * lift, 4);
    // Cao hơn nữa thì không nhạt thêm: vẫn phải thấy được điểm rơi.
    expect(read(12).alpha).toBeCloseTo(read(9).alpha, 5);
    expect(read(12).alpha).toBeGreaterThan(0.08);
  });

  it("mỗi khung hình không cấp phát mảng mới", () => {
    graphicsSettings.update({ quality: "low" });
    const rally = createRally("off");
    pose(rally, 6);
    const arrays = Object.values(getBlobs(rally)!.geometry.attributes).map(({ array }) => array);
    rally.run(1);
    expect(Object.values(getBlobs(rally)!.geometry.attributes).map(({ array }) => array)).toEqual(arrays);
    Object.values(getBlobs(rally)!.geometry.attributes).forEach(({ array }, i) => expect(array).toBe(arrays[i]));
  });
});
