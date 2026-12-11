"use client";

import { useState } from "react";
import { Send, Sparkles, TriangleAlert, X } from "lucide-react";
import { Spinner, useAction, useConfirm } from "./client";
import { rejectDraftAction, rewriteDraftAction, saveDraftAction, sendDraftAction } from "@/lib/actions/replies";
import { LABELS, type Draft } from "@/lib/types";

const QUICK = ["Shorter", "Warmer tone", "Offer a 20-minute call", "Answer their question more directly"];

/** Edit, rewrite with AI, then send. Nothing leaves until Send is clicked. */
export function DraftEditor({ draft, canSend, onDone }: { draft: Draft; canSend: boolean; onDone?: () => void }) {
  const [body, setBody] = useState(draft.body);
  const [subject, setSubject] = useState(draft.subject);
  const [instruction, setInstruction] = useState("");
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const rewrite = (text: string) => run(() => rewriteDraftAction(draft.id, text, body), (r) => { if (r.data) setBody(r.data); setInstruction(""); onDone?.(); });

  return (
    <div className="rounded-xl border border-gold-400/70 bg-gold-100/45 p-3.5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="badge border-gold-400/70 bg-white text-gold-700">Awaiting your approval · {LABELS[draft.label]}</span>
        <span className="text-xs text-muted">{draft.reasoning}</span>
      </div>
      {draft.warnings.map((w) => (
        <p key={w} className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-red-700"><TriangleAlert size={13} /> {w}</p>
      ))}
      {draft.error && <p className="mb-2 text-xs font-semibold text-red-700">Last send failed: {draft.error}</p>}
      {draft.channel === "email" && <input className="input mb-2" value={subject} onChange={(e) => setSubject(e.target.value)} aria-label="Subject" />}
      <textarea className="input min-h-36 leading-relaxed" value={body} onChange={(e) => setBody(e.target.value)} aria-label="Reply" placeholder="Write the reply here" />

      <div className="mt-2 flex flex-wrap gap-1.5">
        {QUICK.map((q) => (
          <button key={q} type="button" className="btn btn-sm border border-brand-200 bg-white/70 text-brand-700" disabled={pending || !body} onClick={() => rewrite(q)}>{q}</button>
        ))}
      </div>
      <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); rewrite(instruction); }}>
        <input className="input" value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="Tell the AI how to change it, e.g. mention our geothermal experience" />
        <button className="btn-ghost" disabled={pending || !instruction.trim()}><Sparkles size={14} /> Rewrite</button>
      </form>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className="btn-success" disabled={pending || !body.trim() || !canSend} onClick={async () => (await confirm("Send this reply now?")) && run(() => sendDraftAction(draft.id, body, subject), onDone)}>
          {pending ? <Spinner /> : <Send size={14} />} Send reply
        </button>
        <button type="button" className="btn-ghost" disabled={pending} onClick={() => run(() => saveDraftAction(draft.id, body, subject), onDone)}>Save draft</button>
        <button type="button" className="btn-danger" disabled={pending} onClick={() => run(() => rejectDraftAction(draft.id), onDone)}><X size={14} /> Reject</button>
        {!canSend && <span className="text-xs text-muted">Only a super admin can send.</span>}
      </div>
    </div>
  );
}

export function Thread({ messages }: { messages: { id: string; direction: string; subject: string; body: string; author: string; created_at: string }[] }) {
  if (!messages.length) return <p className="py-6 text-center text-sm text-muted">No messages on this channel yet.</p>;
  const AUTHOR: Record<string, string> = { sequence: "Sequence", ai_approved: "AI draft, approved", human: "Sent by hand", lead: "Lead" };
  return (
    <ul className="space-y-3">
      {messages.map((m) => (
        <li key={m.id} className={`max-w-[88%] rounded-2xl border p-3 text-sm ${m.direction === "outbound" ? "ml-auto border-brand-200 bg-brand-50/90" : "border-slate-200 bg-white"}`}>
          {m.subject && <p className="mb-1 text-xs font-semibold text-brand-700">{m.subject}</p>}
          <p className="whitespace-pre-wrap leading-relaxed">{m.body}</p>
          <p className="mt-1.5 text-[11px] text-muted">{AUTHOR[m.author] ?? m.author} · {new Date(m.created_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</p>
        </li>
      ))}
    </ul>
  );
}
