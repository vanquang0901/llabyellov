import { Quaternion, Vector3 } from "three";
import { COURT, NET } from "@/features/arena/dimensions";
import { BALL_CONFIG, getDragFactor, type BallConfig } from "./ball-config";
import { floorCollider, type Collider, type Surface } from "./colliders";

export type BallState =
  | "idle"
  | "held"
  | "tossed"
  | "flying"
  | "spinning"
  | "rolling"
  | "bouncing"
  | "netContact"
  | "playerContact"
  | "outOfBounds"
  | "deadBall";

export type BallContact = {
  surface: Surface;
  point: Vector3;
  /** Tốc độ của bóng ngay trước khi chạm. */
  speed: number;
  /** Chỉ có khi chạm sàn. */
  inBounds?: boolean;
  /** Chạm sàn lần đầu kể từ cú đánh gần nhất. */
  isLanding?: boolean;
};

export type Launch = {
  position: Vector3;
  velocity: Vector3;
  spin?: Vector3;
  /** 0 là bay thường, 1 là lắc hết biên độ `floatAcceleration`. */
  float?: number;
  toss?: boolean;
};

export type BallBody = { position: Vector3; velocity: Vector3; spin: Vector3; float: number; floatTime: number };

/** Bước vật lý cố định, nên kết quả giống nhau ở mọi tốc độ khung hình. */
export const FIXED_STEP = 1 / 240;

/** Quả bóng rỗng: mô-men quán tính I = 2/3·m·r². */
const INERTIA = 2 / 3;
const NET_THICKNESS = 0.01;
/** Lưới là lò xo có giảm chấn: bóng lún vào rồi rơi xuống, không bật như tường. */
const NET_FREQUENCY = 26;
const NET_DAMPING = 0.6;
/**
 * Bán kính vệt bóng in trên sàn, mét. Quả bóng bị ép xuống sàn để lại một vệt tròn rộng chừng hai phần ba thân bóng;
 * trọng tài xét trong hay ngoài theo vệt đó chứ không theo tâm bóng.
 */
export const BALL_MARK_RADIUS = 0.07;
const REST_SPEED = 0.2;
const STICK_DISTANCE = 0.004;

const normal = new Vector3();
const slip = new Vector3();
const surfaceVelocity = new Vector3();
const scratch = new Vector3();
const spinStep = new Quaternion();

/**
 * Khoảng hở giữa mép vệt bóng và mép ngoài của vạch sân, mét. Dương là vệt nằm hẳn ngoài sân và cách vạch chừng đó;
 * âm là vệt còn đè lên sân chừng đó (rơi sâu trong sân thì âm nhiều). Vạch là một phần của sân.
 */
export function getLineGap({ x, z }: { x: number; z: number }) {
  const [deep, wide] = [Math.abs(x) - COURT.length / 2, Math.abs(z) - COURT.width / 2];
  // Ngoài góc sân thì tính tới đúng cái góc, không phải tới hai đường kéo dài.
  const outside = Math.hypot(Math.max(deep, 0), Math.max(wide, 0));
  return (outside > 0 ? outside : Math.max(deep, wide)) - BALL_MARK_RADIUS;
}

/** Vệt bóng còn chạm vạch, dù chỉ sượt mép ngoài, là bóng trong sân. */
export function isInBounds(point: { x: number; z: number }) {
  return getLineGap(point) <= 0;
}

/** Gia tốc khi bay: trọng lực, lực cản, Magnus và dao động của bóng float. */
export function getAirAcceleration(body: BallBody, config: BallConfig, out: Vector3) {
  const { velocity, spin } = body;
  const speed = velocity.length();
  out.copy(velocity).multiplyScalar(-getDragFactor(config) * speed - config.linearDrag);
  out.y -= config.gravity * config.gravityScale;

  scratch.crossVectors(spin, velocity).multiplyScalar(config.magnusCoefficient);
  out.add(scratch.clampLength(0, config.maxMagnusAcceleration));

  if (body.float > 0 && speed > 1) {
    // Hai sóng lệch tần số: đổi hướng nhẹ nhưng luôn lặp lại được và có giới hạn.
    const phase = body.floatTime * config.floatFrequency * Math.PI * 2;
    const strength = body.float * config.floatAcceleration * Math.min(1, speed / 12);
    scratch.set(-velocity.z, 0, velocity.x).normalize();
    out.addScaledVector(scratch, strength * (0.7 * Math.sin(phase) + 0.3 * Math.sin(phase * 1.9 + 1)));
    out.y += strength * 0.35 * Math.sin(phase * 1.3 + 0.6);
  }
  return out;
}

