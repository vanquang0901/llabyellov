import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ROUTES } from "@/config/routes";
import { RESET_FAILED, RESET_FAILED_TEXT } from "@/lib/auth/validation";
import { ForgotForm } from "./forgot-form";

export const metadata: Metadata = {
  title: "Quên mật khẩu",
  alternates: { canonical: ROUTES.forgotPassword },
};

export default function ForgotPasswordPage({ searchParams }: PageProps<"/forgot-password">) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-6 py-16">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Quên mật khẩu</h1>
        <p className="text-sm opacity-70">Nhập email của tài khoản, chúng tôi gửi cho bạn đường dẫn để đặt mật khẩu mới.</p>
      </div>
      <Suspense fallback={null}>
        <Notice searchParams={searchParams} />
      </Suspense>
      <ForgotForm />
      <p className="text-sm opacity-70">
        Nhớ ra rồi?{" "}
        <Link href={ROUTES.login} className="font-medium underline underline-offset-4">Đăng nhập</Link>
      </p>
    </main>
  );
}

/** Báo khi đường dẫn trong thư trước đó không dùng được. Tách riêng để biểu mẫu không phải chờ đọc đường dẫn. */
async function Notice({ searchParams }: Pick<PageProps<"/forgot-password">, "searchParams">) {
  const { notice } = await searchParams;
  if (notice !== RESET_FAILED) return null;
  return <p role="status" className="rounded-md border border-red-600/40 px-3 py-2 text-sm">{RESET_FAILED_TEXT}</p>;
}
