/**
 * Kích thước nhà thi đấu, đơn vị mét. Mọi asset đều tính từ file này.
 * Trục X dọc sân (18 m), Z ngang sân (9 m), Y hướng lên. Gốc toạ độ ở giữa sân,
 * lưới nằm trên mặt phẳng x = 0.
 */

export const COURT = {
  length: 18,
  width: 9,
  lineWidth: 0.05,
  /** Khoảng cách từ tâm lưới tới mép ngoài vạch tấn công. */
  attackLine: 3,
  /** Bề rộng vùng tự do màu xanh quanh sân, gấp rưỡi mức tối thiểu 3 m của luật. Hàng rào, khán đài và tường đều lùi theo. */
  freeZone: 4.5,
};

/** Mặt sàn thi đấu gồm cả vùng tự do: 27 × 18 m. */
export const FLOOR = {
  length: COURT.length + COURT.freeZone * 2,
  width: COURT.width + COURT.freeZone * 2,
};

export const NET_HEIGHTS = { men: 2.43, women: 2.24 };
export type NetHeight = keyof typeof NET_HEIGHTS;

export const NET = {
  length: 9.8,
  depth: 1,
  /** Tâm cột lưới cách biên dọc. */
  postOffset: 0.75,
  postHeight: 2.55,
  /** Ăng-ten dài 1.8 m, nhô 0.8 m khỏi mép trên lưới. */
  antennaAbove: 0.8,
};

export const BARRIER = { height: 0.9, thickness: 0.12 };

export const STAND = {
  rows: 9,
  tread: 0.8,
  riser: 0.42,
  /** Lối đi phía trên cùng, sát tường. */
  gallery: 1.5,
  /** Lối đi giữa hàng rào và bậc đầu tiên. */
  walkway: 0.85,
  aisleWidth: 1.2,
  /** Khoảng lùi ở hai đầu, chừa lối từ cửa góc ra sàn. */
  cornerInset: 1.3,
};

export const STAND_HEIGHT = STAND.rows * STAND.riser;
export const STAND_DEPTH = (STAND.rows - 1) * STAND.tread + STAND.gallery;

/** Mép trước của khán đài, tính từ tâm sân. */
export const STAND_FRONT = {
  x: FLOOR.length / 2 + STAND.walkway,
  z: FLOOR.width / 2 + STAND.walkway,
};

export const ROOM = {
  halfLength: STAND_FRONT.x + STAND_DEPTH,
  halfWidth: STAND_FRONT.z + STAND_DEPTH,
  trussBottom: 9.9,
  trussTop: 11.6,
  height: 12,
};

/** Khoảng cách cột tường, dùng chung cho dàn mái và đèn. */
export const BAY = 5.4;
