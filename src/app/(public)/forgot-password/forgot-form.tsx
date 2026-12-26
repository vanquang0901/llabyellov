"use client";

import { useActionState } from "react";
import { requestPasswordReset, type ResetRequestState } from "@/lib/auth/actions";

const initialState: ResetRequestState = {};

export function ForgotForm() {
  const [state, formAction, isPending] = useActionState(requestPasswordReset, initialState);

  if (state.sentTo) {
    return (
      <div role="status" className="flex flex-col gap-2 rounded-md border border-foreground/20 p-4 text-sm">
        <p className="font-medium">Kiểm tra hộp thư của bạn</p>
        <p className="opacity-80">
          Nếu <span className="font-medium break-all">{state.sentTo}</span> có tài khoản, thư đặt lại mật khẩu đang trên đường tới. Hãy mở đường dẫn trong thư trên chính trình duyệt này.
        </p>
        <p className="opacity-70">Không thấy thư? Hãy xem cả mục thư rác, hoặc thử lại sau ít phút.</p>
      </div>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        Email
        <input
          type="email"
          name="email"
          autoComplete="email"
          defaultValue={state.email}
          required
          className="rounded-md border border-foreground/20 bg-transparent px-3 py-2 font-normal outline-offset-2 focus-visible:outline-2"
        />
      </label>
      {state.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={isPending}
        className="rounded-md bg-foreground px-4 py-2.5 font-medium text-background hover:opacity-90 disabled:opacity-50"
      >
        {isPending ? "Đang gửi…" : "Gửi thư đặt lại mật khẩu"}
      </button>
    </form>
  );
}
