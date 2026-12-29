import { Group, Vector3, type MeshStandardMaterial, type SkinnedMesh } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stubCanvas } from "@/features/arena/test-canvas";
import { AWAY_KIT, DEFAULT_LOOKS, HOME_KIT } from "@/features/player/look";
import type { HitEvent } from "@/features/vfx/events";
import { ActorMotion } from "./actor-motion";
import { createAthleteCast, type Identity } from "./athlete-cast";
import { graphicsSettings } from "./graphics-settings";
import { FACING_NET } from "./placement";

const male = (number: number, change: Partial<Identity> = {}): Identity => ({ look: DEFAULT_LOOKS.male, kit: HOME_KIT, number, ...change });
const TEAM = [male(1), male(2), male(3)];
const getMesh = (root: Group) => root.getObjectByName("Body") as SkinnedMesh;
const countTriangles = (root: Group) => getMesh(root).geometry.getIndex()!.count / 3;

/** Đếm những gì bị huỷ, để biết đổi ngoại hình không bỏ sót texture hay chất liệu nào. */
function watch(root: Group) {
  const material = getMesh(root).material as MeshStandardMaterial;
  const disposed = { material: false, texture: false, geometry: false };
  material.addEventListener("dispose", () => (disposed.material = true));
  material.map!.addEventListener("dispose", () => (disposed.texture = true));
  getMesh(root).geometry.addEventListener("dispose", () => (disposed.geometry = true));
  return disposed;
}

function createCast() {
  const parent = new Group();
  const onChange = vi.fn();
  const cast = createAthleteCast(parent, "sans-serif", onChange);
  return { parent, onChange, cast };
}

/** Đặt mọi người đứng thành hàng rồi cho hiển thị một khung hình. */
function show(cast: ReturnType<typeof createCast>["cast"], eye = new Vector3(0, 2, 0)) {
  cast.views.forEach((view, i) => {
    const motion = new ActorMotion();
    motion.moveTo({ x: 3 + i * 2, z: 0, yaw: FACING_NET });
    motion.update(0, 1 / 240);
    view.update({ motion, placement: motion.placement, time: 0, delta: 1 / 60, lookAt: null, isHolding: false });
  });
  cast.sync(eye);
}

beforeEach(() => {
  stubCanvas();
  vi.stubGlobal("localStorage", { getItem: () => null, setItem() {} });
  graphicsSettings.update({ quality: "high" });
});
afterEach(() => vi.unstubAllGlobals());

