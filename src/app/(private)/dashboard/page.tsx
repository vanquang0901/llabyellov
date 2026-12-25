import type { Metadata } from "next";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Dashboard" };

export default function DashboardPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
      <Suspense fallback={<p className="mt-4 opacity-70">Đang tải…</p>}>
        <Welcome />
      </Suspense>
    </>
  );
}

async function Welcome() {
  const user = await requireUser();
  return <p className="mt-4 opacity-70">Xin chào, {user.email ?? user.id}</p>;
}
