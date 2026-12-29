import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { COURT, FLOOR, NET, NET_HEIGHTS } from "@/features/arena/dimensions";
import { BALL_CONFIG } from "./ball-config";
import { BallSimulation, FIXED_STEP, type BallContact, BALL_MARK_RADIUS, getLineGap, isInBounds } from "./ball-simulation";
import { flyThrough, solveLaunchVelocity } from "./ballistics";
import { capsule, createArenaColliders } from "./colliders";

const { radius } = BALL_CONFIG;
const vec = (x: number, y: number, z: number) => new Vector3(x, y, z);

function createBall(config = BALL_CONFIG) {
  const getNetHeight = () => NET_HEIGHTS.men;
  const ball = new BallSimulation(config, createArenaColliders(getNetHeight), getNetHeight);
  const contacts: BallContact[] = [];
  ball.onContact = (contact) => contacts.push(contact);
  const run = (seconds: number, visit?: () => void) => {
    for (let i = 0; i < Math.round(seconds / FIXED_STEP); i++) {
      ball.step();
      visit?.();
    }
  };
  return { ball, contacts, run };
}

/** Thả rơi rồi đo độ cao mặt dưới bóng ở lần nảy đầu tiên. */
function measureRebound(height: number, groundRestitution = BALL_CONFIG.groundRestitution) {
  const { ball, contacts, run } = createBall({ ...BALL_CONFIG, groundRestitution });
  ball.launch({ position: vec(4, height + radius, 0), velocity: vec(0, 0, 0) });
  let rebound = 0;
  run(4, () => {
    if (contacts.length === 1) rebound = Math.max(rebound, ball.position.y - radius);
  });
  return rebound;
}

describe("bóng nằm yên", () => {
  it("không tự rung hoặc tự lăn khi không có lực", () => {
    const { ball, run } = createBall();
    ball.place(vec(3, radius, 1));
    run(5);
    expect(ball.position.toArray()).toEqual([3, radius, 1]);
    expect(ball.state).toBe("idle");
  });

  it("dừng hẳn sau khi rơi, không còn rung", () => {
    const { ball, run } = createBall();
    ball.launch({ position: vec(3, 2, 1), velocity: vec(1, 0, 0.4), spin: vec(5, 3, 0) });
    run(30);
    expect(ball.state).toBe("deadBall");
    const rest = ball.position.clone();
    run(2);
    expect(ball.position.distanceTo(rest)).toBe(0);
    expect(ball.position.y).toBeCloseTo(radius, 3);
  });
});

describe("độ nảy", () => {
  it("rơi từ 2 m bật lại gần đúng e²·h và lặp lại được", () => {
    const rebound = measureRebound(2);
    const ideal = BALL_CONFIG.groundRestitution ** 2 * 2;
    expect(rebound).toBeLessThan(ideal);
    expect(rebound).toBeGreaterThan(ideal * 0.93);
    expect(measureRebound(2)).toBe(rebound);
  });

  it("nảy cao hơn khi rơi cao hơn hoặc khi tăng hệ số đàn hồi", () => {
    expect(measureRebound(3)).toBeGreaterThan(measureRebound(2));
    expect(measureRebound(2, 0.7)).toBeGreaterThan(measureRebound(2, 0.55));
    expect(measureRebound(2, 0)).toBeCloseTo(0, 3);
  });

  it("topspin làm bóng lao tới sau khi nảy, backspin làm bóng chậm lại", () => {
    const speedAfterBounce = (spinZ: number) => {
      const { ball, contacts, run } = createBall();
      ball.launch({ position: vec(2, 1.5, 0), velocity: vec(5, 0, 0), spin: vec(0, 0, spinZ) });
      let speed = 0;
      run(1.2, () => {
        if (contacts.length === 1 && speed === 0) speed = ball.velocity.x;
      });
      return speed;
    };
    expect(speedAfterBounce(-70)).toBeGreaterThan(speedAfterBounce(0));
    expect(speedAfterBounce(70)).toBeLessThan(speedAfterBounce(0));
  });
});

