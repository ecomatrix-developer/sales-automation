"use client";

import { useState } from "react";
import { Check, Plus, Save, Trash2 } from "lucide-react";
import { Field, Spinner, useAction, useConfirm } from "./client";
import { Select } from "./select";
import { saveSequence } from "@/lib/actions/leadgen";
import { mergeVars, serviceFor } from "@/lib/merge";
import type { Campaign, Lead, LinkedinSequence, Settings } from "@/lib/types";

const FIELDS = ["first_name", "company", "hook", "city_or_region", "sector", "service", "campaign_one_liner", "proof_line"];
const fill = (t: string, v: Record<string, string>) => t.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => v[k] ?? "").replace(/\n{3,}/g, "\n\n");

export function SequenceEditor({ settings, campaigns, samples, canEdit }: { settings: Settings; campaigns: Campaign[]; samples: Lead[]; canEdit: boolean }) {
  const [seq, setSeq] = useState<LinkedinSequence>(settings.linkedin_sequence);
  const [step, setStep] = useState(0);
  const [sampleId, setSampleId] = useState(samples[0]?.id ?? "");
  const [dirty, setDirty] = useState(false);
  const { run, pending } = useAction();
  const confirm = useConfirm();

  const touches = [{ day: 0, body: seq.note }, ...seq.messages];
  const index = Math.min(step, touches.length - 1);
  const current = touches[index];
  const sample = samples.find((s) => s.id === sampleId);
  const vars: Record<string, string> = sample ? mergeVars(sample, serviceFor(sample, campaigns), settings) : {};
  const label = (i: number) => (i === 0 ? "Connection note" : `Message ${i}`);

  const change = (next: LinkedinSequence) => {
    setSeq(next);
    setDirty(true);
  };
  const update = (patch: { day?: number; body?: string }) =>
    change(index === 0 ? { ...seq, note: patch.body ?? seq.note } : { ...seq, messages: seq.messages.map((m, i) => (i === index - 1 ? { ...m, ...patch } : m)) });
  const save = (approve: boolean) => run(() => saveSequence(seq, approve), () => setDirty(false));

  return (
    <div className="space-y-4">
      {canEdit && (
        <div className="glass flex flex-wrap items-center gap-2 p-3">
          <button className="btn-ghost" disabled={pending || !dirty} onClick={() => save(false)}>{pending ? <Spinner /> : <Save size={14} />} Save draft</button>
          <button className="btn-gold" disabled={pending || (!dirty && settings.linkedin_sequence_approved)} onClick={async () => (await confirm("Approve these LinkedIn messages for sending?")) && save(true)}><Check size={14} /> Save and approve</button>
          {dirty && <span className="text-xs font-semibold text-amber-700">Unsaved changes. Saving without approval stops LinkedIn sending.</span>}
        </div>
      )}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <fieldset disabled={!canEdit} className="glass min-w-0 p-4">
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            {touches.map((_, i) => (
              <button type="button" key={i} onClick={() => setStep(i)} className={`btn btn-sm ${i === index ? "bg-brand-600 text-white" : "border border-brand-200 bg-white/60 text-brand-700"}`}>{label(i)}</button>
            ))}
            <button type="button" className="btn btn-sm text-brand-600" disabled={seq.messages.length >= 6} onClick={() => { change({ ...seq, messages: [...seq.messages, { day: 7, body: "Hi {{first_name}}, " }] }); setStep(touches.length); }}><Plus size={13} /> Message</button>
          </div>
          <p className="mb-2 text-xs text-muted">{index === 0 ? "Sent with the connection request." : index === 1 ? "Sent a few hours after they accept." : "Sent if there is still no reply."}</p>
          {index > 1 && (
            <div className="mb-2 w-40"><Field label="Days after accept"><input className="input" type="number" min={1} value={current.day} onChange={(e) => update({ day: Number(e.target.value) })} /></Field></div>
          )}
          <textarea className="input min-h-64 font-mono !text-[13px] leading-relaxed" value={current.body} onChange={(e) => update({ body: e.target.value })} aria-label={label(index)} />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            {index === 0 ? (
              <span className={fill(current.body, vars).length > 300 ? "font-bold text-red-600" : ""}>{fill(current.body, vars).length}/300 characters when filled in{settings.linkedin_send_note ? "" : ". Notes are off in Settings, so invitations go without one."}</span>
            ) : <span>{current.body.length} characters</span>}
            {index > 0 && seq.messages.length > 1 && (
              <button type="button" className="text-red-600" onClick={() => { change({ ...seq, messages: seq.messages.filter((_, i) => i !== index - 1) }); setStep(index - 1); }}><Trash2 size={12} className="inline" /> Remove</button>
            )}
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            {FIELDS.map((f) => <button type="button" key={f} className="rounded-md border border-brand-200 bg-white/60 px-1.5 py-0.5 font-mono text-[11px] text-brand-700" onClick={() => update({ body: `${current.body}{{${f}}}` })}>{`{{${f}}}`}</button>)}
          </div>
        </fieldset>

        <div className="glass min-w-0 p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Preview</h2>
            <Select className="input !w-auto max-w-full" value={sampleId} onChange={(e) => setSampleId(e.target.value)} aria-label="Preview for">
              {samples.map((s) => <option key={s.id} value={s.id}>{s.first_name} {s.last_name} · {s.company}</option>)}
              {!samples.length && <option value="">No leads yet</option>}
            </Select>
          </div>
          <p className="rounded-xl border border-white bg-white p-4 text-sm leading-relaxed whitespace-pre-wrap">{fill(current.body, vars)}</p>
          <p className="mt-2 text-xs text-muted">Service wording follows each person&apos;s matched service, so one sequence reads correctly for everyone.</p>
        </div>
      </div>
    </div>
  );
}
