function resolveSiteUrl() {
  if (process.env.SITE_URL) return new URL(process.env.SITE_URL).origin;
  // Vercel tự cung cấp domain production, kể cả lúc build bản preview.
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  return "http://localhost:3000";
}

/** Thông tin dùng cho SEO. Chỉ import ở server vì SITE_URL không có trên client. */
export const siteConfig = {
  name: "Volleyball",
  title: "Volleyball – Quản lý đội bóng chuyền",
  description: "Ứng dụng quản lý đội bóng chuyền.",
  locale: "vi_VN",
  url: resolveSiteUrl(),
};
