import { MathUtils } from "three";
import type { BallCue, ClipDef } from "@/features/player/clip-types";
import { getClip } from "@/features/player/clips";
import type { FeedId } from "./feeds";
import { getStation, type Placement } from "@/features/gameplay/placement";

export type Delivery = {
  def: ClipDef;
  station: Placement;
  /** Đối thủ đứng bên kia lưới nên mọi toạ độ sân xoay nửa vòng. */
  isRival: boolean;
};

/** Điểm rơi so với chỗ người chơi đứng, đổi sau mỗi lần để phải di chuyển. */
const SPREAD = [[-0.4, 0.2], [-1.2, 1.6], [0.2, -1.6], [-2.2, 0.4], [1.2, -0.8]] as const;
/**
 * Bóng đập bay tới trong nửa giây, chỉ kịp nghiêng người chứ không kịp chạy. Bóng
 * đi chúi nên muốn ngang tầm tay thì điểm rơi phải ở phía sau lưng; quả rơi ngắn
 * trước mặt là để lao hoặc trượt cứu.
 */
const SPIKE_SPREAD = [[1.2, 0.2], [0.9, 0.7], [-1.8, 0.2], [1.5, -0.6], [1.1, -0.3], [-2.2, -0.5], [1.6, 0.5]] as const;
const SERVES = ["SV04", "SV05", "SV06"] as const;
const SPIKE_LANES = [0, 2.6, 5.4] as const;

/** Người chơi đứng sẵn ở lưới để chắn thì đập dài hơn, để bóng qua lưới ngang tầm bàn tay. */
const SPIKE_DEPTH = { blockerX: 2.5, facingBlocker: 6.6, normal: 4 };

const { clamp } = MathUtils;
const withBall = (id: string, ball: Partial<BallCue>): ClipDef => {
  const def = getClip(id);
  return { ...def, ball: { ...def.ball, ...ball } };
};
const acrossNet = ({ x, z, yaw }: Placement): Placement => ({ x: -x, z: -z, yaw: yaw + Math.PI });

export function planDelivery(id: Exclude<FeedId, "ball">, player: Placement, count: number): Delivery {
  const spread = id === "spike" ? SPIKE_SPREAD : SPREAD;
  const [depth, lane] = spread[count % spread.length];
  const target = (min: number, max: number) => [clamp(player.x + depth, min, max), clamp(player.z + lane, -3.9, 3.9)] as const;

  if (id === "serve") {
    const def = getClip(SERVES[count % SERVES.length]);
    return { def: withBall(def.id, { shot: { ...def.ball?.shot, to: target(4, 8.4) } }), station: acrossNet(getStation(def)), isRival: true };
  }
  if (id === "spike") {
    const def = getClip("O07");
    const minDepth = player.x < SPIKE_DEPTH.blockerX ? SPIKE_DEPTH.facingBlocker : SPIKE_DEPTH.normal;
    const station = getStation(def);
    station.z -= SPIKE_LANES[count % SPIKE_LANES.length];
    // Đường chuyền treo trước cú đập phải dời theo làn của người đập.
    const feed = def.ball?.feed;
    const from = feed && ([feed.from[0], feed.from[1], feed.from[2] - SPIKE_LANES[count % SPIKE_LANES.length]] as const);
    return {
      def: withBall("O07", { feed: feed && from && { ...feed, from }, shot: { to: target(minDepth, 8.6), speed: 18, topspin: 30 } }),
      station: acrossNet(station), isRival: true,
    };
  }
  if (id === "free") {
    return {
      def: withBall("S01", { feed: { from: [7.4, 1, 0.6], time: 1.05 }, shot: { to: target(2.6, 8), apex: 5.6 } }),
      station: { x: -4.4, z: 0, yaw: Math.PI / 2 }, isRival: true,
    };
  }
  const side = player.z < 0 ? -1 : 1;
  return {
    def: withBall("S01", { feed: { from: [6, 1, -0.4 * side], time: 1.1 }, shot: { to: [1.25, 1.5 * side], toHeight: 2.95, apex: 7.8 } }),
    station: { x: 1.4, z: 0.2 * side, yaw: side > 0 ? 0 : Math.PI }, isRival: false,
  };
}
