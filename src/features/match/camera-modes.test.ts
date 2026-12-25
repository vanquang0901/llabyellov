import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { fitFov } from "@/features/arena/fit-fov";
import { CAMERA_IDS, getCameraShot, getPanelInset, getPortraitShot, turnShot } from "./camera-modes";

/** Khung hình rộng, không có gì che. */
const OPEN = { aspect: 16 / 9, inset: 0 };
/** Bảng thiết lập trên cửa sổ rộng `width`: rộng tối đa 28rem (448 px), cách mép 12 px. */
const getPanel = (width: number) => ({ left: 12, right: 12 + Math.min(448, width - 24) });
const getDistance = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** Toạ độ ngang (px) của một điểm trên màn hình rộng `width`, cao `height`, vẽ đúng như cảnh 3D vẽ góc máy này. */
function projectX(shot: ReturnType<typeof getPortraitShot>, point: readonly [number, number, number], width: number, height: number) {
  const camera = new PerspectiveCamera(fitFov(shot.fov, width / height), width / height, 0.4, 160);
  camera.position.set(...shot.position);
  camera.lookAt(...shot.target);
  camera.updateMatrixWorld();
  return ((new Vector3(...point).project(camera).x + 1) / 2) * width;
}

describe("cận cảnh nhân vật ở màn hình thiết lập", () => {
  it("người đứng xa lưới: camera đứng phía lưới, ngang tầm người, nhìn thẳng vào ngực nhân vật", () => {
    const { position, target, fov } = getPortraitShot({ x: 6, z: 1 }, OPEN);
    expect(target[0]).toBeCloseTo(6, 9);
    expect(target[2]).toBeCloseTo(1, 9);
    // Đội nhà đứng ở phía x dương và quay mặt về lưới (x = 0), nên camera phải ở phía x nhỏ hơn.
    expect(position[0]).toBeCloseTo(6 - 4.4, 9);
    expect(target[1]).toBeGreaterThan(1);
    expect(target[1]).toBeLessThan(1.6);
    expect(getDistance(position, target)).toBeLessThan(6);
    expect(fov).toBeLessThan(55);
  });

  it("xa lưới thì bám theo nhân vật từng mét một, giữ nguyên khoảng cách và độ cao", () => {
    const [a, b] = [getPortraitShot({ x: 6, z: 1 }, OPEN), getPortraitShot({ x: 8.5, z: -2 }, OPEN)];
    for (const part of ["position", "target"] as const) {
      expect(b[part][0] - a[part][0]).toBeCloseTo(2.5, 9);
      expect(b[part][1]).toBe(a[part][1]);
      expect(b[part][2] - a[part][2]).toBeCloseTo(-3, 9);
    }
  });

  it("người đứng ở đâu trên nửa sân nhà thì camera cũng ở nửa sân nhà, ngoài tầm lưới bị ẩn, và giữ nguyên khoảng cách", () => {
    const far = getDistance(getPortraitShot({ x: 8, z: 0 }, OPEN).position, [8, 0, 0]);
    for (const inset of [0, 0.36, 0.8]) {
      for (let z = -6; z <= 6; z += 1.5) {
        let previous: readonly number[] | null = null;
        // Từ sát lưới (đang chắn bóng) tới sau vạch cuối sân (ra phát bóng).
        for (let x = 0.2; x <= 11; x += 0.05) {
          const { position } = getPortraitShot({ x, z }, { aspect: 1.5, inset });
          // Lưới bị ẩn khi camera cách mặt lưới dưới 0,9 m; đứng bên kia lưới thì phải nhìn xuyên qua nó.
          expect(position[0]).toBeGreaterThan(1);
          expect(position[1]).toBe(1.9);
          expect(getDistance(position, [x, 0, z])).toBeCloseTo(far, 9);
          // Camera lượn theo chứ không nhảy: người đi 5 cm thì camera không đi quá 30 cm.
          if (previous) expect(getDistance(position, previous)).toBeLessThan(0.3);
          previous = position;
        }
      }
    }
  });

  it("sát lưới thì nhìn nghiêng từ bên cạnh, lùi dần ra thì vòng về trước mặt", () => {
    const getAhead = (x: number) => x - getPortraitShot({ x, z: 0 }, OPEN).position[0];
    // Dương là camera đứng phía trước mặt (phía lưới) của nhân vật.
    expect(getAhead(0.5)).toBeLessThan(0);
    expect(getAhead(1.2)).toBeCloseTo(0, 9);
    expect(getAhead(3)).toBeCloseTo(1.8, 9);
    expect(getAhead(5.6)).toBeCloseTo(4.4, 9);
    expect(getAhead(9)).toBeCloseTo(4.4, 9);
  });

  it("bảng thiết lập đứng bên trái: nhân vật nằm đúng giữa phần màn hình còn trống, ở mọi bề rộng cửa sổ và mọi chỗ đứng", () => {
    for (let width = 473; width <= 2600; width += 17) {
      for (const height of [480, 720, 900, 1400]) {
        const inset = getPanelInset(getPanel(width), { left: 0, right: width });
        expect(inset).not.toBeNull();
        for (const spot of [{ x: 0.4, z: -3 }, { x: 2.5, z: 0.5 }, { x: 7, z: 3.5 }]) {
          const shot = getPortraitShot(spot, { aspect: width / height, inset: inset! });
          const middle = (getPanel(width).right + width) / 2;
          expect(projectX(shot, [spot.x, 1.25, spot.z], width, height)).toBeCloseTo(middle, 6);
          // Camera hơi chúc xuống nên đầu và chân lệch khỏi đường giữa đó vài điểm ảnh, như mọi vật đứng lệch tâm ống kính.
          for (const y of [0, 1.9]) expect(Math.abs(projectX(shot, [spot.x, y, spot.z], width, height) - middle)).toBeLessThan(16);
        }
      }
    }
  });

  it("không có gì che thì nhân vật nằm giữa màn hình", () => {
    const shot = getPortraitShot({ x: 3, z: 1 }, OPEN);
    expect(projectX(shot, [3, 1.25, 1], 1920, 1080)).toBeCloseTo(960, 6);
  });
});

