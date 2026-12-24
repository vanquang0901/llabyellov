import { ROUTES } from "@/config/routes";

const BASE = "http://internal";

/** Chỉ chấp nhận đường dẫn nội bộ, tránh open redirect qua ?next=https://... */
export function getSafeRedirectPath(next: unknown): string {
  if (typeof next !== "string" || !next.startsWith("/")) return ROUTES.dashboard;

  const url = URL.parse(next, BASE);
  // "/.//evil.com" vẫn cùng origin nhưng pathname thành "//evil.com".
  if (url?.origin !== BASE || url.pathname.startsWith("//")) {
    return ROUTES.dashboard;
  }

  return url.pathname + url.search;
}
