/** Giới hạn của biểu mẫu đăng ký. Tên hiển thị khớp với ràng buộc của bảng `profiles`. */
export const ACCOUNT_LIMITS = { name: { min: 2, max: 24 }, password: { min: 8, max: 72 } } as const;

export type SignUpInput = { displayName: string; email: string; password: string; confirm: string };

/** Gộp khoảng trắng thừa, như máy chủ sẽ làm khi lưu. */
export const cleanName = (name: string) => name.replace(/\s+/g, " ").trim();

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const isEmail = (email: string) => EMAIL.test(email) && email.length <= 254;

/** Lỗi của mật khẩu mới và lần nhập lại, null khi hợp lệ. Dùng cho cả đăng ký lẫn đặt lại mật khẩu. */
export function checkPassword(password: string, confirm: string): string | null {
  const { min, max } = ACCOUNT_LIMITS.password;
  if (password.length < min) return `Mật khẩu cần ít nhất ${min} ký tự.`;
  // bcrypt chỉ dùng 72 byte đầu, dài hơn thì máy chủ từ chối.
  if (new TextEncoder().encode(password).length > max) return "Mật khẩu quá dài.";
  if (password !== confirm) return "Hai lần nhập mật khẩu không giống nhau.";
  return null;
}

/** Lỗi đầu tiên của biểu mẫu đăng ký, null khi hợp lệ. */
export function checkSignUp({ displayName, email, password, confirm }: SignUpInput): string | null {
  const { name } = ACCOUNT_LIMITS;
  const length = [...cleanName(displayName)].length;
  if (length < name.min || length > name.max) return `Tên hiển thị dài từ ${name.min} đến ${name.max} ký tự.`;
  if (!isEmail(email)) return "Email không hợp lệ.";
  return checkPassword(password, confirm);
}

/** Lời báo cho mã lỗi của Supabase Auth khi xin thư đặt lại mật khẩu. Email không có tài khoản thì máy chủ không báo lỗi. */
export function getResetRequestError(code: string | undefined): string {
  switch (code) {
    case "email_address_invalid":
    case "validation_failed":
      return "Email không hợp lệ.";
    case "email_address_not_authorized":
      return "Máy chủ chưa được phép gửi thư tới địa chỉ này. Cần cấu hình dịch vụ gửi thư riêng trên Supabase.";
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return "Đang có quá nhiều yêu cầu, vui lòng thử lại sau ít phút.";
    default:
      return "Không gửi được thư, vui lòng thử lại sau.";
  }
}

/** Lời báo cho mã lỗi của Supabase Auth khi đặt mật khẩu mới. */
export function getNewPasswordError(code: string | undefined): string {
  switch (code) {
    case "same_password":
      return "Mật khẩu mới phải khác mật khẩu đang dùng.";
    case "weak_password":
      return "Mật khẩu quá yếu, hãy chọn mật khẩu dài và khó đoán hơn.";
    case "reauthentication_needed":
    case "session_not_found":
    case "session_expired":
      return "Phiên đặt lại mật khẩu đã hết hạn. Hãy đăng xuất rồi xin thư đặt lại mật khẩu mới.";
    case "over_request_rate_limit":
      return "Đang có quá nhiều yêu cầu, vui lòng thử lại sau ít phút.";
    default:
      return "Không đổi được mật khẩu, vui lòng thử lại sau.";
  }
}

/** Trang xin thư đặt lại mật khẩu hiện câu này khi đường dẫn trong thư không dùng được (`?notice=reset_failed`). */
export const RESET_FAILED = "reset_failed";
export const RESET_FAILED_TEXT =
  "Đường dẫn đặt lại mật khẩu đã hết hạn, đã dùng rồi, hoặc được mở trên trình duyệt khác với nơi gửi yêu cầu. Hãy xin thư mới và mở nó trên chính trình duyệt này.";

/** Lời báo cho mã lỗi của Supabase Auth khi đăng ký. */
export function getSignUpError(code: string | undefined): string {
  switch (code) {
    case "user_already_exists":
    case "email_exists":
      return "Email này đã có tài khoản. Hãy đăng nhập.";
    case "weak_password":
      return "Mật khẩu quá yếu, hãy chọn mật khẩu dài và khó đoán hơn.";
    case "email_address_invalid":
    case "validation_failed":
      return "Email không hợp lệ.";
    case "email_address_not_authorized":
      return "Máy chủ chưa được phép gửi thư tới địa chỉ này. Cần cấu hình dịch vụ gửi thư riêng trên Supabase.";
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return "Đang có quá nhiều yêu cầu, vui lòng thử lại sau ít phút.";
    case "signup_disabled":
    case "email_provider_disabled":
      return "Hiện chưa mở đăng ký bằng email.";
    default:
      return "Không đăng ký được, vui lòng thử lại sau.";
  }
}

/** Những thông báo trang đăng nhập hiện theo tham số `notice` trên đường dẫn. */
export const LOGIN_NOTICES = {
  confirmed: { tone: "ok", text: "Email đã được xác nhận. Hãy đăng nhập." },
  confirm_failed: { tone: "error", text: "Đường dẫn xác nhận đã hết hạn hoặc đã dùng rồi. Nếu bạn đã xác nhận, hãy đăng nhập bằng email và mật khẩu." },
} as const;
export type LoginNotice = keyof typeof LOGIN_NOTICES;
export const isLoginNotice = (value: unknown): value is LoginNotice => typeof value === "string" && Object.hasOwn(LOGIN_NOTICES, value);