describe("không xuyên vật cản ở tốc độ tối đa", () => {
  const { maxSpeed } = BALL_CONFIG;

  it("mặt sàn", () => {
    const { ball, run } = createBall();
    ball.launch({ position: vec(5, 3, 0), velocity: vec(0, -maxSpeed, 0) });
    let lowest = Infinity;
    run(3, () => (lowest = Math.min(lowest, ball.position.y)));
    expect(lowest).toBeGreaterThan(radius - 1e-3);
  });

  it.each([-4, -1.3, 0, 2.7, 4.2])("lưới tại z = %f", (z) => {
    const { ball, contacts, run } = createBall();
    ball.launch({ position: vec(6, 2, z), velocity: vec(-maxSpeed, 0, 0) });
    let deepest = Infinity;
    run(6, () => (deepest = Math.min(deepest, ball.position.x)));
    expect(contacts[0].surface).toBe("net");
    // Lưới được phồng ra nhưng phải đẩy bóng trở lại.
    expect(deepest).toBeGreaterThan(-0.6);
    expect(ball.position.x).toBeGreaterThan(0);
  });

  it("cột, hàng rào và khán đài", () => {
    const { ball, contacts, run } = createBall();
    const postZ = COURT.width / 2 + NET.postOffset;
    ball.launch({ position: vec(5, 1, postZ), velocity: vec(-maxSpeed, 0, 0) });
    run(0.5);
    expect(contacts[0].surface).toBe("post");

    contacts.length = 0;
    ball.launch({ position: vec(6, 0.5, 0), velocity: vec(maxSpeed, 0, 0) });
    run(3, () => expect(ball.position.x).toBeLessThan(FLOOR.length / 2));
    expect(contacts[0].surface).toBe("barrier");

    contacts.length = 0;
    ball.launch({ position: vec(6, 1.6, 0), velocity: vec(maxSpeed, 0, 0) });
    run(0.6);
    expect(contacts[0].surface).toBe("stand");
  });

  it("cơ thể nhân vật", () => {
    const { ball, contacts, run } = createBall();
    ball.bodies = [capsule("player", vec(5, 0.3, 0), vec(5, 1.6, 0), 0.15)];
    ball.launch({ position: vec(1, 1, 0), velocity: vec(maxSpeed, 0, 0) });
    run(0.3);
    expect(contacts[0].surface).toBe("player");
    expect(ball.position.x).toBeLessThan(5);
  });
});

describe("đường bay", () => {
  it("bóng cao hơn mép lưới thì đi qua", () => {
    const { ball, contacts, run } = createBall();
    const from = vec(7, 1.6, 0);
    ball.launch({ position: from, velocity: solveLaunchVelocity(from, vec(-6, radius, 1), 1.4, BALL_CONFIG) });
    run(1.5);
    expect(contacts.map(({ surface }) => surface)).toEqual(["floor"]);
    expect(contacts[0].point.x).toBeCloseTo(-6, 1);
    expect(contacts[0].point.z).toBeCloseTo(1, 1);
    expect(contacts[0].inBounds).toBe(true);
  });

  it("topspin rơi sớm hơn, sidespin lệch ngang", () => {
    const fly = (spin: Vector3) => flyThrough(vec(8, 3, 0), vec(-20, 1, 0), 0.6, BALL_CONFIG, { spin }).position;
    const straight = fly(vec(0, 0, 0));
    expect(fly(vec(0, 0, 40)).y).toBeLessThan(straight.y - 0.3);
    expect(Math.abs(fly(vec(0, 40, 0)).z)).toBeGreaterThan(0.3);
  });

  it("bóng float lệch nhẹ, có giới hạn và lặp lại được", () => {
    const fly = (float: number) => flyThrough(vec(9, 2.6, 0), vec(-16, 3.5, 0), 1, BALL_CONFIG, { float }).position;
    const drift = fly(1).distanceTo(fly(0));
    expect(drift).toBeGreaterThan(0.08);
    expect(drift).toBeLessThan(0.9);
    expect(fly(1).toArray()).toEqual(fly(1).toArray());
  });
});

