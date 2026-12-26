import { describe, expect, it } from "vitest";
import { GUEST_PAGES, isApiPath, isPublicPage, PRIVATE_PREFIXES, PUBLIC_PAGES, ROUTES } from "./routes";

describe("phân loại trang", () => {
  it("người chưa đăng nhập mở được trang đăng nhập, đăng ký, quên mật khẩu và đường dẫn xác nhận thư", () => {
    for (const path of [ROUTES.home, ROUTES.login, ROUTES.register, ROUTES.forgotPassword, ROUTES.authConfirm, ROUTES.match, ROUTES.playground, ROUTES.arena]) {
      expect(isPublicPage(path), path).toBe(true);
    }
  });

  it("hồ sơ và trang đặt mật khẩu mới cần đăng nhập, và không cho máy tìm kiếm vào", () => {
    for (const path of [ROUTES.dashboard, ROUTES.resetPassword]) {
      expect(isPublicPage(path), path).toBe(false);
      expect(PRIVATE_PREFIXES).toContain(path);
    }
  });

  it("đã đăng nhập thì không ở lại các trang dành cho khách; trang đặt mật khẩu mới thì phải ở lại được", () => {
    expect(GUEST_PAGES).toEqual([ROUTES.login, ROUTES.register, ROUTES.forgotPassword]);
    expect(GUEST_PAGES).not.toContain(ROUTES.resetPassword);
    for (const path of GUEST_PAGES) expect(isPublicPage(path), path).toBe(true);
  });

  it("đường dẫn xác nhận thư không phải trang nội dung nên không nằm trong sitemap", () => {
    expect(PUBLIC_PAGES).not.toContain(ROUTES.authConfirm);
    expect(isApiPath(ROUTES.authConfirm)).toBe(false);
  });
});
