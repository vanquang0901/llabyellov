export const ROUTES = {
  home: "/",
  login: "/login",
  register: "/register",
  /** Đường dẫn trong thư xác nhận email dẫn về đây. */
  authConfirm: "/auth/confirm",
  arena: "/arena",
  playground: "/playground",
  match: "/match",
  dashboard: "/dashboard",
} as const;

export const API_PREFIX = "/apis";

/**
 * Các trang xem được khi chưa đăng nhập, đồng thời là nội dung của sitemap.xml.
 * Mọi trang không có trong danh sách này mặc định là private (xem src/proxy.ts).
 */
export const PUBLIC_PAGES: readonly string[] = [ROUTES.home, ROUTES.login, ROUTES.register, ROUTES.arena, ROUTES.playground, ROUTES.match];

/** Trang chỉ dành cho người chưa đăng nhập: đã đăng nhập mà mở thì được đưa về hồ sơ. */
export const GUEST_PAGES: readonly string[] = [ROUTES.login, ROUTES.register];

/** Đường dẫn không phải trang nội dung nhưng người chưa đăng nhập vẫn phải mở được. */
const OPEN_PATHS: readonly string[] = [ROUTES.authConfirm];

/** Các nhánh private, khai báo để robots.txt chặn crawler. */
export const PRIVATE_PREFIXES: readonly string[] = [ROUTES.dashboard];

export function isApiPath(pathname: string) {
  return pathname === API_PREFIX || pathname.startsWith(`${API_PREFIX}/`);
}

export function isPublicPage(pathname: string) {
  return PUBLIC_PAGES.includes(pathname) || OPEN_PATHS.includes(pathname);
}
