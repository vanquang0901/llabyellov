import { privateRoute } from "@/lib/api/handler";
import { ok } from "@/lib/api/response";

/** GET /apis/me: thông tin user đang đăng nhập. */
export const GET = privateRoute(async (_request, { user }) => ok(user));
