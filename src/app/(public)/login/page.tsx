import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ROUTES } from "@/config/routes";
import { isLoginNotice, LOGIN_NOTICES } from "@/lib/auth/validation";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Đăng nhập",
  alternates: { canonical: ROUTES.login },
};

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-6 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">Đăng nhập</h1>
      <Suspense fallback={<LoginForm />}>
        <LoginFormWithNext searchParams={searchParams} />
      </Suspense>
      <p className="text-sm opacity-70">
        <Link href={ROUTES.forgotPassword} className="font-medium underline underline-offset-4">Quên mật khẩu?</Link>
      </p>
      <p className="text-sm opacity-70">
        Chưa có tài khoản?{" "}
        <Link href={ROUTES.register} className="font-medium underline underline-offset-4">Đăng ký bằng email</Link>
      </p>
    </main>
  );
}

async function LoginFormWithNext({
  searchParams,
}: Pick<PageProps<"/login">, "searchParams">) {
  const { next, notice } = await searchParams;
  const shown = isLoginNotice(notice) ? LOGIN_NOTICES[notice] : null;
  return (
    <>
      {shown && (
        <p role="status" className={`rounded-md border px-3 py-2 text-sm ${shown.tone === "ok" ? "border-emerald-600/40" : "border-red-600/40"}`}>
          {shown.text}
        </p>
      )}
      <LoginForm next={typeof next === "string" ? next : undefined} />
    </>
  );
}