export class BallSimulation {
  readonly position = new Vector3(0, BALL_CONFIG.radius, 0);
  readonly velocity = new Vector3();
  readonly spin = new Vector3();
  readonly orientation = new Quaternion();
  float = 0;
  floatTime = 0;
  state: BallState = "idle";
  /** Vật cản chuyển động (cơ thể người chơi), cập nhật từ bên ngoài. */
  bodies: Collider[] = [];
  onContact: ((contact: BallContact) => void) | null = null;

  /** Độ lún của lưới tại điểm bóng tỳ vào, dùng để uốn mesh lưới. */
  readonly netDent = { x: 0, y: 0, z: 0 };

  private readonly previous = new Vector3().copy(this.position);
  private readonly previousOrientation = new Quaternion();
  private readonly acceleration = new Vector3();
  private readonly nextPosition = new Vector3();
  private readonly nextVelocity = new Vector3();
  private support: Collider | null = null;
  private netSide = 1;
  private isTouchingNet = false;
  private landed = false;
  private isSleeping = true;
  private contactTimer = 0;

  constructor(
    readonly config: BallConfig,
    private readonly colliders: Collider[],
    private readonly getNetHeight: () => number,
  ) {}

  /** Đã chạm sàn kể từ cú đánh gần nhất, tức là bóng chết theo luật. */
  get hasLanded() {
    return this.landed;
  }

  /** Giữ bóng trong tay: vị trí do nhân vật quyết định, vật lý tạm dừng. */
  hold(position: Vector3) {
    if (this.state !== "held") {
      this.reset(position);
      this.state = "held";
    }
    this.position.copy(position);
  }

  /** Đặt bóng nằm yên tại chỗ. */
  place(position: Vector3) {
    this.reset(position);
    this.state = "idle";
    this.isSleeping = true;
  }

  launch({ position, velocity, spin, float = 0, toss = false }: Launch) {
    const orientation = this.orientation.clone();
    this.reset(position);
    this.orientation.copy(orientation);
    this.previousOrientation.copy(orientation);
    this.velocity.copy(velocity).clampLength(0, this.config.maxSpeed);
    if (spin) this.spin.copy(spin).clampLength(0, this.config.maxAngularVelocity);
    this.float = float;
    this.isSleeping = false;
    this.state = toss ? "tossed" : this.getAirState();
  }

  /** Bản sao để đoán đường bóng sắp tới, bỏ qua cơ thể người chơi. */
  fork() {
    const copy = new BallSimulation(this.config, this.colliders, this.getNetHeight);
    copy.position.copy(this.position);
    copy.velocity.copy(this.velocity);
    copy.spin.copy(this.spin);
    copy.float = this.float;
    copy.floatTime = this.floatTime;
    copy.state = this.state;
    copy.support = this.support;
    copy.netSide = this.netSide;
    copy.isTouchingNet = this.isTouchingNet;
    copy.landed = this.landed;
    copy.isSleeping = this.isSleeping;
    return copy;
  }

  private reset(position: Vector3) {
    this.position.copy(position);
    this.previous.copy(position);
    this.previousOrientation.copy(this.orientation);
    this.velocity.set(0, 0, 0);
    this.spin.set(0, 0, 0);
    this.float = 0;
    this.floatTime = 0;
    this.support = null;
    this.landed = false;
    this.isSleeping = false;
    this.contactTimer = 0;
    this.netSide = Math.sign(position.x) || 1;
    this.isTouchingNet = false;
    this.netDent.x = 0;
  }

  /** Vị trí nội suy giữa hai bước vật lý để hình không rung. */
  interpolate(alpha: number, position: Vector3, orientation: Quaternion) {
    position.lerpVectors(this.previous, this.position, alpha);
    orientation.slerpQuaternions(this.previousOrientation, this.orientation, alpha);
  }

  step(dt = FIXED_STEP) {
    this.previous.copy(this.position);
    this.previousOrientation.copy(this.orientation);
    if (this.state === "held") return;
    if (this.isSleeping) {
      if (!this.bodies.some((body) => this.isTouching(body))) return;
      this.isSleeping = false;
    }

    // Mỗi bước con đi tối đa 0,4 bán kính nên bóng không thể xuyên qua vật mỏng.
    const travel = this.velocity.length() * dt;
    const substeps = Math.max(1, Math.ceil(travel / (this.config.radius * 0.4)));
    for (let i = 0; i < substeps; i++) this.substep(dt / substeps);

    this.integrateOrientation(dt);
    this.updateState(dt);
  }

  private isTouching(collider: Collider) {
    return collider.distance(this.position, normal) < this.config.radius;
  }

