"use client";

import { useContext, useMemo, useRef, useState } from "react";
import Papa from "papaparse";
import { Download, Plus, Search, Send, Sparkles, Trash2, Upload } from "lucide-react";
import { Field, Modal, Spinner, useAction, useConfirm, ToastContext } from "./client";
import { Select } from "./select";
import { LeadDrawer } from "./lead-drawer";
import { Badge, Empty, StageBadge, scoreTone } from "./ui";
import { addLead, assignLeads, deleteLeads, importLeads, matchConnections, researchLeads, sendToAutomation } from "@/lib/actions/leads";
import type { Channel, Lead, Stage } from "@/lib/types";
import type { LeadInput } from "@/lib/services/leads";

export interface Row extends Lead {
  stage: Stage | null;
}
type CampaignRef = { id: string; code: string; name: string };

/** Common CSV headers (Apollo, Instantly, LinkedIn export, ours) → our fields. */
const HEADERS: Record<string, keyof LeadInput> = {
  firstname: "first_name", lastname: "last_name", name: "full_name", fullname: "full_name", email: "email", emailaddress: "email", workemail: "email",
  emailstatus: "email_status", title: "title", jobtitle: "title", position: "title", company: "company", companyname: "company", organization: "company",
  website: "website", companywebsite: "website", domain: "company_domain", companydomain: "company_domain", linkedin: "linkedin_url", linkedinurl: "linkedin_url",
  url: "linkedin_url", personlinkedinurl: "linkedin_url", phone: "phone", city: "city", state: "city", country: "country", sector: "sector", industry: "sector",
  code: "building_code", hook: "hook", notes: "notes", bucket: "bucket",
};

function mapRow(raw: Record<string, string>): LeadInput {
  const out: LeadInput = { custom: {} };
  for (const [header, value] of Object.entries(raw)) {
    if (!value) continue;
    const field = HEADERS[header.toLowerCase().replace(/[^a-z]/g, "")];
    if (field && field !== "custom") (out as Record<string, unknown>)[field] ??= value;
    else if (header.trim()) out.custom![header.trim().toLowerCase().replace(/\W+/g, "_")] = String(value).slice(0, 300);
  }
  return out;
}

export interface Caps { bulk: boolean; delete: boolean; automation: boolean; edit: boolean; masked: boolean }

