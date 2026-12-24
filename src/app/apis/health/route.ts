import { io } from "next/cache";
import { publicRoute } from "@/lib/api/handler";
import { ApiError, ok } from "@/lib/api/response";
import { getSupabaseEnv } from "@/lib/supabase/env";

/** GET /apis/health: kiểm tra app có kết nối được tới Supabase không. */
export const GET = publicRoute(async () => {
  await io();
  const { url, publishableKey } = getSupabaseEnv();

  const response = await fetch(`${url}/auth/v1/health`, {
    headers: { apikey: publishableKey },
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);

  if (!response?.ok) {
    throw new ApiError(503, "supabase_unavailable", "Không kết nối được Supabase.");
  }

  return ok({ status: "ok" });
});
