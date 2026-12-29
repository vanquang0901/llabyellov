import { Vector3 } from "three";
import { BALL_OF_FOOT_HEIGHT, SIDES, type BoneName, type Side } from "@/features/player/skeleton";
import type { VfxActor } from "./events";

export type BodyPart = "chest" | "hip" | "knee" | "hand";

/** Vị trí luôn nằm trên mặt sàn (y = 0), hướng là vector đơn vị nằm ngang, tốc độ tính bằng m/s. */
export type FootstepEvent = {
  kind: "footstep";
  foot: Side;
  position: Vector3;
  direction: Vector3;
  speed: number;
  /** Phần vận tốc hướng sang bên hông: 0 là chạy thẳng, 1 là lướt ngang. */
  lateral: number;
};
export type StopEvent = { kind: "stop"; position: Vector3; direction: Vector3; speed: number };
export type TakeoffEvent = { kind: "takeoff"; position: Vector3; speed: number };
export type LandEvent = { kind: "land"; position: Vector3; speed: number };
/** Chân đạp sàn để lao người ra, phát trước khi thân chạm sàn. */
export type DiveEvent = { kind: "dive"; position: Vector3; direction: Vector3; speed: number };
export type BodyImpactEvent = { kind: "bodyImpact"; part: BodyPart; position: Vector3; speed: number };
export type SlideEvent = { kind: "slide"; part: BodyPart | "foot"; position: Vector3; direction: Vector3; speed: number };
export type MotionEvent = FootstepEvent | StopEvent | TakeoffEvent | LandEvent | DiveEvent | BodyImpactEvent | SlideEvent;

export type HandState = { readonly position: Vector3; readonly velocity: Vector3; readonly speed: number };

type Bones = VfxActor["bones"];
/** Khớp xuống dưới `touch` là chạm sàn, lên quá `release` mới tính là rời sàn. */
type Zone = { touch: number; release: number };

/** Khớp ngón chân cao đúng BALL_OF_FOOT_HEIGHT khi chân đặt trên sàn; bước thấp nhất nhấc 0,06 m. */
const FOOT_ZONE: Zone = { touch: BALL_OF_FOOT_HEIGHT + 0.012, release: BALL_OF_FOOT_HEIGHT + 0.035 };
/** Đo từ các clip: nằm sấp thì ngực cao 0,19 và chậu 0,14; ngồi bệt thì chậu 0,17; quỳ thì gối 0,06. */
const BODY_ZONES: Record<BodyPart, Zone> = {
  chest: { touch: 0.26, release: 0.34 },
  hip: { touch: 0.2, release: 0.28 },
  // Khi lao người, gối quệt sàn rồi nảy tới 0,18 trước khi nằm hẳn: vẫn là một lần chạm.
  knee: { touch: 0.085, release: 0.2 },
  hand: { touch: 0.1, release: 0.14 },
};

const MAX_DELTA = 0.1;
/**
 * Không ai chạy nhanh hơn `speed` (m/s); `slack` (mét) bù cho lúc hai clip nối nhau chưa khớp.
 * Vượt quá là bị đặt sang chỗ khác, kể cả khi `teleports` không báo.
 */
const RELOCATION = { speed: 12, slack: 0.3 };
/** Chuyển động trong clip chậm dần trước khi chạm sàn, nên lấy tốc độ rơi lớn nhất vừa qua. */
const FALL_MEMORY = 0.2;
/** Gối đổi hướng gập có thể lật hẳn trong một khung hình, nhanh hơn mọi cú rơi thật. */
const MAX_FALL = 3.5;
const MIN_IMPACT_SPEED = 0.5;
const GRAVITY = 9.81;

/** Chạy cũng có lúc hai chân cùng rời sàn, nhưng chậu chỉ nhấp nhô dưới 0,8 m/s; cú nhảy thấp nhất là 2,2 m/s. */
const TAKEOFF = { clearance: 0.04, rise: 1.1 };
const AIRBORNE_CLEARANCE = 0.2;
/** Chân thứ hai chạm sàn ngay sau chân đầu vẫn thuộc cùng một cú tiếp đất. */
const LANDING_TIME = 0.3;

/**
 * Lao người là lúc lưng đã ngả hẳn (`lean`, 1 là đứng thẳng) mà chậu còn trên cao và vẫn đang lao đi.
 * Chạy và lướt ngang lưng chỉ ngả tới 0,91; lưng thẳng lại quá `upright` mới tính lần sau.
 */
const DIVE = { lean: 0.6, upright: 0.75, minSpeed: 1.5, minHeight: 0.3 };