  private substep(dt: number) {
    if (this.support) this.applyGroundFriction(this.support, dt);
    this.spin.multiplyScalar(Math.exp(-this.config.angularDrag * dt));
    if (this.float > 0) this.floatTime += dt;

    let remaining = dt;
    for (let i = 0; i < 4 && remaining > 1e-7; i++) {
      this.predict(remaining);
      const hit = this.findFirstHit();
      if (!hit) {
        this.position.copy(this.nextPosition);
        this.velocity.copy(this.nextVelocity);
        break;
      }
      this.position.lerp(this.nextPosition, hit.fraction);
      this.velocity.lerp(this.nextVelocity, hit.fraction);
      remaining *= 1 - hit.fraction;
      this.resolveHit(hit.collider);
    }

    if (this.support) {
      const gap = this.support.distance(this.position, normal) - this.config.radius;
      if (gap > STICK_DISTANCE || normal.y < 0.7) this.support = null;
    }
  }

  private predict(dt: number) {
    const { acceleration, velocity } = this;
    getAirAcceleration(this, this.config, acceleration);
    this.addNetForce(acceleration, dt);
    if (this.support) acceleration.y = 0;
    this.nextPosition.copy(this.position).addScaledVector(velocity, dt).addScaledVector(acceleration, 0.5 * dt * dt);
    this.nextVelocity.copy(velocity).addScaledVector(acceleration, dt).clampLength(0, this.config.maxSpeed);
  }

  private findFirstHit() {
    const { radius } = this.config;
    let first: { collider: Collider; fraction: number } | null = null;
    const visit = (collider: Collider) => {
      if (collider === this.support) return;
      const after = collider.distance(this.nextPosition, normal) - radius;
      if (after >= 0) return;
      const approach = this.getSurfaceVelocity(collider).sub(this.nextVelocity).dot(normal);
      if (approach <= 0) return;
      const before = collider.distance(this.position, normal) - radius;
      const fraction = before <= 0 ? 0 : before / (before - after);
      if (!first || fraction < first.fraction) first = { collider, fraction };
    };
    visit(floorCollider);
    this.colliders.forEach(visit);
    this.bodies.forEach(visit);
    return first as { collider: Collider; fraction: number } | null;
  }

  private getSurfaceVelocity(collider: Collider) {
    if (collider.velocityAt) return collider.velocityAt(this.position, surfaceVelocity);
    return surfaceVelocity.set(0, 0, 0);
  }

  /** Va chạm: đảo thành phần pháp tuyến theo hệ số đàn hồi, ma sát đổi trượt thành xoay. */
  private resolveHit(collider: Collider) {
    const { config, velocity, spin } = this;
    const isPlayer = collider.surface === "player";
    const restitution = collider.restitution ?? (isPlayer ? config.bodyRestitution : config.groundRestitution);
    const friction = collider.friction ?? (isPlayer ? config.bodyFriction : config.groundFriction);
    const speed = velocity.length();

    const gap = collider.distance(this.position, normal) - config.radius;
    if (gap < 0) this.position.addScaledVector(normal, -gap);

    velocity.sub(this.getSurfaceVelocity(collider));
    const impact = -velocity.dot(normal);
    const isResting = impact * restitution < REST_SPEED && normal.y > 0.7;
    const normalImpulse = impact * (1 + (isResting ? 0 : restitution));
    velocity.addScaledVector(normal, normalImpulse);

    // Vận tốc trượt tại điểm chạm = vận tốc tiếp tuyến + phần do xoay.
    slip.copy(velocity).addScaledVector(normal, -velocity.dot(normal));
    slip.addScaledVector(scratch.crossVectors(spin, normal), -config.radius);
    const slipSpeed = slip.length();
    if (slipSpeed > 1e-6) {
      slip.divideScalar(slipSpeed);
      const impulse = Math.min(friction * normalImpulse, slipSpeed / (1 + 1 / INERTIA));
      velocity.addScaledVector(slip, -impulse);
      spin.addScaledVector(scratch.crossVectors(normal, slip), impulse / (INERTIA * config.radius));
    }
    velocity.add(surfaceVelocity);

    if (isResting && !collider.velocityAt) this.support = collider;
    this.float = 0;
    this.reportHit(collider.surface, speed);
  }

  private reportHit(surface: Surface, speed: number) {
    const contact: BallContact = {
      surface,
      point: this.position.clone().addScaledVector(normal, -this.config.radius),
      speed,
    };
    if (surface === "floor") {
      contact.inBounds = isInBounds(this.position);
      contact.isLanding = !this.landed;
      if (contact.isLanding && !contact.inBounds) this.state = "outOfBounds";
      else if (this.state !== "outOfBounds") this.state = "bouncing";
      this.landed = true;
    } else if (surface === "player") {
      this.landed = false;
      this.state = "playerContact";
      this.contactTimer = 0.15;
    }
    this.onContact?.(contact);
  }

