import { MathUtils, Vector3 } from "three";
import { isPowerful } from "./contact-effects";
import type { VfxContext } from "./effect-pools";
import type { HitEvent, VfxBall, VfxFrame } from "./events";
import { createSpinArcs } from "./spin-arcs";
import { createTrail } from "./trail";
import { getIntensity } from "./vfx-config";

/** Lệch khỏi quãng đường bay được quá mức này là bóng bị đặt sang chỗ khác, mét. */
const JUMP_DISTANCE = 0.4;
/** Đã chạm sàn thì pha bóng coi như xong: xoáy do sàn miết vào không còn là cú đánh của ai. */
const GROUNDED: VfxBall["state"][] = ["bouncing", "rolling", "outOfBounds", "deadBall"];

/** Những gì bám theo quả bóng đang bay: vệt tốc độ, nét xoáy và luồng khí của bóng float. */
export function createBallTrails({ config, preset, pools }: VfxContext) {
  const { ballTrail, spinLines, floatAir } = config;
  const trail = createTrail(ballTrail, preset, config.ballClearance.trail);
  const arcs = preset.hasSecondary ? createSpinArcs(spinLines) : null;
  const last = new Vector3();
  let lastSpeed = 0;
  let spinLevel = 0;
  let flight = -1;
  /** Cú chạm vừa mở đầu đường bay mới. */
  const contact = new Vector3();
  let isStruck = false;
  let isStruckHard = false;
  let isPowerfulFlight = false;

  const wisp = { style: floatAir.wisp, count: 0, position: new Vector3(), velocity: new Vector3(), isMinor: true };

  const followFlight = (frame: VfxFrame, speed: number) => {
    const { ball, delta } = frame;
    if (ball.flight !== flight) {
      flight = ball.flight;
      isPowerfulFlight = isStruckHard;
      trail.setColor(ballTrail.color, isPowerfulFlight ? ballTrail.powerfulColor : ballTrail.color);
      // Cả dải chung một độ đậm: không cắt thì quãng bóng còn chậm trước cú đập cũng sáng rực theo.
      if (speed > lastSpeed) {
        if (isStruck) trail.restart(contact);
        else trail.cut();
      }
      isStruck = false;
      isStruckHard = false;
    }
    // Bóng vừa bị cản lại thì phần lớn khung hình này vẫn bay ở tốc độ cũ.
    if (ball.isHeld || last.distanceTo(ball.position) > Math.max(speed, lastSpeed) * delta + JUMP_DISTANCE) trail.cut();
    last.copy(ball.position);
    lastSpeed = speed;
    // Bóng float bay êm: vệt chỉ thoáng qua, việc còn lại là của vài sợi khí.
    const full = isPowerfulFlight ? 1 : ballTrail.normalStrength;
    trail.update(frame, ball.isHeld ? null : ball.position, speed, MathUtils.lerp(full, ballTrail.floatStrength, Math.min(1, ball.float)));
  };

  const showSpin = ({ position, spin, float, state, isHeld }: VfxBall, speed: number, delta: number) => {
    if (isHeld) spinLevel = 0;
    const isPlain = isHeld || float > 0 || GROUNDED.includes(state);
    const target = isPlain ? 0 : getIntensity(spinLines.spin, spin.length()) * getIntensity(spinLines.ballSpeed, speed);
    spinLevel = Math.max(target, spinLevel - delta / spinLines.fade);
    arcs?.update(position, spin, spinLevel, delta);
  };

  const stirAir = ({ position, velocity, float, isHeld }: VfxBall, speed: number, delta: number) => {
    if (!preset.hasSecondary || float <= 0 || isHeld || speed <= floatAir.speed[0]) return;
    wisp.count = floatAir.perSecond * getIntensity(floatAir.speed, speed) * float * delta;
    wisp.position.copy(position).addScaledVector(velocity, -floatAir.behind / speed);
    wisp.velocity.copy(velocity).multiplyScalar(floatAir.carry);
    pools.emitDust(wisp);
  };

  return {
    meshes: arcs ? [trail.mesh, arcs.mesh] : [trail.mesh],
    trails: [trail],
    hit(event: HitEvent) {
      contact.copy(event.point);
      isStruck = true;
      isStruckHard = isPowerful(event, config);
    },
    update(frame: VfxFrame) {
      const { ball, delta } = frame;
      const speed = ball.velocity.length();
      followFlight(frame, speed);
      showSpin(ball, speed, delta);
      stirAir(ball, speed, delta);
    },
    clear() {
      isStruck = false;
      isStruckHard = false;
      isPowerfulFlight = false;
      spinLevel = 0;
      trail.clear();
      arcs?.clear();
    },
    dispose() {
      trail.dispose();
      arcs?.dispose();
    },
  };
}