/** Cứ trượt thêm một quãng này lại có một sự kiện trượt, mét. */
export const SLIDE_STEP = 0.2;
/** Nhanh hơn `max` là tư thế đổi đột ngột giữa hai clip, không phải kéo lê. */
const SLIDE_SPEED = { min: 0.5, max: 6 };
/**
 * Phanh gấp là lúc vận tốc tức thời tụt hẳn so với vận tốc trung bình vừa qua. Khoảnh khắc đó
 * có thể ngắn hơn một khung hình 30 Hz nên phải dò theo từng bước `step` giây.
 */
const BRAKE = { step: 1 / 240, fast: 0.03, slow: 0.16, loss: 0.75, rearm: 0.3, minSpeed: 2 };

/** Một khớp xương cùng vận tốc của nó. */
function createProbe(bone: BoneName) {
  const probe = {
    position: new Vector3(),
    velocity: new Vector3(),
    get speed() {
      return probe.velocity.length();
    },
    /** Tốc độ rơi lớn nhất vừa qua, m/s. */
    fall: 0,
    seat(bones: Bones) {
      probe.position.copy(bones[bone]);
      probe.velocity.set(0, 0, 0);
      probe.fall = 0;
    },
    move(bones: Bones, delta: number) {
      probe.velocity.subVectors(bones[bone], probe.position).divideScalar(delta);
      probe.position.copy(bones[bone]);
      probe.fall = Math.min(MAX_FALL, Math.max(probe.fall * Math.exp(-delta / FALL_MEMORY), -probe.velocity.y));
    },
  };
  return probe;
}

/** Bộ phận có thể chạm sàn: biết lúc vừa chạm và quãng đường kéo lê khi đang chạm. */
function createContact(part: BodyPart | "foot", bone: BoneName, { touch, release }: Zone) {
  const probe = createProbe(bone);
  const slide: SlideEvent = { kind: "slide", part, position: new Vector3(), direction: new Vector3(), speed: 0 };
  let dragged = 0;
  const contact = {
    probe,
    isDown: false,
    /** Chỉ đúng ở khung hình vừa chạm sàn. */
    isTouching: false,
    seat(bones: Bones) {
      probe.seat(bones);
      contact.isDown = probe.position.y < release;
      contact.isTouching = false;
      dragged = 0;
    },
    update(bones: Bones, delta: number) {
      probe.move(bones, delta);
      const wasDown = contact.isDown;
      contact.isDown = probe.position.y < (wasDown ? release : touch);
      contact.isTouching = contact.isDown && !wasDown;
    },
    /** Chỉ tính khi khớp bị thân kéo theo, không tính lúc chạy tại chỗ hoặc co chân về. */
    drag(bodyVelocity: Vector3, delta: number): SlideEvent | null {
      const { x, z } = probe.velocity;
      const speed = Math.hypot(x, z);
      if (!contact.isDown || contact.isTouching) dragged = 0;
      else if (probe.position.y < touch && speed > SLIDE_SPEED.min && speed < SLIDE_SPEED.max && probe.velocity.dot(bodyVelocity) > 0) {
        dragged += speed * delta;
      }
      if (dragged < SLIDE_STEP) return null;
      dragged %= SLIDE_STEP;
      slide.position.copy(probe.position).setY(0);
      slide.direction.set(x / speed, 0, z / speed);
      slide.speed = speed;
      return slide;
    },
  };
  return contact;
}

const isDown = ({ contact }: { contact: { isDown: boolean } }) => contact.isDown;

const BODY: [BodyPart, BoneName][] = [
  ["chest", "chest"], ["hip", "hips"],
  ["knee", "leftLowerLeg"], ["knee", "rightLowerLeg"],
  ["hand", "leftHand"], ["hand", "rightHand"],
];

/**
 * Đọc xương đang hiển thị của một nhân vật rồi suy ra lúc chân, thân chạm sàn.
 * Không cần sửa clip nào, và vẫn đúng khi các dáng chạy đang được trộn.
 *
 * Mảng và các sự kiện trả về được dùng lại: chỉ đọc trước lần `update` kế tiếp.
 */
