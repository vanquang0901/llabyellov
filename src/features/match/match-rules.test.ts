import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { FORMATS, Scoreboard } from "./match-rules";
import { RallyRules } from "./rally-rules";
import type { TeamId } from "./sides";

const win = (board: Scoreboard, team: TeamId, times: number) => {
  for (let i = 0; i < times; i++) board.award(team);
};

describe("tính điểm", () => {
  it("phải hơn hai điểm mới thắng set", () => {
    const board = new Scoreboard(FORMATS.single);
    win(board, 0, 14);
    win(board, 1, 14);
    expect(board.award(0)).toMatchObject({ isSetOver: false });
    expect(board.matchPoint).toBe(0);
    expect(board.award(1)).toMatchObject({ isSetOver: false });
    expect(board.matchPoint).toBeNull();
    win(board, 1, 1);
    expect(board.award(1)).toMatchObject({ isSetOver: true, isMatchOver: true });
    expect(board.score).toMatchObject({ winner: 1, history: [[15, 17]] });
  });

  it("chỉ xoay vòng khi giành lại quyền phát", () => {
    const board = new Scoreboard(FORMATS.single, 0);
    expect(board.award(0).hasRotated).toBe(false);
    expect(board.award(1).hasRotated).toBe(true);
    expect(board.award(1).hasRotated).toBe(false);
    expect(board.score).toMatchObject({ serving: 1, rotations: [0, 1] });
  });

  it("set quyết định chỉ tới 15 điểm và mỗi set đổi đội phát trước", () => {
    const board = new Scoreboard(FORMATS.bestOf3, 0);
    win(board, 0, 25);
    board.startNextSet();
    expect(board.score).toMatchObject({ points: [0, 0], sets: [1, 0], serving: 1, rotations: [0, 0] });
    expect(board.target).toBe(25);
    win(board, 1, 25);
    board.startNextSet();
    expect(board.target).toBe(15);
    expect(board.score.serving).toBe(0);
    win(board, 1, 15);
    expect(board.score).toMatchObject({ winner: 1, sets: [1, 2] });
  });

  it("không cộng điểm khi trận đã xong", () => {
    const board = new Scoreboard(FORMATS.quick);
    win(board, 0, 7);
    board.award(1);
    expect(board.score.points).toEqual([7, 0]);
  });
});

describe("luật của một pha bóng", () => {
  const NET_HEIGHT = 2.43;
  const floor = (x: number, inBounds = true) => ({ surface: "floor" as const, point: new Vector3(x, 0, 0), inBounds });
  const serve = () => {
    const rally = new RallyRules(0);
    rally.hit(0, 0, "serve");
    return rally;
  };

  it("phát bóng rơi thẳng xuống sân đối phương là ace, ra ngoài là lỗi phát", () => {
    expect(serve().contact(floor(-6))).toEqual({ winner: 0, reason: "ace" });
    expect(serve().contact(floor(-10, false))).toEqual({ winner: 1, reason: "serveFault" });
    expect(serve().contact(floor(3))).toEqual({ winner: 1, reason: "serveFault" });
    expect(new RallyRules(0).contact(floor(10, false))).toEqual({ winner: 1, reason: "serveFault" });
  });

  it("đồng đội người phát không được chạm bóng trước khi bóng sang lưới", () => {
    expect(serve().hit(0, 1, "receive")).toEqual({ winner: 1, reason: "fourTouches" });
  });

  it("bắt lỗi chạm hai lần và quá ba chạm", () => {
    const rally = serve();
    expect(rally.hit(1, 0, "receive")).toBeNull();
    expect(rally.hit(1, 0, "set")).toEqual({ winner: 0, reason: "double" });
    const other = serve();
    for (const [player, kind] of [[0, "receive"], [1, "set"], [2, "spike"]] as const) expect(other.hit(1, player, kind)).toBeNull();
    expect(other.canPlayAgain).toBe(false);
    expect(other.hit(1, 0, "receive")).toEqual({ winner: 0, reason: "fourTouches" });
  });

  it("chắn bóng không tính vào ba chạm và người chắn được chạm tiếp", () => {
    const rally = serve();
    rally.hit(1, 0, "spike");
    rally.hit(0, 2, "block");
    expect(rally.hit(0, 2, "receive")).toBeNull();
    expect(rally.touches).toBe(1);
  });

  it("bóng bật từ người chỉ là một chạm khi tới từ đối phương", () => {
    const rally = serve();
    rally.deflect(1);
    expect(rally).toMatchObject({ team: 1, touches: 1 });
    rally.hit(1, 2, "receive");
    rally.deflect(1);
    expect(rally.touches).toBe(2);
    expect(rally.contact(floor(-3))).toEqual({ winner: 0, reason: "dropped" });
  });

  it("bóng phải qua phía trên lưới và ở trong hai cọc giới hạn", () => {
    const rally = serve();
    rally.hit(1, 0, "spike");
    expect(rally.cross(3, 0, NET_HEIGHT)).toBeNull();
    expect(rally.cross(1.2, 0, NET_HEIGHT)).toEqual({ winner: 0, reason: "underNet" });
    expect(rally.cross(3, 4.8, NET_HEIGHT)).toEqual({ winner: 0, reason: "outsideAntenna" });
  });
});
