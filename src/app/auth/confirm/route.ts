import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { ROUTES } from "@/config/routes";
import { getSafeRedirectPath } from "@/lib/auth/redirect";
import { RESET_FAILED, type LoginNotice } from "@/lib/auth/validation";
import { createClient } from "@/lib/supabase/server";

const OTP_TYPES: readonly EmailOtpType[] = ["signup", "email", "invite", "magiclink", "recovery", "email_change"];
const isOtpType = (value: string | null): value is EmailOtpType => OTP_TYPES.includes(value as EmailOtpType);

/**
 * GET /auth/confirm: nơi đường dẫn trong thư xác nhận đưa người dùng về.
 *
 * Dùng cho cả thư xác nhận đăng ký lẫn thư đặt lại mật khẩu (thư này kèm `next` là trang đặt mật khẩu mới).
 * Nhận cả hai kiểu thư của Supabase: mẫu mặc định quay về kèm `code` (đổi lấy phiên đăng nhập, chỉ được trên đúng
 * trình duyệt đã đăng ký), và mẫu tự sửa kèm `token_hash` + `type` (mở trên máy nào cũng được).
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const next = getSafeRedirectPath(searchParams.get("next"));
  const [code, tokenHash, type] = [searchParams.get("code"), searchParams.get("token_hash"), searchParams.get("type")];

  let isSignedIn = false;
  try {
    const supabase = await createClient();
    if (tokenHash && isOtpType(type)) {
      isSignedIn = !(await supabase.auth.verifyOtp({ type, token_hash: tokenHash })).error;
    } else if (code) {
      isSignedIn = !(await supabase.auth.exchangeCodeForSession(code)).error;
    }
  } catch (error) {
    console.error("GET /auth/confirm", error);
  }
  if (isSignedIn) return NextResponse.redirect(new URL(next, request.url));

  // Thư đặt lại mật khẩu không dùng được thì chỉ còn cách xin thư khác.
  if (next === ROUTES.resetPassword) {
    const forgot = new URL(ROUTES.forgotPassword, request.url);
    forgot.searchParams.set("notice", RESET_FAILED);
    return NextResponse.redirect(forgot);
  }

  // Mở thư trên máy khác thì email đã được xác nhận nhưng không đổi được mã lấy phiên: mời đăng nhập bằng mật khẩu.
  const login = new URL(ROUTES.login, request.url);
  login.searchParams.set("notice", "confirm_failed" satisfies LoginNotice);
  login.searchParams.set("next", next);
  return NextResponse.redirect(login);
}
