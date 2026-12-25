"use server";

import { redirect } from "next/navigation";
import { ROUTES } from "@/config/routes";
import { createClient } from "@/lib/supabase/server";
import { getSafeRedirectPath } from "./redirect";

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
