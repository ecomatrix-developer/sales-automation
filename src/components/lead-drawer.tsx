"use client";

import { useCallback, useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Field, Modal, Spinner, useAction } from "./client";
import { DraftEditor, Thread } from "./draft-editor";
import { Badge, StageBadge, scoreTone } from "./ui";
import { Linkedin, Mail } from "./icons";
import { doNotContact, getLeadDetail, researchLeads, updateLead } from "@/lib/actions/leads";
import type { Channel } from "@/lib/types";

type Detail = NonNullable<Awaited<ReturnType<typeof getLeadDetail>>>;
type Tab = "details" | Channel | "activity";

const FIELDS = [
  ["first_name", "First name"], ["last_name", "Last name"], ["title", "Job title"], ["company", "Company"],
  ["website", "Website"], ["phone", "Phone"], ["city", "City / region"], ["country", "Country"],
  ["sector", "Sector"], ["building_code", "Building code"],
] as const;

export function LeadDrawer({ leadId, initialTab = "details", onClose }: { leadId: string; initialTab?: Tab; onClose: () => void }) {
  const [detail, setDetail] = useState<Detail | null | undefined>(undefined);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [version, setVersion] = useState(0);
  const { run, pending } = useAction();
  const reload = useCallback(() => getLeadDetail(leadId).then((d) => { setDetail(d); setVersion((v) => v + 1); }), [leadId]);
  useEffect(() => { reload(); }, [reload]);

  const lead = detail?.lead;
  const campaignOf = (id: string | null) => detail?.campaigns.find((c) => c.id === id);

  return (
    <Modal side onClose={onClose} title={lead ? `${lead.first_name} ${lead.last_name}` : "Lead"}>
      {detail === undefined && <div className="flex justify-center py-16"><Spinner /></div>}
      {detail === null && <p className="text-sm text-muted">This lead is not available to you.</p>}
      {detail && lead && (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2 text-sm text-muted">
            <span>{[lead.title, lead.company].filter(Boolean).join(" at ")}</span>
            {lead.score != null && <Badge tone={scoreTone(lead.score)}>Fit {lead.score}{lead.best_campaign ? ` · ${lead.best_campaign}` : ""}</Badge>}
            {lead.email && <span className="flex items-center gap-1"><Mail size={13} /> {lead.email}</span>}
            {lead.linkedin_url && (
              <a className="flex items-center gap-1 text-brand-600 underline" href={lead.linkedin_url} target="_blank" rel="noreferrer"><Linkedin size={13} /> Profile <ExternalLink size={11} /></a>
            )}
          </div>
          <div className="mb-4 flex flex-wrap gap-2">
            {detail.enrollments.map((e) => (
              <span key={e.id} className="flex items-center gap-1.5 rounded-xl border border-brand-100 bg-white/60 px-2.5 py-1.5 text-xs">
                {e.channel === "email" ? <Mail size={12} /> : <Linkedin size={12} />}
                {e.channel === "linkedin" ? "LinkedIn" : `${campaignOf(e.campaign_id)?.code}. ${campaignOf(e.campaign_id)?.name}`}
                <StageBadge stage={e.stage} />
                {e.last_error && <span className="text-red-600">{e.last_error}</span>}
              </span>
            ))}
          </div>

          <div className="mb-4 flex gap-1 border-b border-brand-100" role="tablist">
            {(["details", "email", "linkedin", "activity"] as Tab[]).map((t) => {
              const waiting = detail.drafts.some((d) => d.channel === t);
              return (
                <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`relative -mb-px border-b-2 px-3 py-2 text-sm font-semibold ${tab === t ? "border-gold-500 text-brand-800" : "border-transparent text-muted"}`}>
                  {{ details: "Details", email: "Email conversation", linkedin: "LinkedIn conversation", activity: "Activity" }[t]}
                  {waiting && <span className="ml-1.5 inline-block h-2 w-2 rounded-full bg-gold-500" />}
                </button>
              );
            })}
          </div>

          {tab === "details" && (
            <form
              key={version}
              onSubmit={(ev) => {
                ev.preventDefault();
                const data = Object.fromEntries(new FormData(ev.currentTarget)) as Record<string, string>;
                run(() => updateLead(lead.id, data), reload);
              }}
              className="space-y-3"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                {FIELDS.map(([key, label]) => (
                  <Field key={key} label={label}><input className="input" name={key} defaultValue={lead[key]} disabled={!detail.canEdit} /></Field>
                ))}
              </div>
              <Field label="Personal first line (hook)" hint={lead.hook ? undefined : "Low personalisation: the campaign's default line will be used."}>
                <textarea className="input" name="hook" rows={2} defaultValue={lead.hook} disabled={!detail.canEdit} />
              </Field>
              <Field label="Notes"><textarea className="input" name="notes" rows={3} defaultValue={lead.notes} disabled={!detail.canEdit} /></Field>
              {lead.score_reason && <p className="text-sm text-muted"><b>Why this score:</b> {lead.score_reason}</p>}
              <p className="text-xs text-muted">Source: {lead.source} · Email status: {lead.email_status}</p>
              {detail.canEdit && (
                <div className="flex flex-wrap gap-2">
                  <button className="btn-primary" disabled={pending}>Save changes</button>
                  <button type="button" className="btn-ghost" disabled={pending} onClick={() => run(() => researchLeads([lead.id]), reload)}>{pending && <Spinner />} Research with AI</button>
                  <button type="button" className="btn-danger" disabled={pending} onClick={() => window.confirm("Never contact this person again on either channel?") && run(() => doNotContact(lead.id, "manual"), reload)}>Do not contact</button>
                </div>
              )}
            </form>
          )}

          {(tab === "email" || tab === "linkedin") && (
            <div className="space-y-4">
              <Thread messages={detail.messages.filter((m) => m.channel === tab)} />
              {detail.drafts.filter((d) => d.channel === tab).map((d) => (
                <DraftEditor key={`${d.id}-${version}`} draft={d} canSend={detail.canSend} onDone={reload} />
              ))}
            </div>
          )}

          {tab === "activity" && (
            <ul className="space-y-2 text-sm">
              {detail.activity.length === 0 && <li className="text-muted">Nothing logged yet.</li>}
              {detail.activity.map((a) => (
                <li key={a.id} className="flex justify-between gap-3 border-b border-brand-100/60 pb-2">
                  <span><b>{a.action}</b> {a.detail}</span>
                  <span className="shrink-0 text-xs text-muted">{a.actor} · {a.created_at.slice(0, 10)}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Modal>
  );
}
