import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/session";
import { ResetForm } from "./reset-form";

export const metadata: Metadata = { title: "Đặt mật khẩu mới" };

export default function ResetPasswordPage() {
  return (
    <div className="mx-auto flex w-full max-w-sm flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Đặt mật khẩu mới</h1>
      <Suspense fallback={<p className="opacity-70">Đang tải…</p>}>
        <ResetView />
      </Suspense>
    </div>
  );
}

async function ResetView() {
  // Đường dẫn trong thư đã đăng nhập người dùng trước khi tới đây; ai chưa đăng nhập thì được đưa về trang đăng nhập.
  const user = await requireUser();
  return (
    <>
      <p className="text-sm opacity-70">Tài khoản: <span className="break-all">{user.email ?? "không có email"}</span></p>
      <ResetForm />
    </>
  );
}
