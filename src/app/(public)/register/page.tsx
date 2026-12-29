import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ROUTES } from "@/config/routes";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = {
  title: "Đăng ký",
  alternates: { canonical: ROUTES.register },
};

export default function RegisterPage({ searchParams }: PageProps<"/register">) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-6 py-16">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Tạo tài khoản</h1>
        <p className="text-sm opacity-70">Tài khoản giữ cấp độ và điểm kinh nghiệm bạn kiếm được sau mỗi trận.</p>
      </div>
      <Suspense fallback={<RegisterForm />}>
        <RegisterFormWithNext searchParams={searchParams} />
      </Suspense>
      <p className="text-sm opacity-70">
        Đã có tài khoản?{" "}
        <Link href={ROUTES.login} className="font-medium underline underline-offset-4">Đăng nhập</Link>
      </p>
    </main>
  );
}

async function RegisterFormWithNext({ searchParams }: Pick<PageProps<"/register">, "searchParams">) {
  const { next } = await searchParams;
  return <RegisterForm next={typeof next === "string" ? next : undefined} />;
}
