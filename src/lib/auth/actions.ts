"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ROUTES } from "@/config/routes";
import { siteConfig } from "@/config/site";
import { createClient } from "@/lib/supabase/server";
import { getSafeRedirectPath } from "./redirect";
import { requireUser } from "./session";
import { ACCOUNT_LIMITS, checkSignUp, cleanName, getSignUpError } from "./validation";

export type SignInState = { email?: string; error?: string };

export async function signIn(
  _previousState: SignInState,
  formData: FormData,
): Promise<SignInState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return { email, error: "Vui lòng nhập email và mật khẩu." };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    switch (error.code) {
      case "invalid_credentials":
        return { email, error: "Email hoặc mật khẩu không đúng." };
      case "email_not_confirmed":
        return { email, error: "Email này chưa được xác nhận." };
      default:
        console.error("signIn failed", error);
        return { email, error: "Không đăng nhập được, vui lòng thử lại sau." };
    }
  }

  redirect(getSafeRedirectPath(formData.get("next")));
}

export async function signOut() {
  const supabase = await createClient();
  // "local": chỉ đăng xuất thiết bị này, không đụng tới các thiết bị khác.
  await supabase.auth.signOut({ scope: "local" });
  redirect(ROUTES.login);
}

export type SignUpState = {
  displayName?: string;
  email?: string;
  error?: string;
  /** Đã gửi thư xác nhận tới địa chỉ này; tài khoản dùng được sau khi bấm đường dẫn trong thư. */
  sentTo?: string;
};

/** Đăng ký bằng email và mật khẩu. Dự án bật xác nhận email thì phải bấm đường dẫn trong thư rồi mới đăng nhập được. */
export async function signUp(
  _previousState: SignUpState,
  formData: FormData,
): Promise<SignUpState> {
  const displayName = cleanName(String(formData.get("displayName") ?? ""));
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const confirm = String(formData.get("confirm") ?? "");
  const next = getSafeRedirectPath(formData.get("next"));

  const problem = checkSignUp({ displayName, email, password, confirm });
  if (problem) return { displayName, email, error: problem };

  // Đường dẫn trong thư phải quay về đúng địa chỉ người dùng đang mở (máy thật, bản xem thử hay localhost).
  const origin = (await headers()).get("origin") ?? siteConfig.url;
  const confirmUrl = new URL(ROUTES.authConfirm, origin);
  confirmUrl.searchParams.set("next", next);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    // Tên hiển thị đi vào hồ sơ qua trigger on_auth_user_created.
    options: { data: { display_name: displayName }, emailRedirectTo: confirmUrl.href },
  });

  if (error) {
    if (!error.code || getSignUpError(error.code) === getSignUpError(undefined)) console.error("signUp failed", error);
    return { displayName, email, error: getSignUpError(error.code) };
  }
  // Không bật xác nhận email thì đăng ký xong là đã đăng nhập.
  if (data.session) redirect(next);
  return { sentTo: email };
}

export type RenameState = { displayName?: string; error?: string; isSaved?: boolean };

export async function updateDisplayName(
  _previousState: RenameState,
  formData: FormData,
): Promise<RenameState> {
  const user = await requireUser();
  const displayName = cleanName(String(formData.get("displayName") ?? ""));
  const { min, max } = ACCOUNT_LIMITS.name;
  const length = [...displayName].length;
  if (length < min || length > max) {
    return { displayName, error: `Tên hiển thị dài từ ${min} đến ${max} ký tự.` };
  }

  const supabase = await createClient();
  const { error } = await supabase.from("profiles").update({ display_name: displayName }).eq("id", user.id);
  if (error) {
    console.error("updateDisplayName failed", error);
    return { displayName, error: "Không lưu được tên, vui lòng thử lại sau." };
  }
  revalidatePath(ROUTES.dashboard);
  return { displayName, isSaved: true };
}