export function createMotionSensor() {
  const feet = SIDES.map((side) => ({
    contact: createContact("foot", `${side}Toes`, FOOT_ZONE),
    footstep: { kind: "footstep", foot: side, position: new Vector3(), direction: new Vector3(), speed: 0, lateral: 0 } as FootstepEvent,
  }));
  const body = BODY.map(([part, bone]) => ({
    contact: createContact(part, bone, BODY_ZONES[part]),
    impact: { kind: "bodyImpact", part, position: new Vector3(), speed: 0 } as BodyImpactEvent,
  }));
  const contacts = [...feet, ...body].map(({ contact }) => contact);
  const [left, right] = feet.map(({ contact }) => contact.probe.position);
  const hip = body[1].contact;
  const hips = hip.probe;
  /** Lấy ở gốc các ngón, sát giữa lòng bàn tay nơi chạm bóng. */
  const hands: Record<Side, ReturnType<typeof createProbe>> = { left: createProbe("leftFingers"), right: createProbe("rightFingers") };

  const takeoff: TakeoffEvent = { kind: "takeoff", position: new Vector3(), speed: 0 };
  const land: LandEvent = { kind: "land", position: new Vector3(), speed: 0 };
  const dive: DiveEvent = { kind: "dive", position: new Vector3(), direction: new Vector3(), speed: 0 };
  const stop: StopEvent = { kind: "stop", position: new Vector3(), direction: new Vector3(), speed: 0 };
  const events: MotionEvent[] = [];

  /** Vận tốc ngang trung bình trong khoảng dài hơn, là đà mà cú phanh phải dập tắt. */
  const momentum = new Vector3();
  const scratch = new Vector3();
  let teleports: number | null = null;
  let isBraking = false;
  let isDiving = false;
  let sinceLanding = Infinity;
  /** Độ cao chậu lớn nhất kể từ lúc rời sàn. */
  let apex = 0;
  let isTakeoffPending = false;

  const sensor = {
    /** Vị trí, vận tốc và tốc độ từng bàn tay. */
    hands: hands as Record<Side, HandState>,
    /** Vận tốc ngang của thân người, m/s. */
    bodyVelocity: new Vector3(),
    bodySpeed: 0,
    /** Đang nhảy. Pha bay ngắn giữa hai bước chạy không tính. */
    isAirborne: false,
    /** Ngực, chậu, gối hoặc tay đang chạm sàn. */
    isOnFloor: false,
    /** Vừa bị dời chỗ ở khung hình này: quãng đường và vận tốc trước đó không còn ý nghĩa. */
    isRelocated: false,
    update(actor: VfxActor, delta: number): readonly MotionEvent[] {
      events.length = 0;
      sensor.isRelocated = actor.teleports !== teleports || delta > MAX_DELTA || isOutOfReach(actor.bones, delta);
      if (sensor.isRelocated) {
        seat(actor.bones);
        // Quay chậm có những khung hình thời gian đứng yên: lúc đó xương còn ở chỗ cũ, tới khung hình sau mới dời.
        if (delta > 0) teleports = actor.teleports;
      } else if (delta > 0) {
        for (const contact of contacts) contact.update(actor.bones, delta);
        hands.left.move(actor.bones, delta);
        hands.right.move(actor.bones, delta);
        sensor.isOnFloor = body.some(isDown);
        senseJump(delta);
        const steps = Math.ceil(delta / BRAKE.step);
        for (let i = 0; i < steps; i++) {
          trackSpeed(delta / steps);
          senseBrake();
        }
        senseDive(actor.bones);
        senseContacts(actor.bones, delta);
      }
      return events;
    },
    reset() {
      teleports = null;
      events.length = 0;
    },
  };

  const isOutOfReach = ({ hips: { x, z } }: Bones, delta: number) =>
    Math.hypot(x - hips.position.x, z - hips.position.z) > RELOCATION.speed * delta + RELOCATION.slack;

  /** Nhận tư thế mới làm mốc mà không phát sự kiện nào. */
  function seat(bones: Bones) {
    for (const contact of contacts) contact.seat(bones);
    hands.left.seat(bones);
    hands.right.seat(bones);
    sensor.isOnFloor = body.some(isDown);
    sensor.isAirborne = contacts.every(({ probe }) => probe.position.y > AIRBORNE_CLEARANCE);
    sensor.bodyVelocity.set(0, 0, 0);
    sensor.bodySpeed = 0;
    momentum.set(0, 0, 0);
    isBraking = false;
    // Hiện ra khi đã nằm sẵn thì không phải vừa lao người.
    isDiving = getUprightness(bones) < DIVE.upright;
    isTakeoffPending = false;
    sinceLanding = Infinity;
    apex = hips.position.y;
  }

  function trackSpeed(delta: number) {
    const { bodyVelocity } = sensor;
    scratch.copy(hips.velocity).setY(0);
    bodyVelocity.lerp(scratch, 1 - Math.exp(-delta / BRAKE.fast));
    momentum.lerp(scratch, 1 - Math.exp(-delta / BRAKE.slow));
    sensor.bodySpeed = bodyVelocity.length();
  }

  function senseJump(delta: number) {
    sinceLanding += delta;
    const height = hips.position.y;
    if (sensor.isAirborne) {
      apex = Math.max(apex, height);
      // Khung hình rời sàn còn lẫn đoạn duỗi chân nên thường chậm hơn vận tốc bay thật ở khung kế tiếp. Nhưng tư thế
      // đánh bắt đầu trộn vào đúng lúc đó thì chậu bị hạ xuống, gần như đứng yên: lấy số lớn hơn trong hai khung.
      if (isTakeoffPending) {
        isTakeoffPending = false;
        takeoff.speed = Math.max(takeoff.speed, hips.velocity.y + GRAVITY * delta);
        events.push(takeoff);
      }
      const isLanding = feet.some(isDown);
      if (!isLanding && !sensor.isOnFloor) return;
      sensor.isAirborne = false;
      // Ngã người xuống sàn thì đã có va chạm thân, không phải cú tiếp đất bằng chân.
      if (!isLanding) return;
      sinceLanding = 0;
      land.position.lerpVectors(left, right, 0.5).setY(0);
      // Suy ra từ độ cao đã rơi nên không phụ thuộc khung hình chạm sàn dài hay ngắn.
      land.speed = Math.sqrt(2 * GRAVITY * (apex - height));
      events.push(land);
    } else if (
      !sensor.isOnFloor && hips.velocity.y > TAKEOFF.rise && Math.min(left.y, right.y) > BALL_OF_FOOT_HEIGHT + TAKEOFF.clearance
    ) {
      sensor.isAirborne = true;
      isTakeoffPending = true;
      apex = height;
      takeoff.speed = hips.velocity.y;
      takeoff.position.lerpVectors(left, right, 0.5).setY(0);
    }
  }

  /** 1 là lưng thẳng đứng, 0 là nằm ngang. */
  function getUprightness({ hips, chest }: Bones) {
    return (chest.y - hips.y) / Math.max(1e-6, hips.distanceTo(chest));
  }

  function senseDive(bones: Bones) {
    const uprightness = getUprightness(bones);
    if (uprightness > DIVE.upright) isDiving = false;
    const { bodyVelocity, bodySpeed } = sensor;
    if (isDiving || sensor.isAirborne || uprightness > DIVE.lean || bodySpeed < DIVE.minSpeed || hips.position.y < DIVE.minHeight) return;
    isDiving = true;
    // Chân còn thấp hơn là chân đang đạp sàn.
    dive.position.copy(left.y < right.y ? left : right).setY(0);
    dive.direction.copy(bodyVelocity).divideScalar(bodySpeed);
    dive.speed = bodySpeed;
    events.push(dive);
  }

  function senseContacts(bones: Bones, delta: number) {
    if (sensor.isAirborne) return;
    // Đang nằm hoặc ngồi thì chân chạm sàn không phải là bước đi.
    for (const { contact, footstep } of feet) {
      if (contact.isTouching && !hip.isDown && sinceLanding > LANDING_TIME) {
        const { bodyVelocity, bodySpeed } = sensor;
        footstep.position.copy(contact.probe.position).setY(0);
        footstep.speed = bodySpeed;
        footstep.direction.copy(bodyVelocity).normalize();
        const hipLine = scratch.subVectors(bones.leftUpperLeg, bones.rightUpperLeg).setY(0).normalize();
        footstep.lateral = Math.abs(hipLine.dot(footstep.direction));
        events.push(footstep);
      }
    }
    for (const { contact: { probe, isTouching }, impact } of body) {
      if (!isTouching || probe.fall < MIN_IMPACT_SPEED) continue;
      impact.position.copy(probe.position).setY(0);
      impact.speed = probe.fall;
      events.push(impact);
    }
    for (const contact of contacts) {
      const slide = contact.drag(sensor.bodyVelocity, delta);
      if (slide) events.push(slide);
    }
  }

  function senseBrake() {
    const speed = momentum.length();
    const loss = speed > 0 ? scratch.subVectors(momentum, sensor.bodyVelocity).dot(momentum) / speed : 0;
    if (loss < BRAKE.rearm) isBraking = false;
    if (isBraking || loss < BRAKE.loss || speed < BRAKE.minSpeed) return;
    if (sensor.isAirborne || sensor.isOnFloor || sinceLanding < LANDING_TIME) return;
    // Lực phanh dồn vào chân đang trụ nằm xa nhất về phía trước.
    let ahead = -Infinity;
    for (const { contact: { isDown, probe: { position } } } of feet) {
      if (!isDown || position.dot(momentum) <= ahead) continue;
      ahead = position.dot(momentum);
      stop.position.copy(position).setY(0);
    }
    if (ahead === -Infinity) return;
    isBraking = true;
    stop.direction.copy(momentum).divideScalar(speed);
    stop.speed = speed;
    events.push(stop);
  }

  return sensor;
}

export type MotionSensor = ReturnType<typeof createMotionSensor>;
