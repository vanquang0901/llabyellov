import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { ROUTES } from "@/config/routes";
import { createClient } from "@/lib/supabase/server";

export type SessionUser = {
  id: string;
  email: string | null;
};

/** User hiện tại, hoặc null nếu chưa đăng nhập. JWT được xác thực ở mỗi request. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) return null;

  return { id: data.claims.sub, email: data.claims.email ?? null };
});

/** Dùng ở mọi page và Server Action private, không chỉ dựa vào proxy.ts. */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect(ROUTES.login);
  return user;
}
