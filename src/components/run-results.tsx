"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Building2, Download, ExternalLink, MailSearch, Send, Square, Trash2, UserSearch, X } from "lucide-react";
import { Field, Modal, Spinner, useAction, useConfirm } from "./client";
import { Select } from "./select";
import { Linkedin, Mail } from "./icons";
import { Badge, Empty, type Tone } from "./ui";
import { addProspects, deleteSearch, dismissProspects, findMore, stopSearch } from "@/lib/actions/leadgen";
import { money, runCost } from "@/lib/leadgen/cost";
import { DISMISS_REASONS, PHASES, SOURCES, TIERS, type LeadRun, type Prospect, type Tier } from "@/lib/leadgen/types";

const TONE: Record<Tier, Tone> = { hot: "good", warm: "warn", park: "plain", reject: "bad" };
const sourceLabel = (id: string) => SOURCES.find((s) => s.id === id)?.label ?? "Company search";
const fullName = (p: Prospect) => `${p.first_name} ${p.last_name}`.trim() || p.public_identifier || p.email || "Unknown name";

/** Keeps asking the server to move the search forward while the page is open. */
function useProgress(run: LeadRun) {
  const router = useRouter();
  const [error, setError] = useState("");
  useEffect(() => {
    if (run.status !== "running") return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const res = await fetch(`/api/leadgen?run=${run.id}`, { method: "POST" });
        if (!res.ok) throw new Error();
        setError("");
        if (!stopped) router.refresh();
      } catch {
        setError("Lost contact with the server. Retrying.");
      }
      if (!stopped) timer = setTimeout(tick, 3000);
    };
    timer = setTimeout(tick, 1500);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [run.id, run.status, router]);
  return error;
}

