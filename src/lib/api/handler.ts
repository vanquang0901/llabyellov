import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { unstable_rethrow } from "next/navigation";
import type { NextRequest } from "next/server";
import { getSessionUser, type SessionUser } from "@/lib/auth/session";
import type { Database } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import { ApiError, fail } from "./response";

type BaseContext = { params: Promise<unknown> };
type Handler<C> = (request: NextRequest, context: C) => Promise<Response>;
type PrivateContext = { user: SessionUser; supabase: SupabaseClient<Database> };

/** API ai cũng gọi được. Lỗi được chuẩn hoá thành `{ error: { code, message } }`. */
export function publicRoute<C extends BaseContext = BaseContext>(
  handler: Handler<C>,
): Handler<C> {
  return async (request, context) => {
    try {
      return await handler(request, context);
    } catch (error) {
      unstable_rethrow(error);
      if (error instanceof ApiError) return fail(error);

      console.error(`${request.method} ${request.nextUrl.pathname}`, error);
      return fail(new ApiError(500, "internal_error", "Đã có lỗi xảy ra."));
    }
  };
}

/** API cần đăng nhập: trả 401 nếu chưa có session, ngược lại truyền sẵn `user` và `supabase`. */
export function privateRoute<C extends BaseContext = BaseContext>(
  handler: Handler<C & PrivateContext>,
): Handler<C> {
  return publicRoute<C>(async (request, context) => {
    const user = await getSessionUser();
    if (!user) throw new ApiError(401, "unauthorized", "Bạn cần đăng nhập.");

    const supabase = await createClient();
    return handler(request, { ...context, user, supabase });
  });
}