describe("dàn vận động viên", () => {
  it("dựng mỗi người một hình, cùng dáng và kiểu tóc thì dùng chung hình học", () => {
    const { parent, cast, onChange } = createCast();
    expect(cast.dress(TEAM)).toBe(true);
    expect(cast.views).toHaveLength(3);
    expect(cast.actors.map(({ index }) => index)).toEqual([0, 1, 2]);
    for (const { root, hitboxes } of cast.views) expect(parent.children).toEqual(expect.arrayContaining([root, hitboxes]));
    expect(new Set(cast.views.map(({ root }) => getMesh(root).geometry)).size).toBe(1);
    expect(onChange).toHaveBeenCalledTimes(1);
    cast.dispose();
  });

  it("đổi ngoại hình một người thì chỉ dựng lại đúng người đó và dọn sạch hình cũ", () => {
    const { parent, cast, onChange } = createCast();
    cast.dress(TEAM);
    show(cast);
    const before = [...cast.views];
    const [first, second] = before.map(({ root }) => watch(root));
    const oldActor = cast.actors[1];
    const children = parent.children.length;

    expect(cast.dress([TEAM[0], male(2, { look: { ...DEFAULT_LOOKS.male, hairColor: "#c9954f" } }), TEAM[2]])).toBe(true);
    expect(cast.views[0]).toBe(before[0]);
    expect(cast.views[2]).toBe(before[2]);
    expect(cast.views[1]).not.toBe(before[1]);
    expect(first).toEqual({ material: false, texture: false, geometry: false });
    // Hình học là của chung nên không bị huỷ theo người vừa bị thay.
    expect(second).toEqual({ material: true, texture: true, geometry: false });
    expect(parent.children).not.toContain(before[1].root);
    expect(parent.children).not.toContain(before[1].hitboxes);
    expect(parent.children).toHaveLength(children);
    // Hiệu ứng nhận xương của hình mới và biết người này vừa bị dời chỗ.
    show(cast);
    expect(cast.actors[1].bones).toBe(cast.views[1].bones);
    expect(cast.actors[1].teleports).toBeGreaterThan(oldActor.teleports);
    expect(onChange).toHaveBeenCalledTimes(2);
    cast.dispose();
  });

  it.each([
    ["số áo", male(9)],
    ["màu áo", male(1, { kit: AWAY_KIT })],
    ["màu quần", male(1, { kit: { ...HOME_KIT, shorts: "#23262e" } })],
    ["kiểu tóc", male(1, { look: { ...DEFAULT_LOOKS.male, hair: "crew" } })],
    ["dáng người", male(1, { look: DEFAULT_LOOKS.female })],
    ["màu da", male(1, { look: { ...DEFAULT_LOOKS.male, skin: "#77492f" } })],
    ["màu giày", male(1, { look: { ...DEFAULT_LOOKS.male, shoes: "#8d4bd1" } })],
  ])("đổi %s là thấy ngay trên hình mới; danh sách y như cũ thì không dựng gì", (_, changed) => {
    const { cast, onChange } = createCast();
    cast.dress(TEAM);
    expect(cast.dress(TEAM.map((identity) => ({ ...identity, look: { ...identity.look }, kit: { ...identity.kit } })))).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(1);
    const before = cast.views[0];
    expect(cast.dress([changed, ...TEAM.slice(1)])).toBe(true);
    expect(cast.views[0]).not.toBe(before);
    expect(cast.views[0].root.name).toBe(`Athlete_${changed.number}`);
    cast.dispose();
  });

  it("bớt người hoặc dọn cả dàn thì không sót texture, chất liệu hay hình học nào", () => {
    const { parent, cast } = createCast();
    cast.dress(TEAM);
    const watched = cast.views.map(({ root }) => watch(root));
    cast.dress(TEAM.slice(0, 1));
    expect(cast.views).toHaveLength(1);
    expect(cast.actors).toHaveLength(1);
    expect(watched.map(({ texture }) => texture)).toEqual([false, true, true]);
    cast.dispose();
    expect(watched).toEqual(Array.from({ length: 3 }, () => ({ material: true, texture: true, geometry: true })));
    expect(parent.children).toHaveLength(0);
  });

  it("hình dựng lại giữ nguyên trạng thái ẩn hiện của hình cũ", () => {
    const { cast } = createCast();
    cast.dress(TEAM);
    cast.views[1].root.visible = false;
    cast.views[2].hitboxes.visible = true;
    cast.dress(TEAM.map((identity) => ({ ...identity, kit: AWAY_KIT })));
    expect(cast.views.map(({ root }) => root.visible)).toEqual([true, false, true]);
    expect(cast.views[2].hitboxes.visible).toBe(true);
    cast.dispose();
  });
});