export function RunResults({ run, rows, campaigns }: { run: LeadRun; rows: Prospect[]; campaigns: { id: string; code: string; name: string }[] }) {
  const router = useRouter();
  const { run: act, pending } = useAction();
  const confirm = useConfirm();
  const progressError = useProgress(run);
  const [view, setView] = useState<"person" | "company">("person");
  const [filter, setFilter] = useState({ tier: "fit", service: "", contact: "", status: "open", q: "" });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [funnel, setFunnel] = useState<null | { email: boolean; linkedin: boolean }>(null);
  const lettered = campaigns.some((c) => /^[A-F]$/.test(c.code));
  const [campaign, setCampaign] = useState(lettered ? "auto" : campaigns[0]?.id ?? "");
  const [page, setPage] = useState(0);

  const set = (patch: Partial<typeof filter>) => {
    setFilter((f) => ({ ...f, ...patch }));
    setPage(0);
  };

  const shown = useMemo(() => {
    const q = filter.q.trim().toLowerCase();
    return rows
      .filter(
        (p) =>
          p.kind === view &&
          (filter.status === "all" || (filter.status === "open" ? p.status !== "dismissed" : p.status === filter.status)) &&
          (filter.tier === "all" || (filter.tier === "fit" ? p.tier === "hot" || p.tier === "warm" || p.tier === null : p.tier === filter.tier)) &&
          (!filter.service || p.service === filter.service) &&
          (!filter.contact || (filter.contact === "email" ? p.email : filter.contact === "linkedin" ? p.linkedin_url || p.company_linkedin_url : p.email && p.linkedin_url)) &&
          (!q || `${fullName(p)} ${p.company} ${p.title} ${p.city} ${p.signal}`.toLowerCase().includes(q)),
      )
      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  }, [rows, view, filter]);

  const pages = Math.max(1, Math.ceil(shown.length / 50));
  const current = Math.min(page, pages - 1);
  const visible = shown.slice(current * 50, current * 50 + 50);
  const ids = shown.filter((p) => selected.has(p.id)).map((p) => p.id);
  const chosen = rows.filter((p) => ids.includes(p.id));
  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const clear = () => setSelected(new Set());

  const people = rows.filter((p) => p.kind === "person");
  const companies = rows.filter((p) => p.kind === "company");
  const stats = [
    ["Companies", companies.length],
    ["People", people.length],
    ["Strong fit", rows.filter((p) => p.tier === "hot").length],
    ["With email", people.filter((p) => p.email).length],
    ["With LinkedIn", people.filter((p) => p.linkedin_url).length],
  ] as const;
  const phase = PHASES.findIndex((p) => p.id === run.phase);
  const cost = runCost(run);
  const saved = people.filter((p) => p.status === "added").length;
  const apolloUsed = rows.filter((p) => p.tried.includes("apollo_org")).length;
  const verifications = rows.filter((p) => p.tried.includes("verified")).length;
  const exportUrl = (format: string) => `/api/export?format=${format}&run=${run.id}${ids.length ? `&ids=${ids.join(",")}` : ""}`;
  const warmCount = chosen.filter((p) => p.tier === "warm").length;

  return (
    <div className="space-y-3">
      <section className="glass p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto text-lg font-semibold">{run.name}</h2>
          <Badge tone={run.status === "done" ? "good" : run.status === "running" ? "brand" : "warn"}>{run.status}</Badge>
          <a className="btn-ghost btn-sm" href={exportUrl("csv")}><Download size={13} /> CSV</a>
          <a className="btn-ghost btn-sm" href={exportUrl("xlsx")}><Download size={13} /> Excel</a>
          {run.status === "running" ? (
            <button className="btn-danger btn-sm" disabled={pending} onClick={() => act(() => stopSearch(run.id))}><Square size={12} /> Stop</button>
          ) : (
            <button className="btn-ghost btn-sm" disabled={pending} aria-label="Delete search" onClick={async () => (await confirm("Delete this search and its results? Saved leads are kept, but this search's cost drops out of the total.")) && act(() => deleteSearch(run.id), () => router.push("/lead-generator"))}><Trash2 size={13} /></button>
          )}
        </div>

        <ol className="mt-3 flex flex-wrap gap-1.5" aria-label="Progress">
          {PHASES.map((p, i) => (
            <li key={p.id} aria-current={i === phase ? "step" : undefined}
              className={`badge ${i < phase || run.status === "done" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : i === phase ? "border-brand-500 bg-brand-600 text-white" : "border-slate-200 bg-white/60 text-slate-500"}`}>
              {i === phase && run.status === "running" && <Spinner />} {p.label}
            </li>
          ))}
        </ol>
        {progressError && <p className="mt-2 text-xs text-amber-700">{progressError}</p>}
        {run.notes.length > 0 && <ul className="mt-2 space-y-1 text-xs text-amber-800">{run.notes.map((n) => <li key={n}>• {n}</li>)}</ul>}
        {run.jobs.length > 0 && (
          <details className="mt-2 text-xs">
            <summary className="cursor-pointer text-muted">What ran ({run.jobs.filter((j) => j.status === "done").length} of {run.jobs.length} steps finished)</summary>
            <ul className="mt-1 space-y-0.5">
              {run.jobs.map((j) => (
                <li key={j.id} className="flex flex-wrap gap-2">
                  <span className="w-16 font-semibold">{j.status}</span><span>{j.label}</span><span className="text-muted">{j.found} found{j.cost_usd != null ? `, ${money(j.cost_usd)} Apify` : j.max_usd ? `, limit $${j.max_usd.toFixed(2)}` : ""}{j.ai_usd ? `, ${money(j.ai_usd)} Claude` : ""}</span>
                </li>
              ))}
            </ul>
          </details>
        )}
        <p className="mt-3 rounded-xl bg-white/60 px-3 py-2 text-sm" aria-label="Cost of this search">
          <b>This search cost {money(cost.total)}</b>
          <span className="text-muted"> · Apify {money(cost.apify)} · Claude {money(cost.claude)}
            {apolloUsed > 0 && ` · ${apolloUsed} Apollo credits`}{verifications > 0 && ` · ${verifications} Instantly verifications`}
            {saved > 0 && ` · ${saved} leads saved, about ${money(cost.total / saved)} each`}</span>
        </p>
        <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
          {stats.map(([label, value]) => (
            <div key={label} className="rounded-xl bg-white/60 px-3 py-2"><dd className="font-display text-xl font-bold">{value}</dd><dt className="text-xs text-muted">{label}</dt></div>
          ))}
        </dl>
      </section>

      <div className="glass flex flex-wrap items-center gap-2 p-3">
        <div className="flex gap-1">
          {(["person", "company"] as const).map((v) => (
            <button key={v} aria-pressed={view === v} onClick={() => { setView(v); clear(); setPage(0); }} className={`btn btn-sm ${view === v ? "bg-brand-600 text-white" : "border border-brand-200 bg-white/60 text-brand-700"}`}>
              {v === "person" ? "People" : "Companies"} <span className="opacity-70">{v === "person" ? people.length : companies.length}</span>
            </button>
          ))}
        </div>
        <input className="input min-w-40 flex-1" placeholder="Search results" value={filter.q} onChange={(e) => set({ q: e.target.value })} />
        <Select className="input !w-auto" aria-label="Fit" value={filter.tier} onChange={(e) => set({ tier: e.target.value })}>
          <option value="fit">Strong and possible fit</option>
          <option value="all">Every score</option>
          {(Object.keys(TIERS) as Tier[]).map((t) => <option key={t} value={t}>{TIERS[t].label}</option>)}
        </Select>
        <Select className="input !w-auto" aria-label="Service" value={filter.service} onChange={(e) => set({ service: e.target.value })}>
          <option value="">All services</option>
          {run.config.services.map((s) => <option key={s} value={s}>Service {s}</option>)}
        </Select>
        <Select className="input !w-auto" aria-label="Contact details" value={filter.contact} onChange={(e) => set({ contact: e.target.value })}>
          <option value="">Any contact details</option>
          <option value="email">Has email</option>
          <option value="linkedin">Has LinkedIn</option>
          <option value="both">Has both</option>
        </Select>
        <Select className="input !w-auto" aria-label="Status" value={filter.status} onChange={(e) => set({ status: e.target.value })}>
          <option value="open">All except dismissed</option>
          <option value="new">Not yet saved</option>
          <option value="added">Saved to leads</option>
          <option value="dismissed">Dismissed</option>
          <option value="all">All</option>
        </Select>
      </div>

      {ids.length > 0 && (
        <div className="glass-strong sticky top-3 z-20 flex flex-wrap items-center gap-2 p-3">
          <b className="text-sm">{ids.length} selected</b>
          <button className="btn-gold btn-sm" disabled={pending} onClick={() => setFunnel({ email: true, linkedin: false })}><Mail size={13} /> Add to Email</button>
          <button className="btn-primary btn-sm" disabled={pending} onClick={() => setFunnel({ email: false, linkedin: true })}><Linkedin size={13} /> Add to LinkedIn</button>
          <button className="btn-ghost btn-sm" disabled={pending} onClick={() => setFunnel({ email: true, linkedin: true })}><Send size={13} /> Both</button>
          {view === "company" && <button className="btn-ghost btn-sm" disabled={pending || run.status === "running"} onClick={() => act(() => findMore(run.id, ids, "people"), clear)}><UserSearch size={13} /> Find contacts</button>}
          <button className="btn-ghost btn-sm" disabled={pending || run.status === "running"} onClick={() => act(() => findMore(run.id, ids, "emails"), clear)}><MailSearch size={13} /> Find emails</button>
          <Select className="input !w-auto !py-1.5 !text-xs" value="" aria-label="Dismiss with a reason" disabled={pending} onChange={(e) => e.target.value && act(() => dismissProspects(ids, e.target.value), clear)}>
            <option value="">Dismiss because…</option>
            {DISMISS_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </Select>
          <button className="btn btn-sm text-muted" onClick={clear}><X size={13} /> Clear</button>
          {ids.length < shown.length && <button className="btn btn-sm text-brand-600 underline" onClick={() => setSelected(new Set(shown.map((p) => p.id)))}>Select all {shown.length}</button>}
          {pending && <Spinner />}
        </div>
      )}

      <div className="glass overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th className="w-8"><input type="checkbox" aria-label="Select page" checked={visible.length > 0 && visible.every((p) => selected.has(p.id))} onChange={(e) => setSelected((s) => { const n = new Set(s); visible.forEach((p) => (e.target.checked ? n.add(p.id) : n.delete(p.id))); return n; })} /></th>
              <th>{view === "person" ? "Person" : "Company"}</th>
              <th>{view === "person" ? "Company" : "People"}</th>
              <th>Fit</th>
              <th>Why</th>
              <th>Contact</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((p) => (
              <Fragment key={p.id}>
                <tr>
                  <td><input type="checkbox" aria-label={`Select ${view === "person" ? fullName(p) : p.company}`} checked={selected.has(p.id)} onChange={() => toggle(p.id)} /></td>
                  <td className="min-w-44">
                    <button className="text-left" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>
                      <span className="block font-semibold text-brand-700 hover:underline">{view === "person" ? fullName(p) : p.company}</span>
                      <span className="block text-xs text-muted">{view === "person" ? p.title : p.industry}</span>
                    </button>
                    {p.status !== "new" && <Badge tone={p.status === "added" ? "brand" : "plain"}>{p.status === "added" ? "saved to leads" : `dismissed: ${p.dismiss_reason}`}</Badge>}
                  </td>
                  <td className="min-w-36">
                    {view === "person" ? p.company : <span className="inline-flex items-center gap-1"><Building2 size={13} /> {people.filter((x) => x.parent_id === p.id).length} found</span>}
                    <span className="block text-xs text-muted">{[p.city, p.country].filter(Boolean).join(", ")}{p.employees ? ` · ${p.employees} staff` : ""}</span>
                  </td>
                  <td>
                    {p.tier ? (
                      <>
                        <Badge tone={TONE[p.tier]}>{p.score} {TIERS[p.tier].label}</Badge>
                        {p.service && p.tier !== "reject" && <span className="mt-1 block text-xs text-muted">Service {p.service}</span>}
                      </>
                    ) : <span className="text-xs text-muted">scoring…</span>}
                  </td>
                  <td className="max-w-80 min-w-56 text-xs">
                    <span className="block">{p.reason}</span>
                    {p.flags.length > 0 && <span className="mt-1 flex flex-wrap gap-1">{p.flags.map((f) => <Badge key={f} tone="warn">{f}</Badge>)}</span>}
                  </td>
                  <td className="min-w-48 text-xs">
                    {p.email ? (
                      <span className="flex flex-wrap items-center gap-1">
                        <Mail size={12} /> <span className="break-all">{p.email}</span>
                        <Badge tone={p.email_status === "valid" ? "good" : p.email_status === "invalid" ? "bad" : p.email_status === "risky" ? "warn" : "plain"}>{p.email_status === "unknown" ? "unverified" : p.email_status}</Badge>
                      </span>
                    ) : <span className="text-muted">No email</span>}
                    {(view === "person" ? p.linkedin_url : p.company_linkedin_url) ? (
                      <a className="mt-1 flex items-center gap-1 text-brand-600 underline" href={(view === "person" ? p.linkedin_url : p.company_linkedin_url)!} target="_blank" rel="noreferrer"><Linkedin size={12} /> LinkedIn <ExternalLink size={10} /></a>
                    ) : <span className="mt-1 block text-muted">No LinkedIn</span>}
                  </td>
                </tr>
                {open === p.id && (
                  <tr>
                    <td />
                    <td colSpan={5} className="bg-white/50 text-xs">
                      <dl className="grid gap-x-6 gap-y-2 py-1 md:grid-cols-2">
                        <div><dt className="font-semibold text-muted">Signal</dt><dd>{p.signal || "None"} {p.signal_url && <a className="text-brand-600 underline" href={p.signal_url} target="_blank" rel="noreferrer">source</a>}</dd></div>
                        <div><dt className="font-semibold text-muted">Suggested first line</dt><dd>{p.hook || "None. The campaign's default line will be used."}</dd></div>
                        <div><dt className="font-semibold text-muted">About</dt><dd>{p.about || "Nothing collected"}</dd></div>
                        <div>
                          <dt className="font-semibold text-muted">Found through</dt>
                          <dd>
                            {sourceLabel(p.source)}{p.email_source ? ` · email from ${p.email_source}` : ""}{p.phone ? ` · ${p.phone}` : ""}
                            {p.website && <> · <a className="text-brand-600 underline" href={p.website.startsWith("http") ? p.website : `https://${p.website}`} target="_blank" rel="noreferrer">website</a></>}
                          </dd>
                        </div>
                      </dl>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
        {!shown.length && (
          <Empty title={run.status === "running" ? "Searching…" : "Nothing matches these filters"}>
            {run.status === "running" ? "Results appear here as each source finishes. You can leave this page; the search carries on." : "Try “Every score” or “All” under status, or switch between People and Companies."}
          </Empty>
        )}
        {pages > 1 && (
          <div className="flex items-center justify-end gap-2 p-3 text-sm">
            <button className="btn-ghost btn-sm" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</button>
            <span className="text-muted">Page {current + 1} of {pages}</span>
            <button className="btn-ghost btn-sm" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</button>
          </div>
        )}
      </div>

      {funnel && (
        <Modal title={`Add to ${funnel.email && funnel.linkedin ? "Email and LinkedIn" : funnel.email ? "Email" : "LinkedIn"}`} onClose={() => setFunnel(null)}>
          <p className="mb-3 text-sm text-muted">
            {view === "company" ? `The people found at ${ids.length} compan${ids.length === 1 ? "y" : "ies"}` : `${ids.length} person(s)`} will be saved to your leads and placed in <b>Ready for automation</b>. Nothing is sent until you start it on the board.
          </p>
          {funnel.email && warmCount > 0 && <p className="mb-3 rounded-xl bg-amber-50 p-2 text-xs text-amber-900">{warmCount} selected are a possible fit only. The suggestion for those is LinkedIn, not email.</p>}
          {funnel.email && (
            <>
              <Field label="Email campaign">
                <Select className="input" value={campaign} onChange={(e) => setCampaign(e.target.value)}>
                  {lettered && <option value="auto">Match each person to their service</option>}
                  {!campaigns.length && <option value="">No campaigns yet: create one first</option>}
                  {campaigns.map((c) => <option key={c.id} value={c.id}>{c.code}. {c.name}</option>)}
                </Select>
              </Field>
              <p className="mt-2 text-xs text-muted">People with no email, or a risky or invalid one, are left off the email board.</p>
            </>
          )}
          {funnel.linkedin && <p className="mt-2 text-xs text-muted">LinkedIn has one sequence for everyone: connection request, then your messages after they accept.</p>}
          <button className="btn-gold mt-4" disabled={pending} onClick={() => act(() => addProspects(ids, { ...funnel, campaign }), () => { setFunnel(null); clear(); })}>
            {pending && <Spinner />} Add
          </button>
        </Modal>
      )}
    </div>
  );
}
