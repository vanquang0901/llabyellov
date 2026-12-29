"use client";

import { useActionState } from "react";
import { signUp, type SignUpState } from "@/lib/auth/actions";
import { ACCOUNT_LIMITS } from "@/lib/auth/validation";

const initialState: SignUpState = {};
const inputClass =
  "rounded-md border border-foreground/20 bg-transparent px-3 py-2 font-normal outline-offset-2 focus-visible:outline-2";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium";

export function RegisterForm({ next }: { next?: string }) {
  const [state, formAction, isPending] = useActionState(signUp, initialState);
  const { name, password } = ACCOUNT_LIMITS;

  if (state.sentTo) {
    return (
      <div role="status" className="flex flex-col gap-2 rounded-md border border-foreground/20 p-4 text-sm">
        <p className="font-medium">Kiểm tra hộp thư của bạn</p>
        <p className="opacity-80">
          Chúng tôi đã gửi thư xác nhận tới <span className="font-medium break-all">{state.sentTo}</span>. Bấm đường dẫn trong thư để hoàn tất đăng ký.
        </p>
        <p className="opacity-70">Không thấy thư? Hãy xem cả mục thư rác. Nếu email này đã có tài khoản thì sẽ không có thư mới.</p>
      </div>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {next && <input type="hidden" name="next" value={next} />}
      <label className={labelClass}>
        Tên hiển thị
        <input
          type="text"
          name="displayName"
          autoComplete="nickname"
          defaultValue={state.displayName}
          minLength={name.min}
          maxLength={name.max}
          required
          className={inputClass}
        />
      </label>
      <label className={labelClass}>
        Email
        <input type="email" name="email" autoComplete="email" defaultValue={state.email} required className={inputClass} />
      </label>
      <label className={labelClass}>
        Mật khẩu
        <input
          type="password"
          name="password"
          autoComplete="new-password"
          minLength={password.min}
          required
          aria-describedby="password-hint"
          className={inputClass}
        />
        <span id="password-hint" className="font-normal opacity-70">Ít nhất {password.min} ký tự.</span>
      </label>
      <label className={labelClass}>
        Nhập lại mật khẩu
        <input type="password" name="confirm" autoComplete="new-password" minLength={password.min} required className={inputClass} />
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
        {isPending ? "Đang tạo tài khoản…" : "Tạo tài khoản"}
      </button>
    </form>
  );
}