describe("góc máy của đội đứng ở nửa sân -X", () => {
  it("đội 0 thì giữ nguyên góc máy", () => {
    const shot = getCameraShot("baseline", { x: 6, z: 1 });
    expect(turnShot(shot, 0)).toBe(shot);
  });

  it.each(CAMERA_IDS)("góc %s: đội 1 nhìn sân từ phía mình y như đội 0 nhìn từ phía đội 0", (mode) => {
    // Người đứng ở (6; 1) trong hệ trục của đội mình thì với đội 1 là (-6; -1) trên sân.
    const spot = { x: 6, z: 1 };
    const [own, turned] = [getCameraShot(mode, spot), turnShot(getCameraShot(mode, spot), 1)];
    expect(turned.position[0]).toBeCloseTo(-own.position[0], 9);
    expect(turned.position[1]).toBe(own.position[1]);
    expect(turned.position[2]).toBeCloseTo(-own.position[2], 9);
    expect(turned.fov).toBe(own.fov);
    for (const [x, y, z] of [[6, 1, 1], [0, 2.43, 4.5], [-9, 0, -4.5]] as const) {
      expect(projectX(turned, [-x, y, -z], 1600, 900)).toBeCloseTo(projectX(own, [x, y, z], 1600, 900), 6);
    }
  });

  it("góc sau sân của đội 1 đứng sau vạch cuối sân phía -X và nhìn về lưới", () => {
    const { position, target } = turnShot(getCameraShot("baseline", { x: 6, z: 0 }), 1);
    expect(position[0]).toBeLessThan(-12);
    expect(target[0]).toBeGreaterThan(position[0]);
  });
});

describe("bảng thiết lập che bao nhiêu vùng 3D", () => {
  it("cửa sổ rộng: bảng đứng bên trái, che từ mép trái tới mép phải của nó", () => {
    expect(getPanelInset(getPanel(1280), { left: 0, right: 1280 })).toBeCloseTo(460 / 1280, 9);
    expect(getPanelInset(getPanel(473), { left: 0, right: 473 })).toBeCloseTo(460 / 473, 9);
    // Vùng 3D không bắt đầu từ mép trái cửa sổ thì tính theo mép của chính nó.
    expect(getPanelInset({ left: 112, right: 560 }, { left: 100, right: 1100 })).toBeCloseTo(0.46, 9);
  });

  it("cửa sổ hẹp tới mức bảng phủ kín bề ngang thì không còn chỗ cho cận cảnh", () => {
    for (const width of [320, 390, 472]) expect(getPanelInset(getPanel(width), { left: 0, right: width })).toBeNull();
  });
});
