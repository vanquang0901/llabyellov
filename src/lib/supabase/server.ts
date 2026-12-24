import "server-only";
import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies } from "next/headers";
import type { Database } from "./database.types";
import { getSupabaseEnv } from "./env";

/**
 * Supabase client cho Server Component, Server Action và Route Handler.
 * Tạo mới cho từng request, không lưu vào biến global.
 */
export async function createClient() {
  // supabase-js đọc Date.now() khi kiểm tra session; io() giữ phần này ngoài prerender/prefetch.
  await io();
  const cookieStore = await cookies();
  const { url, publishableKey } = getSupabaseEnv();

  return createServerClient<Database>(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // Server Component không ghi được cookie; proxy.ts đã lo việc refresh session.
        }
      },
    },
  });
}
