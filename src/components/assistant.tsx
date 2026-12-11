"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Bot, Send, X } from "lucide-react";
import { Spinner } from "./client";
import type { ChatTurn } from "@/lib/services/assistant";

const SUGGESTIONS = ["How do I send my first email?", "How do I start LinkedIn outreach?", "Why is nothing being sent?", "What should I do next?"];

/** Bold text and in-app page links; everything else stays as written. */
const PARTS = /(\*\*[^*]+\*\*|\/(?:dashboard|guide|lead-generator|icp|generated|leads|automation|inbox|campaigns|linkedin-sequence|reply-agent|accounts|suppression|settings)(?:\?channel=(?:email|linkedin))?)/g;

function Rich({ text, onNavigate }: { text: string; onNavigate: () => void }) {
  return text.split(PARTS).map((part, i) => {
    if (!part) return null;
    if (i % 2 === 0) return part.replace(/`/g, "");
    if (part.startsWith("**")) return <b key={i}><Rich text={part.slice(2, -2)} onNavigate={onNavigate} /></b>;
    return <Link key={i} href={part} onClick={onNavigate} className="font-semibold text-brand-600 underline">{part}</Link>;
  });
}

export function Assistant() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [turns, open]);

  async function ask(question: string) {
    if (!question.trim() || busy) return;
    const history: ChatTurn[] = [...turns, { role: "user", content: question.trim().slice(0, 2000) }];
    setTurns([...history, { role: "assistant", content: "" }]);
    setDraft("");
    setBusy(true);
    const show = (content: string) => setTurns([...history, { role: "assistant", content }]);
    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path, messages: history.slice(-12).map((t) => ({ ...t, content: t.content.slice(0, 6000) || "…" })) }),
      });
      const reader = res.body?.getReader();
      if (!reader) throw new Error();
      const decoder = new TextDecoder();
      let answer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        answer += decoder.decode(value, { stream: true });
        show(answer);
      }
    } catch {
      show("I could not reach the server. Please try again.");
    }
    setBusy(false);
  }

  if (!open)
    return (
      <button data-tour="assistant" className="btn-primary fixed right-4 bottom-4 z-[55] !rounded-full !px-4 !py-3 shadow-lg shadow-brand-900/30" onClick={() => setOpen(true)}>
        <Bot size={18} className="text-gold-400" /> Help
      </button>
    );

  return (
    <section aria-label="Help assistant" className="glass-strong fixed right-4 bottom-4 z-[55] flex h-[min(560px,calc(100vh-2rem))] w-[min(400px,calc(100vw-2rem))] flex-col overflow-hidden !bg-white/95">
      <header className="flex items-center gap-2 border-b border-brand-100 px-4 py-3">
        <Bot size={18} className="text-brand-600" />
        <h2 className="mr-auto text-sm font-semibold">Help assistant</h2>
        {turns.length > 0 && <button className="btn btn-sm text-muted" disabled={busy} onClick={() => setTurns([])}>New chat</button>}
        <button className="btn btn-sm text-muted" aria-label="Close help" onClick={() => setOpen(false)}><X size={15} /></button>
      </header>
      <div className="flex-1 space-y-3 overflow-y-auto p-4 text-sm" aria-live="polite">
        {!turns.length && (
          <>
            <p className="text-muted">Ask me how to do anything in this tool. I explain; I never send or change anything.</p>
            <div className="flex flex-col items-start gap-2">
              {SUGGESTIONS.map((s) => <button key={s} className="btn-ghost btn-sm !whitespace-normal text-left" onClick={() => ask(s)}>{s}</button>)}
              <Link href="/guide" onClick={() => setOpen(false)} className="text-xs font-semibold text-brand-600 underline">Or take the guided tour</Link>
            </div>
          </>
        )}
        {turns.map((t, i) => (
          <div key={i} className={t.role === "user" ? "ml-8 rounded-2xl bg-brand-600 px-3 py-2 text-white" : "mr-4 rounded-2xl bg-brand-50 px-3 py-2 leading-relaxed whitespace-pre-wrap"}>
            {t.role === "user" ? t.content : t.content ? <Rich text={t.content} onNavigate={() => setOpen(false)} /> : <Spinner />}
          </div>
        ))}
        <div ref={end} />
      </div>
      <form className="flex gap-2 border-t border-brand-100 p-3" onSubmit={(e) => { e.preventDefault(); ask(draft); }}>
        <input className="input" autoFocus placeholder="Type your question" aria-label="Your question" maxLength={2000} value={draft} onChange={(e) => setDraft(e.target.value)} />
        <button className="btn-primary" disabled={busy || !draft.trim()} aria-label="Send question"><Send size={15} /></button>
      </form>
    </section>
  );
}
