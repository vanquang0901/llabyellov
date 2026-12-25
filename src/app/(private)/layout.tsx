import type { Metadata } from "next";
import Link from "next/link";
import { ROUTES } from "@/config/routes";
import { siteConfig } from "@/config/site";
import { signOut } from "@/lib/auth/actions";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

// Layout không chạy lại khi chuyển trang, nên việc kiểm tra đăng nhập nằm ở
// proxy.ts và requireUser() trong từng page, không đặt ở đây.
export default function PrivateLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <header className="flex items-center justify-between border-b border-foreground/10 px-6 py-3">
        <Link href={ROUTES.dashboard} className="font-semibold">
          {siteConfig.name}
        </Link>
        <form action={signOut}>
          <button type="submit" className="text-sm opacity-70 hover:opacity-100">
            Đăng xuất
          </button>
        </form>
      </header>
      <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-10">
        {children}
      </main>
    </>
  );
}
