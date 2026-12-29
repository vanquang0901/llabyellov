import { describe, expect, it } from "vitest";
import { readRecordError, readRecordResult } from "./account";

describe("đọc trả lời của máy chủ khi ghi một trận", () => {
  it("ghi được thì có điểm của trận, tổng điểm mới và tổng điểm trước đó", () => {
    expect(readRecordResult({ xp: 60, total_xp: 160, previous_xp: 100, is_win: true, is_new: true }))
      .toEqual({ status: "saved", xp: 60, totalXp: 160, previousXp: 100, isNew: true });
    // Trận đã ghi từ lần gửi trước: vẫn là thành công, không cộng thêm.
    expect(readRecordResult({ xp: 60, total_xp: 160, previous_xp: 100, is_new: false })).toMatchObject({ status: "saved", isNew: false });
  });

  it("trả lời sai dạng thì coi như chưa ghi được, để người chơi còn bấm thử lại", () => {
    for (const data of [null, undefined, "ok", 5, {}, { xp: "60", total_xp: 160, previous_xp: 100 }, { xp: 60 }, { xp: Number.NaN, total_xp: 1, previous_xp: 1 }]) {
      expect(readRecordResult(data)).toEqual({ status: "failed" });
    }
  });

  it("phân biệt các lý do máy chủ từ chối", () => {
    expect(readRecordError({ message: "too_soon", code: "P0001" })).toEqual({ status: "rejected", reason: "too_soon" });
    expect(readRecordError({ message: "invalid_match", code: "22023" })).toEqual({ status: "rejected", reason: "invalid" });
    // Phiên đăng nhập hết hạn giữa trận thì coi như khách.
    expect(readRecordError({ message: "not_authenticated", code: "28000" })).toEqual({ status: "guest" });
    expect(readRecordError({ message: "permission denied for function record_match", code: "42501" })).toEqual({ status: "guest" });
    // Mất mạng, cơ sở dữ liệu chưa có hàm này...
    expect(readRecordError({ message: "Could not find the function public.record_match", code: "PGRST202" })).toEqual({ status: "failed" });
    expect(readRecordError({})).toEqual({ status: "failed" });
  });
});
