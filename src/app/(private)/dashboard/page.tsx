import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ROUTES } from "@/config/routes";
import { LEVEL_LABELS, type BotLevel } from "@/features/match/bot-levels";
import { FORMAT_OPTIONS } from "@/features/match/match-settings";
import { LevelMeter } from "@/features/progress/level-meter";
import { getProgress, getXpForLevel, MAX_LEVEL } from "@/features/progress/levels";
import { countSets, type SetScore } from "@/features/progress/match-xp";
import { requireUser } from "@/lib/auth/session";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { RenameForm } from "./rename-form";

export const metadata: Metadata = { title: "Hồ sơ" };

const HISTORY_LENGTH = 10;
const format = (value: number) => value.toLocaleString("vi-VN");
const formatDate = (value: string) =>
  new Date(value).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Điểm các set lưu trong cơ sở dữ liệu; dòng nào sai dạng thì bỏ qua. */
function readSets(sets: Json): SetScore[] {
  if (!Array.isArray(sets)) return [];
  return sets.flatMap((set) => (Array.isArray(set) && typeof set[0] === "number" && typeof set[1] === "number" ? [[set[0], set[1]] as const] : []));
}

export default function DashboardPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Hồ sơ</h1>
      <Suspense fallback={<p className="mt-4 opacity-70">Đang tải…</p>}>
        <ProfileView />
      </Suspense>
    </>
  );
}

async function ProfileView() {
  const user = await requireUser();
  const supabase = await createClient();
  const [{ data: profile, error }, { data: matches }] = await Promise.all([
    supabase.from("profiles").select("display_name, xp, matches_played, matches_won").eq("id", user.id).maybeSingle(),
    supabase.from("match_results").select("id, mode, bot_level, format, team_size, sets, is_win, xp, created_at")
      .eq("user_id", user.id).order("created_at", { ascending: false }).limit(HISTORY_LENGTH),
  ]);

  if (error || !profile) {
    if (error) console.error("load profile failed", error);
    return (
      <div className="mt-4 flex flex-col gap-2">
        <p>Xin chào, {user.email ?? user.id}</p>
        <p role="alert" className="opacity-70">Chưa đọc được cấp độ của tài khoản này. Vui lòng thử lại sau.</p>
      </div>
    );
  }

  const { level, isMax } = getProgress(profile.xp);
  const losses = profile.matches_played - profile.matches_won;
  return (
    <div className="mt-6 flex flex-col gap-8">
      <section aria-label="Cấp độ" className="flex flex-col gap-3 rounded-lg border border-foreground/15 p-5">
        <LevelMeter xp={profile.xp} name={profile.display_name} />
        <p className="text-sm opacity-70">
          Tổng {format(profile.xp)} điểm kinh nghiệm.{" "}
          {isMax ? `Bạn đã đạt cấp tối đa ${MAX_LEVEL}.` : `Cấp ${level + 1} cần tổng cộng ${format(getXpForLevel(level + 1))} điểm; cấp tối đa là ${MAX_LEVEL}.`}
        </p>
        <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
          <div><dt className="opacity-70">Số trận</dt><dd className="text-lg font-semibold tabular-nums">{format(profile.matches_played)}</dd></div>
          <div><dt className="opacity-70">Thắng</dt><dd className="text-lg font-semibold tabular-nums">{format(profile.matches_won)}</dd></div>
          <div><dt className="opacity-70">Thua</dt><dd className="text-lg font-semibold tabular-nums">{format(losses)}</dd></div>
        </dl>
        <div className="flex flex-wrap gap-3">
          <Link href={ROUTES.match} className="rounded-md bg-foreground px-5 py-2.5 font-medium text-background hover:opacity-90">Vào trận</Link>
          <Link href={ROUTES.playground} className="rounded-md border border-current px-5 py-2.5 font-medium hover:opacity-70">Tập kỹ năng</Link>
        </div>
      </section>

      <section aria-labelledby="history-heading" className="flex flex-col gap-3">
        <h2 id="history-heading" className="text-lg font-semibold">Trận gần đây</h2>
        {!matches || matches.length === 0 ? (
          <p className="opacity-70">Chưa có trận nào được ghi. Đánh xong một trận đấu với máy hoặc với bạn là có điểm kinh nghiệm; thua thì nhận một nửa.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-xl text-left text-sm">
              <thead className="opacity-70">
                <tr>
                  <th scope="col" className="py-2 pr-4 font-normal">Thời gian</th>
                  <th scope="col" className="py-2 pr-4 font-normal">Loại trận</th>
                  <th scope="col" className="py-2 pr-4 font-normal">Kết quả</th>
                  <th scope="col" className="py-2 text-right font-normal">Điểm kinh nghiệm</th>
                </tr>
              </thead>
              <tbody>
                {matches.map((match) => {
                  const sets = readSets(match.sets);
                  const [won, lost] = countSets(sets);
                  const opponent = match.mode === "online" ? "Đấu với người" : `Đấu với máy (${LEVEL_LABELS[match.bot_level as BotLevel] ?? "?"})`;
                  const formatLabel = FORMAT_OPTIONS.find(({ id }) => id === match.format)?.label ?? match.format;
                  return (
                    <tr key={match.id} className="border-t border-foreground/10 align-top">
                      <td className="py-2 pr-4 tabular-nums whitespace-nowrap">{formatDate(match.created_at)}</td>
                      <td className="py-2 pr-4">{opponent} · {match.team_size} người · {formatLabel}</td>
                      <td className="py-2 pr-4">
                        <span className="font-medium">{match.is_win ? "Thắng" : "Thua"}{sets.length > 1 ? ` ${won}–${lost}` : ""}</span>
                        <span className="tabular-nums opacity-70"> · {sets.map(([own, other]) => `${own}–${other}`).join(", ")}</span>
                      </td>
                      <td className="py-2 text-right font-medium tabular-nums">+{format(match.xp)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-label="Tài khoản" className="flex max-w-md flex-col gap-3">
        <h2 className="text-lg font-semibold">Tài khoản</h2>
        <p className="text-sm opacity-70">Email: <span className="break-all">{user.email ?? "không có"}</span></p>
        <RenameForm displayName={profile.display_name} />
      </section>
    </div>
  );
}