describe("dàn vận động viên theo cài đặt đồ hoạ", () => {
  it("mức thấp: tắt bóng đổ của người và dùng lưới ít tam giác; về mức cao thì trả lại đủ", () => {
    const { cast, onChange } = createCast();
    cast.dress(TEAM);
    show(cast);
    const near = countTriangles(cast.views[0].root);
    expect(cast.views.every(({ root }) => getMesh(root).castShadow)).toBe(true);
    onChange.mockClear();

    graphicsSettings.update({ quality: "low" });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(cast.views.some(({ root }) => getMesh(root).castShadow)).toBe(false);
    show(cast);
    expect(countTriangles(cast.views[0].root)).toBeLessThan(near / 2.5);
    // Người dựng lại trong lúc đang ở mức thấp cũng không đổ bóng.
    cast.dress([male(5), ...TEAM.slice(1)]);
    expect(getMesh(cast.views[0].root).castShadow).toBe(false);

    graphicsSettings.update({ quality: "high" });
    show(cast);
    expect(cast.views.every(({ root }) => getMesh(root).castShadow)).toBe(true);
    expect(cast.views.map(({ root }) => countTriangles(root))).toEqual([near, near, near]);
    cast.dispose();
  });

  it("mức vừa: người ở gần camera đủ chi tiết, người ở xa dùng lưới nhẹ", () => {
    const { cast } = createCast();
    cast.dress(TEAM);
    graphicsSettings.update({ quality: "medium" });
    show(cast, new Vector3(-9, 0, 0));
    const [close, , far] = cast.views.map(({ root }) => countTriangles(root));
    // Ba người cách camera 12 m, 14 m và 16 m; ngưỡng đổi sang lưới xa là 15 m.
    expect(far).toBeLessThan(close / 2.5);
    show(cast, new Vector3(3, 0, 0));
    expect(cast.views.map(({ root }) => countTriangles(root))).toEqual([close, close, close]);
    cast.dispose();
  });

  it("dọn dàn rồi thì thôi nghe cài đặt đồ hoạ", () => {
    const { cast, onChange } = createCast();
    cast.dress(TEAM);
    cast.dispose();
    onChange.mockClear();
    graphicsSettings.update({ quality: "low" });
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("giật mình khi bóng đập vào", () => {
  const hit = (kind: HitEvent["kind"], speed: number, actor = 1): HitEvent => ({
    kind, actor, point: new Vector3(5, 1, 0), incoming: new Vector3(speed, 0, 0), outgoing: new Vector3(-5, 5, 0), power: 0.5,
  });
  function createSpiedCast() {
    const { cast } = createCast();
    cast.dress(TEAM);
    show(cast);
    return { cast, flinches: cast.views.map((view) => vi.spyOn(view, "flinch")) };
  }

  it("đỡ, cứu và chắn bóng mạnh thì đúng người chạm bóng giật; bóng nhẹ, chuyền hay đập thì không", () => {
    const { cast, flinches } = createSpiedCast();
    cast.flinchOnHit(hit("receive", 18));
    cast.flinchOnHit(hit("dive", 14));
    cast.flinchOnHit(hit("block", 20, 2));
    expect(flinches[1].mock.calls.map(([kind]) => kind)).toEqual(["receive", "receive"]);
    expect(flinches[2].mock.calls.map(([kind]) => kind)).toEqual(["block"]);
    // Bóng bay theo +X thì chỗ bóng bay tới nằm phía -X của điểm chạm.
    expect(flinches[1].mock.calls[0][1].x).toBeLessThan(5);
    for (const event of [hit("receive", 6), hit("block", 8), hit("set", 20), hit("spike", 20), hit("serve", 20), hit("receive", 20, 9)]) cast.flinchOnHit(event);
    expect(flinches.map(({ mock }) => mock.calls.length)).toEqual([0, 2, 1]);
    cast.dispose();
  });

  it("bóng trúng người thì người đứng gần nhất co lại; bóng chậm, người đang ẩn hoặc không ai ở gần thì thôi", () => {
    const { cast, flinches } = createSpiedCast();
    const at = (x: number) => new Vector3(x, 1.2, 0.3);
    cast.flinchOnBody(at(5.2), new Vector3(-9, -2, 0));
    expect(flinches.map(({ mock }) => mock.calls.length)).toEqual([0, 1, 0]);
    expect(flinches[1].mock.calls[0][0]).toBe("body");
    // Bóng bay theo -X nên tới từ phía +X.
    expect(flinches[1].mock.calls[0][1].x).toBeGreaterThan(5.2);
    cast.flinchOnBody(at(5.2), new Vector3(-2, -1, 0));
    cast.flinchOnBody(at(11), new Vector3(-9, 0, 0));
    cast.views[2].root.visible = false;
    cast.flinchOnBody(at(7), new Vector3(-9, 0, 0));
    expect(flinches.map(({ mock }) => mock.calls.length)).toEqual([0, 1, 0]);
    cast.dispose();
  });
});