export function LeadsTable({ rows, channel, campaigns, caps, owners, source }: { rows: Row[]; channel: Channel; campaigns: CampaignRef[]; caps: Caps; owners: { id: string; name: string }[]; source?: string }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [modal, setModal] = useState<"automation" | "add" | null>(null);
  // "Best fit" matches on the service letter, so it is offered only when such campaigns exist.
  const lettered = campaigns.some((c) => /^[A-F]$/.test(c.code));
  const [campaign, setCampaign] = useState(lettered ? "auto" : campaigns[0]?.id ?? "");
  const [page, setPage] = useState(0);
  const file = useRef<HTMLInputElement>(null);
  const { run, pending } = useAction();
  const confirm = useConfirm();
  const toast = useContext(ToastContext);
  const connections = useRef<HTMLInputElement>(null);
  const uploadConnections = (f: File) =>
    // LinkedIn puts a few lines of notes above the real header row.
    f.text().then((t) => {
      const start = t.search(/^First Name,/im);
      const parsed = Papa.parse<Record<string, string>>(start > 0 ? t.slice(start) : t, { header: true, skipEmptyLines: true });
      run(() => matchConnections(parsed.data.map((r) => ({ first: r["First Name"] ?? "", last: r["Last Name"] ?? "", url: r["URL"] ?? "", company: r["Company"] ?? "" }))));
    });

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (!q || `${r.first_name} ${r.last_name} ${r.email} ${r.company} ${r.title} ${r.city}`.toLowerCase().includes(q)) &&
        (filter === "all" || (filter === "new" ? !r.stage : filter === "board" ? r.stage : r.source === filter)),
    );
  }, [rows, query, filter]);
  const pages = Math.max(1, Math.ceil(shown.length / 50));
  const visible = shown.slice(page * 50, page * 50 + 50);
  const ids = [...selected].filter((id) => rows.some((r) => r.id === id));
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });

  const upload = (f: File) =>
    Papa.parse<Record<string, string>>(f, {
      header: true,
      skipEmptyLines: true,
      complete: (res) => run(() => importLeads(res.data.map(mapRow))),
    });

  function pushToAutomation() {
    // A campaign created after this screen loaded is shown first in the list but not yet chosen.
    const chosen = campaign || campaigns[0]?.id || "";
    if (channel === "linkedin") return run(() => sendToAutomation(ids, channel, null), () => { setSelected(new Set()); setModal(null); });
    if (chosen !== "auto") return run(() => sendToAutomation(ids, channel, chosen), () => { setSelected(new Set()); setModal(null); });
    // Group by each lead's best-fit campaign.
    const groups = new Map<string, string[]>();
    for (const id of ids) {
      const best = rows.find((r) => r.id === id)?.best_campaign;
      const c = campaigns.find((x) => x.code === best);
      if (c) groups.set(c.id, [...(groups.get(c.id) ?? []), id]);
    }
    if (!groups.size) return toast(false, "None of the selected leads has a best-fit campaign. Choose one.");
    for (const [campaignId, list] of groups) run(() => sendToAutomation(list, channel, campaignId), () => { setSelected(new Set()); setModal(null); });
  }

  const exportUrl = (format: string) =>
    `/api/export?format=${format}${source ? `&source=${source}` : ""}${ids.length ? `&ids=${ids.join(",")}` : ""}`;

  return (
    <>
      <div className="glass mb-3 flex flex-wrap items-center gap-2 p-3">
        <div className="relative min-w-56 flex-1">
          <Search size={15} className="absolute top-2.5 left-3 text-muted" />
          <input className="input !pl-9" placeholder="Search name, company, email, city" value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} />
        </div>
        <Select className="input !w-auto" value={filter} onChange={(e) => { setFilter(e.target.value); setPage(0); }} aria-label="Filter">
          <option value="all">All leads</option>
          <option value="new">Not in automation</option>
          <option value="board">In automation</option>
          {!source && <><option value="generated">Generated</option><option value="upload">Uploaded</option><option value="manual">Added by hand</option><option value="inbound">Inbound</option></>}
        </Select>
        {caps.bulk && (
          <>
            <input ref={connections} type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadConnections(f); e.target.value = ""; }} />
            <button className="btn-ghost" title="LinkedIn → Settings → Data privacy → Get a copy of your data → Connections" onClick={() => connections.current?.click()} disabled={pending}><Upload size={14} /> Match connections</button>
            <input ref={file} type="file" accept=".csv,text/csv" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }} />
            {!source && <button className="btn-ghost" onClick={() => file.current?.click()} disabled={pending}><Upload size={14} /> Upload CSV</button>}
            <a className="btn-ghost" href={exportUrl("csv")}><Download size={14} /> CSV</a>
            <a className="btn-ghost" href={exportUrl("xlsx")}><Download size={14} /> Excel</a>
          </>
        )}
        {caps.edit && !source && <button className="btn-primary" onClick={() => setModal("add")}><Plus size={14} /> Add lead</button>}
      </div>

      {ids.length > 0 && (
        <div className="glass-strong sticky top-3 z-20 mb-3 flex flex-wrap items-center gap-2 p-3">
          <b className="text-sm">{ids.length} selected</b>
          {caps.automation && <button className="btn-gold" onClick={() => setModal("automation")}><Send size={14} /> Send to automation ({channel === "email" ? "Email" : "LinkedIn"})</button>}
          {!caps.masked && caps.edit && <button className="btn-ghost" disabled={pending || ids.length > 3} title="Up to 3 at a time" onClick={() => run(() => researchLeads(ids))}>{pending ? <Spinner /> : <Sparkles size={14} />} Research with AI</button>}
          {caps.bulk && (
            <Select className="input !w-auto" value="" disabled={pending} aria-label="Assign selected leads"
              onChange={(e) => { const v = e.target.value; if (v) run(() => assignLeads(ids, v === "__pool" ? null : v), () => setSelected(new Set())); }}>
              <option value="">Assign to…</option>
              <option value="__pool">Shared pool (nobody)</option>
              {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </Select>
          )}
          {caps.delete && <button className="btn-danger" disabled={pending} onClick={async () => (await confirm(`Delete ${ids.length} lead(s) and their history?`)) && run(() => deleteLeads(ids), () => setSelected(new Set()))}><Trash2 size={14} /> Delete</button>}
          <button className="btn btn-sm text-muted" onClick={() => setSelected(new Set())}>Clear</button>
          {ids.length < shown.length && <button className="btn btn-sm text-brand-600 underline" onClick={() => setSelected(new Set(shown.map((r) => r.id)))}>Select all {shown.length}</button>}
        </div>
      )}

      <div className="glass overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th className="w-8"><input type="checkbox" aria-label="Select page" checked={visible.length > 0 && visible.every((r) => selected.has(r.id))} onChange={(e) => setSelected((s) => { const n = new Set(s); visible.forEach((r) => (e.target.checked ? n.add(r.id) : n.delete(r.id))); return n; })} /></th>
              <th>Name</th><th>Company</th><th>{channel === "email" ? "Email" : "LinkedIn"}</th><th>Location</th><th>Fit</th><th>Source</th><th>Status</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.id}>
                <td><input type="checkbox" aria-label={`Select ${r.first_name}`} checked={selected.has(r.id)} onChange={() => toggle(r.id)} /></td>
                <td>
                  <button className="text-left" onClick={() => setOpen(r.id)}>
                    <span className="block font-semibold text-brand-700 hover:underline">{r.first_name} {r.last_name} {r.custom?.first_degree === "yes" && <Badge tone="good">1st</Badge>}{r.follow_up_at && <Badge tone="warn">follow-up {r.follow_up_at.slice(5, 10)}</Badge>}</span>
                    <span className="block text-xs text-muted">{r.title}</span>
                  </button>
                </td>
                <td>{r.company}</td>
                <td className="max-w-60 truncate">
                  {channel === "email"
                    ? r.email ? <>{r.email} {r.email_status === "risky" && <Badge tone="warn">risky</Badge>}{r.email_status === "invalid" && <Badge tone="bad">invalid</Badge>}</> : <span className="text-muted">No email</span>
                    : r.public_identifier ? <span>in/{r.public_identifier}</span> : <span className="text-muted">No profile</span>}
                </td>
                <td className="text-muted">{[r.city, r.country].filter(Boolean).join(", ")}</td>
                <td>{r.score != null ? <Badge tone={scoreTone(r.score)}>{r.score}{r.best_campaign ? ` · ${r.best_campaign}` : ""}</Badge> : <span className="text-muted">–</span>}</td>
                <td className="text-muted capitalize">{r.source}</td>
                <td>{r.stage ? <StageBadge stage={r.stage} /> : <span className="text-xs text-muted">Not queued</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!shown.length && <Empty title="No leads here">{source ? "Run a search in the Lead generator and save the results." : "Upload a CSV, add a lead, or run the Lead generator."}</Empty>}
        {pages > 1 && (
          <div className="flex items-center justify-end gap-2 p-3 text-sm">
            <button className="btn-ghost btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
            <span className="text-muted">Page {page + 1} of {pages}</span>
            <button className="btn-ghost btn-sm" disabled={page >= pages - 1} onClick={() => setPage(page + 1)}>Next</button>
          </div>
        )}
      </div>

      {open && <LeadDrawer leadId={open} onClose={() => setOpen(null)} />}

      {modal === "automation" && (
        <Modal title="Send to automation" onClose={() => setModal(null)}>
          <p className="mb-3 text-sm text-muted">{ids.length} lead(s) go to <b>Ready for automation</b> on the {channel === "email" ? "email" : "LinkedIn"} board. Nothing is contacted until you start it there.</p>
          {channel === "email" ? (
            <Field label="Campaign">
              <Select className="input" value={campaign} onChange={(e) => setCampaign(e.target.value)}>
                {lettered && <option value="auto">Each lead&apos;s best-fit campaign</option>}
                {!campaigns.length && <option value="">No campaigns yet: create one first</option>}
                {campaigns.map((c) => <option key={c.id} value={c.id}>{c.code}. {c.name}</option>)}
              </Select>
            </Field>
          ) : <p className="text-sm">They get a connection request, then your LinkedIn messages once they accept.</p>}
          <button className="btn-gold mt-4" disabled={pending} onClick={pushToAutomation}>{pending && <Spinner />} Send to automation</button>
        </Modal>
      )}

      {modal === "add" && (
        <Modal title="Add a lead" onClose={() => setModal(null)}>
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); const data = Object.fromEntries(new FormData(e.currentTarget)) as LeadInput; run(() => addLead(data), () => setModal(null)); }}>
            {([["first_name", "First name"], ["last_name", "Last name"], ["email", "Email"], ["linkedin_url", "LinkedIn profile URL"], ["title", "Job title"], ["company", "Company"], ["website", "Website"], ["city", "City"], ["country", "Country"]] as const).map(([name, label]) => (
              <Field key={name} label={label}><input className="input" name={name} type={name === "email" ? "email" : "text"} /></Field>
            ))}
            <Field label="Relationship">
              <Select className="input" name="bucket" defaultValue="3"><option value="1">Past contact (never via Instantly)</option><option value="2">Known prospect</option><option value="3">Found</option></Select>
            </Field>
            <div className="sm:col-span-2"><button className="btn-primary" disabled={pending}>Add lead</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}
