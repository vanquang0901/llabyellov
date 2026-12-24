import { NextResponse } from "next/server";

export type ApiErrorBody = { error: { code: string; message: string } };

/** Ném trong handler để trả lỗi có chủ đích, ví dụ: throw new ApiError(404, "not_found", "..."). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Mặc định no-store; route nào cache được thì tự truyền Cache-Control. */
function json(body: unknown, init?: ResponseInit) {
  const response = NextResponse.json(body, init);
  if (!response.headers.has("Cache-Control")) {
    response.headers.set("Cache-Control", "no-store");
  }
  return response;
}

export function ok<T>(data: T, init?: ResponseInit) {
  return json({ data }, init);
}

export function fail({ status, code, message }: ApiError) {
  return json({ error: { code, message } } satisfies ApiErrorBody, { status });
}
