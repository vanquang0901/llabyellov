import type { NextRequest } from "next/server";
import { GUEST_PAGES, isApiPath, isPublicPage, ROUTES } from "@/config/routes";
import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  const { isAuthenticated, response, redirect } = await updateSession(request);
  const { pathname, search } = request.nextUrl;

  // Chỉ điều hướng khi mở trang. Route Handler (/apis/*) trả 401 JSON, còn
  // Server Action (POST) phải tự kiểm tra quyền bằng requireUser().
  const isPageView = request.method === "GET" || request.method === "HEAD";
  if (!isPageView || isApiPath(pathname)) return response;

  if (!isAuthenticated && !isPublicPage(pathname)) {
    const loginUrl = new URL(ROUTES.login, request.url);
    loginUrl.searchParams.set("next", pathname + search);
    return redirect(loginUrl);
  }

  if (isAuthenticated && GUEST_PAGES.includes(pathname)) {
    return redirect(new URL(ROUTES.dashboard, request.url));
  }

  return response;
}

export const config = {
  matcher: [
    // Bỏ qua file tĩnh và file SEO, nếu không crawler sẽ bị chuyển sang /login.
    "/((?!_next/static|_next/image|_vercel|\\.well-known|favicon\\.ico|robots\\.txt|sitemap\\.xml|opengraph-image|.*\\.(?:svg|png|jpg|jpeg|gif|webp|avif|ico)$).*)",
  ],
};
