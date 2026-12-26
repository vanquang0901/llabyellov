"use client";

import Link from "next/link";
import { useActionState } from "react";
import { ROUTES } from "@/config/routes";
import { updatePassword, type NewPasswordState } from "@/lib/auth/actions";
import { ACCOUNT_LIMITS } from "@/lib/auth/validation";

const initialState: NewPasswordState = {};
const inputClass =
  "rounded-md border border-foreground/20 bg-transparent px-3 py-2 font-normal outline-offset-2 focus-visible:outline-2";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium";

export function ResetForm() {
  const [state, formAction, isPending] = useActionState(updatePassword, initialState);
  const { min } = ACCOUNT_LIMITS.password;

  if (state.isDone) {
    return (
      <div role="status" className="flex flex-col gap-3 rounded-md border border-foreground/20 p-4 text-sm">
        <p className="font-medium">Đã đổi mật khẩu</p>
        <p className="opacity-80">Từ lần sau, hãy đăng nhập bằng mật khẩu mới. Bạn vẫn đang đăng nhập trên trình duyệt này.</p>
        <div className="flex flex-wrap gap-3">
          <Link href={ROUTES.match} className="rounded-md bg-foreground px-4 py-2 font-medium text-background hover:opacity-90">Vào trận</Link>
          <Link href={ROUTES.dashboard} className="rounded-md border border-current px-4 py-2 font-medium hover:opacity-70">Hồ sơ</Link>
        </div>
      </div>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <label className={labelClass}>
        Mật khẩu mới
        <input
          type="password"
          name="password"
          autoComplete="new-password"
          minLength={min}
          required
          aria-describedby="new-password-hint"
          className={inputClass}
        />
        <span id="new-password-hint" className="font-normal opacity-70">Ít nhất {min} ký tự.</span>
      </label>
      <label className={labelClass}>
        Nhập lại mật khẩu mới
        <input type="password" name="confirm" autoComplete="new-password" minLength={min} required className={inputClass} />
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
        {isPending ? "Đang lưu…" : "Lưu mật khẩu mới"}
      </button>
    </form>
  );
}