describe("trong hay ngoài sân", () => {
  const land = (x: number, z: number) => {
    const { ball, contacts, run } = createBall();
    ball.launch({ position: vec(x, 1, z), velocity: vec(0, 0, 0) });
    run(0.6);
    return { inBounds: contacts[0].inBounds, state: ball.state };
  };

  it("bóng chạm vạch biên là trong sân", () => {
    expect(land(COURT.length / 2 + 0.03, 0)).toEqual({ inBounds: true, state: "bouncing" });
    expect(land(0.5, -COURT.width / 2)).toEqual({ inBounds: true, state: "bouncing" });
  });

  it("bóng chạm sàn bên ngoài là ra ngoài", () => {
    expect(land(COURT.length / 2 + 0.12, 0)).toEqual({ inBounds: false, state: "outOfBounds" });
    expect(land(0.5, COURT.width / 2 + 0.2)).toEqual({ inBounds: false, state: "outOfBounds" });
  });

  it("xét theo vệt bóng chứ không theo tâm bóng: tâm đã ra ngoài mà vệt còn sượt mép ngoài của vạch thì vẫn là trong sân", () => {
    const [deep, wide] = [COURT.length / 2, COURT.width / 2];
    // Tâm bóng ra ngoài vạch ít hơn bán kính vệt: vệt còn chạm vạch.
    for (const out of [0.01, 0.04, BALL_MARK_RADIUS - 0.004]) {
      expect(land(deep + out, 1).inBounds).toBe(true);
      expect(land(-deep - out, -2).inBounds).toBe(true);
      expect(land(3, wide + out).inBounds).toBe(true);
      expect(land(-3, -wide - out).inBounds).toBe(true);
    }
    // Ra xa hơn bán kính vệt, dù chỉ vài li: vệt nằm hẳn bên ngoài.
    for (const out of [BALL_MARK_RADIUS + 0.004, 0.1, 0.5]) {
      expect(land(deep + out, 1).inBounds).toBe(false);
      expect(land(3, -wide - out).inBounds).toBe(false);
    }
  });

  it("khoảng hở tới vạch tính từ mép vệt: âm là vệt còn đè lên sân, dương là cách vạch chừng đó; ngoài góc sân thì đo tới đúng cái góc", () => {
    const [deep, wide] = [COURT.length / 2, COURT.width / 2];
    expect(getLineGap({ x: deep + 0.2, z: 0 })).toBeCloseTo(0.2 - BALL_MARK_RADIUS, 6);
    expect(getLineGap({ x: 0, z: -wide - 0.3 })).toBeCloseTo(0.3 - BALL_MARK_RADIUS, 6);
    expect(getLineGap({ x: deep, z: 0 })).toBeCloseTo(-BALL_MARK_RADIUS, 6);
    expect(getLineGap({ x: deep - 1, z: wide - 0.4 })).toBeCloseTo(-0.4 - BALL_MARK_RADIUS, 6);
    // Chéo ra ngoài góc 6 cm mỗi chiều: tâm cách góc 8,5 cm nên vệt 7 cm không còn chạm, dù mỗi chiều đều chưa quá 7 cm.
    expect(getLineGap({ x: deep + 0.06, z: wide + 0.06 })).toBeCloseTo(Math.hypot(0.06, 0.06) - BALL_MARK_RADIUS, 6);
    expect(isInBounds({ x: deep + 0.06, z: wide + 0.06 })).toBe(false);
    expect(isInBounds({ x: deep + 0.04, z: wide + 0.04 })).toBe(true);
  });
});
