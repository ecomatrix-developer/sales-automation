"use client";

import { AiWriter } from "./ai-writer";
import { dayFromNow } from "@/lib/time";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Pause, Play, Plus, Save, Trash2 } from "lucide-react";
import { TimeSelect } from "./select";
import { ActionButton, Field, Modal, Spinner, useAction, useConfirm } from "./client";
import { campaignAction, createCampaign, deleteCampaign, saveCampaign } from "@/lib/actions/workspace";
import { mergeVars } from "@/lib/merge";
import { zoneLabel } from "@/lib/schedule";
import type { Campaign, Lead, Settings } from "@/lib/types";

const FIELDS = ["first_name", "company", "hook", "city_or_region", "sector", "code", "sender_signature", "service", "campaign_one_liner", "proof_line"];
const fill = (t: string, v: Record<string, string>) => t.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => v[k] ?? "").replace(/\n{3,}/g, "\n\n");

export function CampaignEditor({ initial, mailboxes, settings, sample, issues, canEdit }: {
  initial: Campaign; mailboxes: { external_id: string; name: string }[]; settings: Settings; sample: Lead | null; issues: string[]; canEdit: boolean;
}) {
  const [c, setC] = useState(initial);
  const [step, setStep] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [times, setTimes] = useState(settings.campaign_times[initial.id] ?? { from: settings.window_start, to: settings.window_end });
  const changeTimes = (patch: Partial<typeof times>) => { setTimes((t) => ({ ...t, ...patch })); setDirty(true); };
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const router = useRouter();
  const set = (patch: Partial<Campaign>) => { setC((x) => ({ ...x, ...patch })); setDirty(true); };

  const touches = c.steps;
  const index = Math.min(step, touches.length - 1);
  const current = touches[index];
  const vars: Record<string, string> = sample ? mergeVars(sample, c, settings) : {};

  const update = (patch: { day?: number; body?: string }) => set({ steps: c.steps.map((s, i) => (i === index ? { ...s, ...patch } : s)) });
  function addStep() {
    set({ steps: [...c.steps, { day: (touches.at(-1)?.day ?? 0) + 5, subject: "", body: "Hi {{first_name}},\n\n\n\n{{sender_signature}}" }] });
    setStep(touches.length);
  }
  function removeStep() {
    set({ steps: c.steps.filter((_, i) => i !== index) });
    setStep(Math.max(0, index - 1));
  }

  const label = (i: number) => `Email ${i + 1}`;
  // Where each email lands if the campaign starts today.
  const when = (i: number) => (i === 0 ? "start day" : dayFromNow((touches[i].day - touches[0].day) * 1));
  const roles = touches.map((_, i) => (i === 0 ? "Email 1: the first cold email, with a subject line; no links" : `Email ${i + 1}: a follow-up in the same thread, a new angle and a light ask`));
  const written = (steps: { day: number; subject: string; body: string }[], from: number) => {
    const next = c.steps.map((st, i) => {
      const w = steps[i - from];
      return w ? { ...st, body: w.body, day: i > 0 && steps.length > 1 ? Math.max(c.steps[i - 1].day + 1, Math.round(w.day)) : st.day } : st;
    });
    set({ steps: next, ...(from === 0 && steps[0]?.subject ? { subjects: [steps[0].subject, ...c.subjects.slice(1)] } : {}) });
  };

  return (
    <div className="space-y-4">
      {canEdit && (
        <div className="glass flex flex-wrap items-center gap-2 p-3">
          <button className="btn-primary" disabled={pending || !dirty} onClick={() => run(() => saveCampaign(c.id, c, times), () => setDirty(false))}>{pending ? <Spinner /> : <Save size={14} />} Save changes</button>
          {initial.status !== "draft" && <span className="text-xs text-muted">Saving updates Instantly straight away.</span>}
          {initial.status === "draft" && <ActionButton disabled={dirty} action={() => campaignAction(c.id, "approve")} confirm="Approve this copy and send the campaign to Instantly? No email goes out until you start leads on the board."><Check size={14} /> Approve and sync</ActionButton>}
          {initial.status === "active" && <ActionButton action={() => campaignAction(c.id, "pause")}><Pause size={14} /> Pause</ActionButton>}
          {initial.status === "paused" && <ActionButton action={() => campaignAction(c.id, "activate")}><Play size={14} /> Resume</ActionButton>}
          {dirty && <span className="text-xs font-semibold text-amber-700">Unsaved changes</span>}
          <button className="btn btn-sm ml-auto text-red-600" disabled={pending} onClick={async () => (await confirm("Delete this campaign here and in Instantly? Its leads are removed from Instantly and the board, but stay in All leads.")) && run(() => deleteCampaign(c.id), () => router.push("/campaigns"))}><Trash2 size={13} /> Delete campaign</button>
        </div>
      )}
      {initial.status !== "draft" && (
        <p className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-amber-900">
          <b>Already in Instantly.</b> The campaign name is fixed. Changes to the emails, days, mailboxes and limits apply to emails not sent yet; emails already sent cannot be changed.
        </p>
      )}
      {issues.length > 0 && (
        <ul className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-amber-900">
          <li className="font-semibold">Before this campaign can launch:</li>
          {issues.map((i) => <li key={i}>• {i}</li>)}
        </ul>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        <fieldset disabled={!canEdit} className="glass min-w-0 p-4">
          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            {touches.map((t, i) => (
              <button type="button" key={i} onClick={() => setStep(i)} className={`btn btn-sm ${i === index ? "bg-brand-600 text-white" : "border border-brand-200 bg-white/60 text-brand-700"}`}>
                {label(i)} <span className="opacity-70">· day {t.day} · {when(i)}</span>
              </button>
            ))}
            <button type="button" className="btn btn-sm text-brand-600" onClick={addStep}><Plus size={13} /> Step</button>
          </div>

          {canEdit && <AiWriter channel="email" roles={roles} current={index} existing={touches.map((t) => t.body)} days={touches.map((t) => t.day)} onWritten={written} placeholder="For example: introduce our HVAC load calculation support to mechanical engineering firms in Texas; mention we work as an extension of their team and offer a sample." />}
          {index === 0 && (
            <div className="mb-3 space-y-2">
              <span className="label">Subject lines (two or more are A/B tested)</span>
              {[...c.subjects, ...(c.subjects.length < 2 ? [""] : [])].map((s, i) => (
                <input key={i} className="input" value={s} onChange={(e) => { const next = [...c.subjects]; next[i] = e.target.value; set({ subjects: next }); }} placeholder={`Subject ${i + 1}`} />
              ))}
            </div>
          )}
          {index > 0 && <p className="mb-2 text-xs text-muted">Sent as a reply in the email 1 thread (&quot;Re:&quot;).</p>}

          {current && (
            <>
              {index > 0 && (
                <div className="mb-2 w-56"><Field label={`Send on day (≈ ${when(index)})`}><input className="input" type="number" min={1} value={current.day} onChange={(e) => update({ day: Number(e.target.value) })} /></Field></div>
              )}
              <textarea className="input min-h-80 font-mono !text-[13px] leading-relaxed" value={current.body} onChange={(e) => update({ body: e.target.value })} aria-label={label(index)} />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                <span>{current.body.replace(/\{\{.*?\}\}/g, "x").split(/\s+/).filter(Boolean).length} words</span>
                {c.steps.length > 1 && <button type="button" className="text-red-600" onClick={removeStep}><Trash2 size={12} className="inline" /> Remove step</button>}
              </div>
              <div className="mt-2 flex flex-wrap gap-1">
                {FIELDS.map((f) => <button type="button" key={f} className="rounded-md border border-brand-200 bg-white/60 px-1.5 py-0.5 font-mono text-[11px] text-brand-700" onClick={() => update({ body: `${current.body}{{${f}}}` })}>{`{{${f}}}`}</button>)}
              </div>
            </>
          )}
        </fieldset>

        <div className="glass min-w-0 p-4">
          <h2 className="mb-2 font-semibold">Preview {sample && <span className="text-sm font-normal text-muted">for {sample.first_name} at {sample.company}</span>}</h2>
          <div className="rounded-xl border border-white bg-white p-4 text-sm">
            {index === 0 && <p className="mb-3 border-b border-brand-100 pb-2 font-semibold">{fill(c.subjects[0] ?? "", vars)}</p>}
            <p className="leading-relaxed whitespace-pre-wrap">{current ? fill(current.body, vars) : ""}</p>
          </div>
        </div>
      </div>

      <fieldset disabled={!canEdit} className="glass grid gap-3 p-4 md:grid-cols-2">
        <h2 className="font-semibold md:col-span-2">Campaign settings</h2>
        <Field label="Name"><input className="input" value={c.name} onChange={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Tracking name" hint={initial.status === "draft" ? "Any name you like. It is the campaign name shown in Instantly. Fixed once approved." : "Fixed after approval, so reports and Instantly keep matching."}><input className="input" value={c.tracking_name} disabled={initial.status !== "draft"} onChange={(e) => set({ tracking_name: e.target.value })} /></Field>
        <Field label="Audience"><input className="input" value={c.audience} onChange={(e) => set({ audience: e.target.value })} /></Field>
        <Field label="Default first line" hint="Used when a lead has no personal hook."><input className="input" value={c.default_hook} onChange={(e) => set({ default_hook: e.target.value })} /></Field>
        <Field label="Default sector"><input className="input" value={c.sector_default} onChange={(e) => set({ sector_default: e.target.value })} /></Field>
        <Field label="Default building code"><input className="input" value={c.code_default} onChange={(e) => set({ code_default: e.target.value })} /></Field>
        <Field label="Signature for this campaign" hint="Replaces {{sender_signature}}. Leave empty to sign with the owner name only.">
          <div className="space-y-1.5">
            <textarea className="input min-h-20" value={c.signature} onChange={(e) => set({ signature: e.target.value })} placeholder="Anup Rathi&#10;Founder & CEO, Ecomatrix Engineering&#10;+1 (204) 894 0387 · ecomatrix.io" />
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-ghost btn-sm" onClick={() => set({ signature: "" })}>Name only</button>
              <button type="button" className="btn-ghost btn-sm" onClick={() => set({ signature: `${settings.owner_name}\nFounder & CEO, Ecomatrix Engineering\necomatrix.io\nIf this isn't relevant, reply "no thanks" and I won't write again.` })}>Name, title and website</button>
            </div>
          </div>
        </Field>
        <Field label="LinkedIn follow-up line" hint="Fills {{proof_line}} for people matched to this service."><input className="input" value={c.proof_line} onChange={(e) => set({ proof_line: e.target.value })} /></Field>
        <div>
          <span className="label">Send emails between</span>
          <div className="grid grid-cols-2 gap-2">
            <TimeSelect aria-label="Send from" value={times.from} onChange={(from) => changeTimes({ from })} />
            <TimeSelect aria-label="Send until" value={times.to} onChange={(to) => changeTimes({ to })} />
          </div>
          <p className="mt-1 text-xs text-muted">{zoneLabel(settings.timezone)}. Every email in this campaign, follow-ups included, goes in these hours. Instantly spaces them out, so allow at least two hours.</p>
        </div>
        <Field label="Daily limit for this campaign" hint={`Workspace limit: ${settings.email_daily_limit}`}><input className="input" type="number" min={1} max={100} value={c.daily_limit} onChange={(e) => set({ daily_limit: Number(e.target.value) })} /></Field>
            <div>
              <span className="label">Sending mailboxes (from Instantly)</span>
              {!mailboxes.length && <p className="text-sm text-muted">None yet. Sync accounts on the Accounts page.</p>}
              {mailboxes.map((m) => (
                <label key={m.external_id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={c.sender_emails.includes(m.external_id)} onChange={(e) => set({ sender_emails: e.target.checked ? [...c.sender_emails, m.external_id] : c.sender_emails.filter((x) => x !== m.external_id) })} />
                  {m.external_id} <span className="text-muted">{m.name}</span>
                </label>
              ))}
            </div>
      </fieldset>
    </div>
  );
}

export function NewCampaign() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [audience, setAudience] = useState("");
  const [service, setService] = useState("");
  const { run, pending } = useAction();
  const router = useRouter();
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button className="btn-gold" onClick={() => setOpen(true)}><Plus size={14} /> New campaign</button>
      {open && (
        <Modal title="New email campaign" onClose={close}>
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => createCampaign(name, audience, service), (r) => router.push(`/campaigns/${r.data}`)); }}>
            <Field label="Campaign name"><input className="input" required value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field label="Who it targets"><input className="input" value={audience} onChange={(e) => setAudience(e.target.value)} placeholder="e.g. Mechanical consultants in Ontario" /></Field>
            <Field label="Service offered" hint="Fills {{service}} in the emails."><input className="input" required value={service} onChange={(e) => setService(e.target.value)} placeholder="e.g. energy modelling" /></Field>
            <button className="btn-primary" disabled={pending}>{pending && <Spinner />} Create campaign</button>
          </form>
        </Modal>
      )}
    </>
  );
}
