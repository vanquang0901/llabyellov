import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { MatchReport } from "./match-xp";

export type Profile = { displayName: string; xp: number; matchesPlayed: number; matchesWon: number };
export type Account =
  | { status: "loading" }
  /** Chưa đăng nhập. */
  | { status: "guest" }
  | { status: "ready"; profile: Profile }
  /** Đã đăng nhập nhưng không đọc được hồ sơ (mất mạng, cơ sở dữ liệu chưa có bảng). */
  | { status: "unavailable" };

async function loadAccount(): Promise<Account> {
  try {
    const supabase = createClient();
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return { status: "guest" };
    const { data, error } = await supabase.from("profiles").select("display_name, xp, matches_played, matches_won").eq("id", session.user.id).maybeSingle();
    if (error || !data) return { status: "unavailable" };
    return { status: "ready", profile: { displayName: data.display_name, xp: data.xp, matchesPlayed: data.matches_played, matchesWon: data.matches_won } };
  } catch {
    return { status: "unavailable" };
  }
}

/** Tài khoản đang đăng nhập trên trình duyệt này, cùng cấp độ và điểm kinh nghiệm của nó. */
export function useAccount() {
  const [account, setAccount] = useState<Account>({ status: "loading" });
  const refresh = useCallback(() => {
    void loadAccount().then(setAccount);
  }, []);
  useEffect(() => {
    refresh();
    try {
      const { data } = createClient().auth.onAuthStateChange((event) => {
        // Không gọi lại Supabase ngay trong lúc nó đang báo tin: đợi nó xong đã.
        if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") window.setTimeout(refresh, 0);
      });
      return () => data.subscription.unsubscribe();
    } catch {
      // Chưa cấu hình Supabase: trận đấu vẫn chơi được, chỉ không có tài khoản.
    }
  }, [refresh]);
  return { account, refresh };
}

export type RecordOutcome =
  /** `isNew` là false khi trận này đã được ghi từ lần gửi trước. */
  | { status: "saved"; xp: number; totalXp: number; previousXp: number; isNew: boolean }
  | { status: "guest" }
  /** Máy chủ không nhận: kết thúc quá sát trận trước, hoặc tỉ số và thành tích không hợp lệ. */
  | { status: "rejected"; reason: "too_soon" | "invalid" }
  | { status: "failed" };

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** Đọc kết quả hàm `record_match` trả về; sai dạng thì coi như chưa ghi được. */
export function readRecordResult(data: unknown): RecordOutcome {
  if (typeof data !== "object" || data === null) return { status: "failed" };
  const { xp, total_xp: totalXp, previous_xp: previousXp, is_new: isNew } = data as Record<string, unknown>;
  if (!isNumber(xp) || !isNumber(totalXp) || !isNumber(previousXp)) return { status: "failed" };
  return { status: "saved", xp, totalXp, previousXp, isNew: isNew !== false };
}

/** Lỗi của hàm `record_match` ứng với kết quả nào. */
export function readRecordError({ message, code }: { message?: string; code?: string }): RecordOutcome {
  if (message === "too_soon") return { status: "rejected", reason: "too_soon" };
  if (message === "invalid_match") return { status: "rejected", reason: "invalid" };
  if (message === "not_authenticated" || code === "28000" || code === "42501") return { status: "guest" };
  return { status: "failed" };
}

/** Gửi một trận đã đánh xong lên máy chủ để nhận điểm kinh nghiệm. Gửi lại cùng một trận thì không được cộng hai lần. */
export async function recordMatch({ id, mode, level, format, size, sets, stats }: MatchReport): Promise<RecordOutcome> {
  try {
    const supabase = createClient();
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return { status: "guest" };
    const { data, error } = await supabase.rpc("record_match", {
      p_match_id: id, p_mode: mode, p_bot_level: level, p_format: format, p_team_size: size,
      p_sets: sets.map(([own, opponent]) => [own, opponent]), p_stats: { ...stats },
    });
    return error ? readRecordError(error) : readRecordResult(data);
  } catch {
    return { status: "failed" };
  }
}
