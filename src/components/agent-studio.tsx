"use client";

import { useRef, useState } from "react";
import { FileUp, FlaskConical, History, Save, Send, Trash2 } from "lucide-react";
import { ActionButton, Field, Spinner, useAction } from "./client";
import { Select } from "./select";
import { Badge } from "./ui";
import { activatePrompt, deleteDocument, savePrompt, testAgent, toggleDocument, uploadDocument } from "@/lib/actions/workspace";
import { LABELS, type Channel, type KnowledgeDoc, type PromptVersion } from "@/lib/types";

type Turn = { direction: "inbound" | "outbound"; body: string };
const SAMPLES = ["What would a pilot cost?", "Not a priority this quarter.", "Who have you done this for?", "Please remove me from your list."];

export function AgentStudio({ versions, docs, canEdit }: { versions: PromptVersion[]; docs: KnowledgeDoc[]; canEdit: boolean }) {
  const active = versions.find((v) => v.active) ?? versions[0];
  const [prompt, setPrompt] = useState(active?.content ?? "");
  const [note, setNote] = useState("");
  const [channel, setChannel] = useState<Channel>("email");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [message, setMessage] = useState("");
  const [verdict, setVerdict] = useState<{ label: string; reasoning: string; warnings: string[] } | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const { run, pending } = useAction();
  const upload = useAction();

  function test(text: string) {
    if (!text.trim()) return;
    const history: Turn[] = [...turns, { direction: "inbound", body: text }];
    setTurns(history);
    setMessage("");
    run(() => testAgent(channel, history, prompt), (r) => {
      const d = r.data!;
      setVerdict({ label: LABELS[d.label], reasoning: d.reasoning, warnings: d.warnings });
      setTurns([...history, { direction: "outbound", body: d.reply || "(No reply would be drafted.)" }]);
    });
  }

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <div className="space-y-4">
        <section className="glass p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Master prompt</h2>
            <Badge tone="good">Live: version {active?.version} · email and LinkedIn · all campaigns</Badge>
          </div>
          <textarea className="input min-h-[26rem] font-mono !text-[13px] leading-relaxed" value={prompt} onChange={(e) => setPrompt(e.target.value)} disabled={!canEdit} aria-label="Master prompt" />
          {canEdit && (
            <div className="mt-2 flex flex-wrap gap-2">
              <input className="input min-w-48 flex-1" value={note} onChange={(e) => setNote(e.target.value)} placeholder="What changed? (optional)" />
              <button className="btn-primary" disabled={pending || prompt === active?.content} onClick={() => run(() => savePrompt(prompt, note), () => setNote(""))}><Save size={14} /> Publish new version</button>
            </div>
          )}
        </section>

        <section className="glass p-4">
          <h2 className="mb-2 flex items-center gap-2 font-semibold"><History size={16} /> Versions</h2>
          <ul className="max-h-56 space-y-1 overflow-y-auto text-sm">
            {versions.map((v) => (
              <li key={v.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/60">
                <b>v{v.version}</b>
                <span className="min-w-0 flex-1 truncate text-muted">{v.note} · {v.created_by} · {v.created_at.slice(0, 10)}</span>
                <button className="btn btn-sm text-brand-600" onClick={() => setPrompt(v.content)}>View</button>
                {v.active ? <Badge tone="good">live</Badge> : canEdit && <ActionButton className="btn-ghost btn-sm" action={() => activatePrompt(v.id)}>Make live</ActionButton>}
              </li>
            ))}
          </ul>
        </section>
      </div>

      <div className="space-y-4">
        <section className="glass p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-semibold"><FlaskConical size={16} /> Test the agent</h2>
            <div className="flex gap-2">
              <Select className="input !w-auto" value={channel} onChange={(e) => setChannel(e.target.value as Channel)} aria-label="Channel"><option value="email">Email</option><option value="linkedin">LinkedIn</option></Select>
              <button className="btn-ghost btn-sm" onClick={() => { setTurns([]); setVerdict(null); }}>Reset</button>
            </div>
          </div>
          <p className="mb-2 text-xs text-muted">Uses the prompt in the editor (even unpublished) and the enabled documents. Nothing is sent.</p>
          <div className="mb-2 max-h-80 min-h-32 space-y-2 overflow-y-auto rounded-xl bg-white/60 p-3 text-sm">
            {!turns.length && <p className="text-muted">Type what a prospect might say.</p>}
            {turns.map((t, i) => (
              <p key={i} className={`max-w-[88%] rounded-xl border p-2.5 whitespace-pre-wrap ${t.direction === "outbound" ? "ml-auto border-brand-200 bg-brand-50" : "border-slate-200 bg-white"}`}>{t.body}</p>
            ))}
            {pending && <p className="flex justify-end"><Spinner /></p>}
          </div>
          {verdict && (
            <div className="mb-2 text-xs">
              <Badge tone="gold">{verdict.label}</Badge> <span className="text-muted">{verdict.reasoning}</span>
              {verdict.warnings.map((w) => <p key={w} className="font-semibold text-red-700">{w}</p>)}
            </div>
          )}
          <div className="mb-2 flex flex-wrap gap-1.5">
            {SAMPLES.map((s) => <button key={s} className="btn btn-sm border border-brand-200 bg-white/60 text-brand-700" disabled={pending || !canEdit} onClick={() => test(s)}>{s}</button>)}
          </div>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); test(message); }}>
            <input className="input" value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Message from the prospect" disabled={!canEdit} />
            <button className="btn-primary" disabled={pending || !message.trim()}><Send size={14} /> Test</button>
          </form>
        </section>

        <section className="glass p-4">
          <h2 className="mb-2 flex items-center gap-2 font-semibold"><FileUp size={16} /> Knowledge documents</h2>
          <p className="mb-3 text-xs text-muted">The agent may only state facts found in the prompt and these documents.</p>
          <ul className="mb-3 space-y-1.5 text-sm">
            {docs.map((d) => (
              <li key={d.id} className="flex items-center gap-2 rounded-lg bg-white/60 px-2.5 py-1.5">
                <input type="checkbox" checked={d.enabled} disabled={!canEdit} aria-label={`Use ${d.name}`} onChange={(e) => upload.run(() => toggleDocument(d.id, e.target.checked))} />
                <span className="min-w-0 flex-1 truncate">{d.name}</span>
                <span className="text-xs text-muted">{Math.ceil(d.content.length / 1000)}k chars</span>
                {canEdit && <ActionButton className="btn btn-sm text-red-600" confirm={`Remove ${d.name}?`} action={() => deleteDocument(d.id)}><Trash2 size={13} /></ActionButton>}
              </li>
            ))}
            {!docs.length && <li className="text-muted">No documents yet.</li>}
          </ul>
          {canEdit && (
            <form ref={form} className="space-y-2" onSubmit={(e) => { e.preventDefault(); const data = new FormData(e.currentTarget); upload.run(() => uploadDocument(data), () => form.current?.reset()); }}>
              <Field label="Upload PDF, DOCX, TXT, MD or CSV (up to 4 MB)"><input className="input" type="file" name="file" accept=".pdf,.docx,.txt,.md,.csv" /></Field>
              <Field label="…or paste text"><textarea className="input" name="text" rows={3} /></Field>
              <div className="flex gap-2">
                <input className="input" name="name" placeholder="Document name (optional)" />
                <button className="btn-ghost" disabled={upload.pending}>{upload.pending && <Spinner />} Add</button>
              </div>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
