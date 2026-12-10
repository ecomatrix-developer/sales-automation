"use client";

import { useActionState } from "react";
import { Field, Spinner } from "./client";
import type { Result } from "@/lib/actions/result";

export function AuthForm({ action, submit, fields = [], hidden = {} }: {
  action: (prev: Result | null, form: FormData) => Promise<Result>;
  submit: string;
  fields?: { name: string; label: string; type: string; autoComplete: string }[];
  hidden?: Record<string, string>;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <form action={formAction} className="space-y-3">
      {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {fields.map((f) => (
        <Field key={f.name} label={f.label}>
          <input className="input" name={f.name} type={f.type} autoComplete={f.autoComplete} required />
        </Field>
      ))}
      {state && <p role="alert" className={`text-sm font-semibold ${state.ok ? "text-emerald-700" : "text-red-700"}`}>{state.message}</p>}
      <button className="btn-primary w-full !py-2.5" disabled={pending}>{pending && <Spinner />} {submit}</button>
    </form>
  );
}
