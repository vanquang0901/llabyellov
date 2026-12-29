import { Vector3 } from "three";
import { COURT, NET } from "@/features/arena/dimensions";
import type { BallConfig } from "@/features/ball/ball-config";
import type { Launch } from "@/features/ball/ball-simulation";
import { solveLaunchVelocity } from "@/features/ball/ballistics";
import type { ExperimentId } from "./experiment-list";
import { getSpin } from "@/features/gameplay/shot";

type LaunchFactory = (config: BallConfig, netHeight: number) => Launch;

const START = new Vector3(8.6, 2.2, 1.2);
const SPIN = 45;

/** Bốn cú ném cùng vận tốc, chỉ khác độ xoay, để so đường cong với nhau. */
const thrown = (topspin: number, sidespin: number) => (): Launch => {
  const velocity = new Vector3(-12.5, 5.6, 0);
  return { position: START.clone(), velocity, spin: getSpin(velocity, topspin, sidespin) };
};

const aimed = (from: Vector3, getTarget: (netHeight: number) => Vector3, speed: number) => (config: BallConfig, netHeight: number): Launch => {
  const to = getTarget(netHeight);
  return { position: from.clone(), velocity: solveLaunchVelocity(from, to, from.distanceTo(to) / speed, config) };
};

export const LAUNCHES: Record<ExperimentId, LaunchFactory> = {
  drop: () => ({ position: new Vector3(4.5, 2, 1.2), velocity: new Vector3() }),
  flat: thrown(0, 0),
  topspin: thrown(SPIN, 0),
  backspin: thrown(-SPIN, 0),
  sidespin: thrown(0, SPIN),
  float: (config) => {
    const [from, to] = [new Vector3(9.4, 2.6, 1.2), new Vector3(-7.5, config.radius, 0.6)];
    const options = { float: 1 };
    return { position: from, velocity: solveLaunchVelocity(from, to, 1.12, config, options), ...options };
  },
  net: aimed(new Vector3(5, 2, 1.2), (height) => new Vector3(0, height - 0.5, 1.2), 15),
  tape: aimed(new Vector3(5, 2, -1.2), (height) => new Vector3(0, height + 0.075, -1.2), 9),
  post: aimed(new Vector3(5, 1.6, 2.4), () => new Vector3(0, 1.2, COURT.width / 2 + NET.postOffset), 12),
  antenna: aimed(new Vector3(5, 2, 2.6), (height) => new Vector3(0.02, height + 0.4, COURT.width / 2 + 0.04), 12),
  roll: ({ radius }) => ({ position: new Vector3(8.4, radius + 0.001, -2.6), velocity: new Vector3(-4, 0, 0.5) }),
  stand: aimed(new Vector3(6, 2, 2), () => new Vector3(4.6, 2.2, 11.2), 13),
  max: (config, height) => {
    const from = new Vector3(8, 2, 0);
    const direction = new Vector3(0, height - 0.55, 0).sub(from).normalize();
    return { position: from, velocity: direction.multiplyScalar(config.maxSpeed) };
  },
};
