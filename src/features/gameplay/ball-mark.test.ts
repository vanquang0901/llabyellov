import { describe, expect, it } from "vitest";
import { COURT } from "@/features/arena/dimensions";
import { BALL_MARK_RADIUS } from "@/features/ball/ball-simulation";
import { adoptBallMark, describeBallMark, getMarkFacing, isCloseCall, readBallMark } from "./ball-mark";

const [DEEP, WIDE] = [COURT.length / 2, COURT.width / 2];

describe("vệt bóng trên sàn", () => {
  it("ghi lại chỗ bóng chạm sàn, lúc chạm, và trong hay ngoài theo vệt còn chạm vạch hay không", () => {
    expect(readBallMark({ x: -DEEP - 0.05, z: 2 }, 12.5)).toEqual({ x: -DEEP - 0.05, z: 2, inBounds: true, gap: expect.closeTo(0.05 - BALL_MARK_RADIUS, 6), at: 12.5 });
    expect(readBallMark({ x: -DEEP - 0.09, z: 2 }, 3)).toMatchObject({ inBounds: false, gap: expect.closeTo(0.09 - BALL_MARK_RADIUS, 6) });
    expect(readBallMark({ x: 4, z: 1 }, 0).inBounds).toBe(true);
  });

  it("nói rõ vệt nằm đâu so với vạch: ngoài sân cách bao nhiêu, còn chạm vạch, hay đã vào hẳn trong", () => {
    const say = (out: number) => describeBallMark(readBallMark({ x: 2, z: WIDE + out }, 0));
    expect(say(0.2)).toBe("Ngoài sân: vệt bóng cách vạch 13 cm");
    // Hở vài li cũng không làm tròn thành 0 cm.
    expect(say(BALL_MARK_RADIUS + 0.002)).toBe("Ngoài sân: vệt bóng cách vạch 1 cm");
    for (const out of [BALL_MARK_RADIUS - 0.002, 0.03, 0, -0.05, -COURT.lineWidth - BALL_MARK_RADIUS + 0.005]) expect(say(out)).toBe("Trong sân: vệt bóng chạm vạch");
    expect(say(-COURT.lineWidth - BALL_MARK_RADIUS - 0.1)).toBe("Trong sân: vệt bóng cách vạch 10 cm");
  });

  it("vệt do máy bên kia gửi sang giữ kết luận của họ, kể cả khi toạ độ làm tròn tới milimét nằm lệch sang phía bên kia mép vạch", () => {
    // Máy phán quyết thấy vệt nằm ngoài một chút; toạ độ làm tròn lại lấn vào trong 0,3 mm.
    const sent = { x: -DEEP - BALL_MARK_RADIUS + 0.0003, z: 2, inBounds: false };
    expect(readBallMark(sent, 0).inBounds).toBe(true);
    const mark = adoptBallMark(sent, 7);
    expect(mark).toMatchObject({ x: sent.x, z: 2, inBounds: false, at: 7 });
    expect(describeBallMark(mark)).toBe("Ngoài sân: vệt bóng cách vạch 1 cm");
    // Ngược lại: họ kết luận còn chạm vạch thì ở đây cũng là trong sân.
    const touching = adoptBallMark({ x: -DEEP - BALL_MARK_RADIUS - 0.0004, z: 2, inBounds: true }, 7);
    expect(describeBallMark(touching)).toBe("Trong sân: vệt bóng chạm vạch");
    // Bình thường thì giống hệt vệt tự tính.
    expect(adoptBallMark({ x: 3, z: 1, inBounds: true }, 2)).toEqual(readBallMark({ x: 3, z: 1 }, 2));
  });

  it("bóng rơi cách vạch từ một mét trở lên thì đọc theo mét", () => {
    expect(describeBallMark(readBallMark({ x: -DEEP - 2, z: 1 }, 0))).toBe("Ngoài sân: vệt bóng cách vạch 1,9 m");
    expect(describeBallMark(readBallMark({ x: -DEEP - 1.06, z: 1 }, 0))).toBe("Ngoài sân: vệt bóng cách vạch 99 cm");
    expect(describeBallMark(readBallMark({ x: 2, z: 0 }, 0))).toBe("Trong sân: vệt bóng cách vạch 4,4 m");
  });

  it("khung soi nhìn dọc theo trục sân gần với hướng camera nhất", () => {
    expect(getMarkFacing({ x: -0.9, z: 0.3 })).toEqual({ x: -1, z: 0 });
    expect(getMarkFacing({ x: 0.7, z: -0.6 })).toEqual({ x: 1, z: 0 });
    expect(getMarkFacing({ x: 0.2, z: -0.8 })).toEqual({ x: 0, z: -1 });
    expect(getMarkFacing({ x: -0.3, z: 0.5 })).toEqual({ x: 0, z: 1 });
  });

  it("chỉ bóng rơi sát vạch biên hay vạch cuối sân mới cần soi lại", () => {
    const isClose = (x: number, z: number) => isCloseCall(readBallMark({ x, z }, 0));
    expect(isClose(DEEP + 0.3, 0)).toBe(true);
    expect(isClose(DEEP - 0.3, 0)).toBe(true);
    expect(isClose(-2, -WIDE + 0.1)).toBe(true);
    expect(isClose(-DEEP - 0.2, WIDE + 0.2)).toBe(true);
    expect(isClose(DEEP - 1, 0)).toBe(false);
    expect(isClose(DEEP + 1, 0)).toBe(false);
    expect(isClose(3, 1)).toBe(false);
  });
});
