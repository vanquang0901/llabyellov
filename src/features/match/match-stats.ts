/** Những gì người ngồi trước máy tự tay làm được trong một trận; đồng đội máy đánh hộ thì không tính. */
export type PlayerStats = {
  /** Số lần chạm bóng hợp lệ. */
  touches: number;
  /** Số lần chạm bóng được chấm nhịp hoàn hảo. */
  perfects: number;
  /** Điểm ghi được bằng cú đánh làm bóng chạm sàn đối phương. */
  kills: number;
  /** Điểm ghi trực tiếp từ cú phát. */
  aces: number;
  /** Điểm ghi bằng tay chắn. */
  blocks: number;
  /** Số lần mắc lỗi làm đội mình mất điểm. */
  faults: number;
};

export const STAT_IDS = ["touches", "perfects", "kills", "aces", "blocks", "faults"] as const satisfies readonly (keyof PlayerStats)[];

export const STAT_LABELS: Record<keyof PlayerStats, string> = {
  touches: "Chạm bóng", perfects: "Nhịp hoàn hảo", kills: "Ghi điểm", aces: "Phát ăn điểm", blocks: "Chắn ăn điểm", faults: "Lỗi",
};

export const createStats = (): PlayerStats => ({ touches: 0, perfects: 0, kills: 0, aces: 0, blocks: 0, faults: 0 });