  private applyGroundFriction(support: Collider, dt: number) {
    const { config, velocity, spin } = this;
    const gravity = config.gravity * config.gravityScale;
    support.distance(this.position, normal);

    slip.copy(velocity).addScaledVector(normal, -velocity.dot(normal));
    slip.addScaledVector(scratch.crossVectors(spin, normal), -config.radius);
    const slipSpeed = slip.length();
    if (slipSpeed > 1e-5) {
      slip.divideScalar(slipSpeed);
      const friction = support.friction ?? config.groundFriction;
      const impulse = Math.min(friction * gravity * dt, slipSpeed / (1 + 1 / INERTIA));
      velocity.addScaledVector(slip, -impulse);
      spin.addScaledVector(scratch.crossVectors(normal, slip), impulse / (INERTIA * config.radius));
    }

    const speed = velocity.length();
    const keep = speed > 0 ? Math.max(0, 1 - (config.rollingFriction * gravity * dt) / speed) : 0;
    velocity.multiplyScalar(keep);
    // Xoay quanh trục đứng tắt dần, phần còn lại giảm cùng tốc độ lăn.
    const pivot = spin.dot(normal);
    spin.addScaledVector(normal, -pivot).multiplyScalar(keep).addScaledVector(normal, pivot * Math.exp(-3 * dt));
  }

  /** Lưới: xác định bóng đang tỳ từ phía nào rồi đẩy lại bằng lực lò xo. */
  private addNetForce(acceleration: Vector3, dt: number) {
    const { position, velocity, config } = this;
    const top = this.getNetHeight();
    const bottom = top - NET.depth;
    const reach = config.radius + NET_THICKNESS;

    let depth = 0;
    if (Math.abs(position.z) < NET.length / 2) {
      const edge = position.y > top ? top : position.y < bottom ? bottom : null;
      if (edge === null) {
        // Đang tỳ vào lưới thì giữ nguyên phía, dù lưới lún sâu hơn cả quả bóng.
        if (!this.isTouchingNet && Math.abs(position.x) > reach) this.netSide = Math.sign(position.x);
        depth = reach - position.x * this.netSide;
        normal.set(this.netSide, 0, 0);
      } else {
        this.netSide = Math.sign(position.x) || this.netSide;
        normal.set(position.x, position.y - edge, 0);
        const distance = normal.length();
        depth = reach - distance;
        if (distance > 1e-6) normal.divideScalar(distance);
      }
    } else {
      this.netSide = Math.sign(position.x) || this.netSide;
    }

    if (depth <= 0) {
      this.isTouchingNet = false;
      this.netDent.x *= Math.exp(-dt * 14);
      return;
    }

    if (!this.isTouchingNet) {
      this.isTouchingNet = true;
      this.float = 0;
      this.onContact?.({ surface: "net", point: position.clone().addScaledVector(normal, -reach), speed: velocity.length() });
    }
    this.state = this.state === "outOfBounds" ? this.state : "netContact";
    this.contactTimer = 0.12;
    this.netDent.x = -this.netSide * Math.max(0, depth - 0.02);
    this.netDent.y = position.y - top;
    this.netDent.z = position.z;

    const push = NET_FREQUENCY ** 2 * depth - 2 * NET_DAMPING * NET_FREQUENCY * velocity.dot(normal);
    if (push > 0) acceleration.addScaledVector(normal, push);
    // Dây lưới giữ bóng lại theo phương dọc lưới.
    scratch.copy(velocity).addScaledVector(normal, -velocity.dot(normal));
    acceleration.addScaledVector(scratch, -3);
    this.spin.multiplyScalar(Math.exp(-6 * dt));
  }

  private integrateOrientation(dt: number) {
    const angle = this.spin.length() * dt;
    if (angle < 1e-7) return;
    spinStep.setFromAxisAngle(scratch.copy(this.spin).normalize(), angle);
    this.orientation.premultiply(spinStep).normalize();
  }

  private getAirState(): BallState {
    return this.spin.length() > 12 ? "spinning" : "flying";
  }

  private updateState(dt: number) {
    const speed = this.velocity.length();
    if (this.support && speed < 0.03 && this.spin.length() * this.config.radius < 0.03) {
      this.velocity.set(0, 0, 0);
      this.spin.set(0, 0, 0);
      this.isSleeping = true;
      this.previous.copy(this.position);
      if (this.state !== "outOfBounds") this.state = "deadBall";
      return;
    }
    this.contactTimer = Math.max(0, this.contactTimer - dt);
    if (this.contactTimer > 0 || this.state === "outOfBounds") return;
    if (this.support) this.state = "rolling";
    else if (this.landed) this.state = "bouncing";
    else if (this.state !== "tossed") this.state = this.getAirState();
  }
}
