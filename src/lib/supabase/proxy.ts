import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabaseEnv } from "./env";

/**
 * Refresh session Supabase cho request hiện tại.
 * `redirect` giữ lại cookie và header chống cache của lần refresh đó: nếu bỏ mất,
 * người dùng có thể bị đăng xuất hoặc CDN có thể cache nhầm session.
 */
export async function updateSession(request: NextRequest) {
  const { url, publishableKey } = getSupabaseEnv();
  let response = NextResponse.next({ request });
  let noCacheHeaders: Record<string, string> = {};

  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
        noCacheHeaders = headers;
        Object.entries(headers).forEach(([key, value]) =>
          response.headers.set(key, value),
        );
      },
    },
  });

  // Không chèn code giữa createServerClient và getClaims: getClaims vừa xác thực
  // chữ ký JWT vừa refresh token sắp hết hạn.
  const { data } = await supabase.auth.getClaims();

  return {
    isAuthenticated: Boolean(data?.claims),
    response,
    redirect(target: URL) {
      const redirectResponse = NextResponse.redirect(target);
      response.cookies
        .getAll()
        .forEach((cookie) => redirectResponse.cookies.set(cookie));
      Object.entries(noCacheHeaders).forEach(([key, value]) =>
        redirectResponse.headers.set(key, value),
      );
      return redirectResponse;
    },
  };
}
