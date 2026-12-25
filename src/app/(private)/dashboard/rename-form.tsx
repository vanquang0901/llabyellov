"use client";

import { useActionState } from "react";
import { updateDisplayName, type RenameState } from "@/lib/auth/actions";
import { ACCOUNT_LIMITS } from "@/lib/auth/validation";

export function RenameForm({ displayName }: { displayName: string }) {
  const [state, formAction, isPending] = useActionState<RenameState, FormData>(updateDisplayName, { displayName });
  const { min, max } = ACCOUNT_LIMITS.name;
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <label htmlFor="display-name" className="text-sm font-medium">Tên hiển thị</label>
      <div className="flex flex-wrap gap-2">
        <input
          id="display-name"
          type="text"
          name="displayName"
          autoComplete="nickname"
          defaultValue={state.displayName ?? displayName}
          minLength={min}
          maxLength={max}
          required
          className="min-w-0 flex-1 rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-offset-2 focus-visible:outline-2"
        />
        <button
          type="submit"
          disabled={isPending}
          className="rounded-md border border-current px-4 py-2 font-medium hover:opacity-70 disabled:opacity-50"
        >
          {isPending ? "Đang lưu…" : "Lưu tên"}
        </button>
      </div>
      {state.error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{state.error}</p>}
      {state.isSaved && !isPending && <p role="status" className="text-sm opacity-70">Đã lưu.</p>}
    </form>
  );
}
