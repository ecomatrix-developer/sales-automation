"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";
import { Spinner, useAction } from "./client";
import { aiWrite, type WrittenStep } from "@/lib/actions/ai-write";

/**
 * "Write with AI" for a sequence editor. The person describes what they want, picks one step or the whole
 * sequence, and the result is handed to the editor to read and change. Nothing is saved here.
 */
export function AiWriter({ channel, roles, current, existing, days, onWritten, placeholder }: {
  channel: "email" | "linkedin";
  /** One description per step, in order, for example "Connection note" */
  roles: string[];
  /** Index of the step being edited */
  current: number;
  existing: string[];
  days: number[];
  onWritten: (steps: WrittenStep[], from: number) => void;
  placeholder: string;
}) {
  const [request, setRequest] = useState("");
  const [open, setOpen] = useState(false);
  const { run, pending } = useAction();

  const go = (all: boolean) =>
    run(() => aiWrite({ channel, request, roles: all ? roles : [roles[current]], existing: all ? existing : [existing[current]], days: all ? days : [days[current]] }), (r) => r.data && onWritten(r.data, all ? 0 : current));

  if (!open) return <button type="button" className="btn-ghost btn-sm mb-3" onClick={() => setOpen(true)}><Sparkles size={13} /> Write with AI</button>;
  return (
    <div className="mb-3 rounded-xl border border-gold-400/70 bg-gold-100/40 p-3">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-brand-800"><Sparkles size={12} className="mr-1 inline" />Tell the AI what you want</span>
        <button type="button" className="text-xs text-muted" onClick={() => setOpen(false)}>Close</button>
      </div>
      <textarea className="input min-h-20 !text-[13px]" value={request} onChange={(e) => setRequest(e.target.value)} placeholder={placeholder} aria-label="What the AI should write" />
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="btn-gold btn-sm" disabled={pending} onClick={() => go(false)}>{pending ? <Spinner /> : <Sparkles size={13} />} Write this step</button>
        <button type="button" className="btn-ghost btn-sm" disabled={pending} onClick={() => go(true)}>Write all {roles.length} steps</button>
      </div>
      <p className="mt-2 text-[11px] text-muted">It fills the boxes with a draft. Nothing is saved or sent until you save and approve. Merge fields like {"{{first_name}}"} are filled in per person.</p>
    </div>
  );
}
