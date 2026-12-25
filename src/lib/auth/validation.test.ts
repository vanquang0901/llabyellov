import { describe, expect, it } from "vitest";
import { checkSignUp, cleanName, getSignUpError, isLoginNotice } from "./validation";

const input = { displayName: "An Nguyễn", email: "an@example.com", password: "mat-khau-dai", confirm: "mat-khau-dai" };

describe("biểu mẫu đăng ký", () => {
  it("thông tin hợp lệ thì không có lỗi", () => {
    expect(checkSignUp(input)).toBeNull();
  });

  it("tên hiển thị dài 2 tới 24 ký tự sau khi gộp khoảng trắng thừa", () => {
    expect(cleanName("   An    Nguyễn  ")).toBe("An Nguyễn");
    expect(checkSignUp({ ...input, displayName: "A" })).toMatch(/Tên hiển thị/);
    expect(checkSignUp({ ...input, displayName: "      " })).toMatch(/Tên hiển thị/);
    expect(checkSignUp({ ...input, displayName: "a".repeat(25) })).toMatch(/Tên hiển thị/);
    expect(checkSignUp({ ...input, displayName: "ễ".repeat(24) })).toBeNull();
  });

  it("email phải đúng dạng", () => {
    for (const email of ["", "an", "an@", "an@example", "a n@example.com", `${"a".repeat(250)}@x.vn`]) {
      expect(checkSignUp({ ...input, email }), email).toBe("Email không hợp lệ.");
    }
  });

  it("mật khẩu ít nhất 8 ký tự, không quá dài, và hai lần nhập phải giống nhau", () => {
    expect(checkSignUp({ ...input, password: "1234567", confirm: "1234567" })).toMatch(/ít nhất 8 ký tự/);
    expect(checkSignUp({ ...input, password: "ễ".repeat(30), confirm: "ễ".repeat(30) })).toBe("Mật khẩu quá dài.");
    expect(checkSignUp({ ...input, confirm: "mat-khau-khac" })).toMatch(/không giống nhau/);
  });

  it("lỗi của máy chủ được nói bằng lời, lỗi lạ thì có câu chung", () => {
    expect(getSignUpError("user_already_exists")).toMatch(/đã có tài khoản/);
    expect(getSignUpError("weak_password")).toMatch(/quá yếu/);
    expect(getSignUpError("over_email_send_rate_limit")).toMatch(/thử lại sau/);
    expect(getSignUpError("signup_disabled")).toMatch(/chưa mở đăng ký/);
    expect(getSignUpError("something_new")).toBe(getSignUpError(undefined));
  });

  it("trang đăng nhập chỉ hiện những thông báo đã biết", () => {
    expect(isLoginNotice("confirmed")).toBe(true);
    expect(isLoginNotice("confirm_failed")).toBe(true);
    expect(isLoginNotice("<script>")).toBe(false);
    expect(isLoginNotice(["confirmed"])).toBe(false);
    expect(isLoginNotice("toString")).toBe(false);
  });
});
