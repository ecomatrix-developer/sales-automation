import { CsvButton } from "@/components/csv-button";
import { DatePicker } from "@/components/date-picker";
import { Select } from "@/components/select";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { requirePageAccess } from "@/lib/auth";
import { buildReport, defaultFilters, type ReportFilters, type Row } from "@/lib/services/reports";

export const metadata = { title: "Reports" };
export const maxDuration = 60;

const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const date = (v: string, fallback: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : fallback);

function Stat({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return (
    <div className="rounded-xl border border-white bg-white/75 p-3">
      <p className="text-xs text-muted">{label}</p>
      <p className="text-2xl font-bold text-brand-700">{value}</p>
      {hint && <p className="text-[11px] text-muted">{hint}</p>}
    </div>
  );
}

function RowsTable({ title, rows, name }: { title: string; rows: Row[]; name: string }) {
  return (
    <Card className="p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        {rows.length > 0 && <CsvButton name={name} header={["Group", "New leads", "Contacted", "Replies", "Interested", "Meetings", "Meetings per 100 contacted"]} rows={rows.map((r) => [r.label, r.leads, r.contacted, r.replies, r.interested, r.meetings, r.per100])} />}
      </div>
      {!rows.length ? <p className="text-sm text-muted">Nothing in this period.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <thead><tr className="text-left text-xs text-muted"><th className="py-1.5 font-semibold">&nbsp;</th><th className="font-semibold">New leads</th><th className="font-semibold">Contacted</th><th className="font-semibold">Replies</th><th className="font-semibold">Interested</th><th className="font-semibold">Meetings</th><th className="font-semibold">Per 100</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label} className="border-t border-brand-100/70"><td className="py-1.5 pr-2 font-medium">{r.label}</td><td>{name === "by-channel" ? "–" : r.leads}</td><td>{r.contacted}</td><td>{r.replies}</td><td>{r.interested}</td><td>{r.meetings}</td><td><b>{r.per100}</b></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requirePageAccess("reports.view");
  const q = await searchParams;
  const d = defaultFilters();
  const f: ReportFilters = { from: date(pick(q.from), d.from), to: date(pick(q.to), d.to), country: pick(q.country), campaign: pick(q.campaign), owner: pick(q.owner) };
  const r = await buildReport(user, f);
  const e = r.email;
  const li = r.linkedin;

  return (
    <>
      <PageHeader title="Reports" description="Judged on meetings per 100 people contacted, not on opens. Narrow by date, place, campaign or owner." />
      <form className="glass mb-4 grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-6" method="get">
        <div className="text-xs font-semibold text-muted">From<div className="mt-1"><DatePicker name="from" defaultValue={f.from} clearable={false} aria-label="From date" /></div></div>
        <div className="text-xs font-semibold text-muted">To<div className="mt-1"><DatePicker name="to" defaultValue={f.to} clearable={false} aria-label="To date" /></div></div>
        <div className="text-xs font-semibold text-muted">Country<div className="mt-1"><Select name="country" defaultValue={f.country} aria-label="Country"><option value="">All</option>{r.options.countries.map((c) => <option key={c}>{c}</option>)}</Select></div></div>
        <div className="text-xs font-semibold text-muted">Campaign<div className="mt-1"><Select name="campaign" defaultValue={f.campaign} aria-label="Campaign"><option value="">All</option>{r.options.campaigns.map((c) => <option key={c.code} value={c.code}>{c.code} {c.name}</option>)}</Select></div></div>
        <div className="text-xs font-semibold text-muted">Owner<div className="mt-1"><Select name="owner" defaultValue={f.owner} aria-label="Owner"><option value="">Everyone</option>{r.options.owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select></div></div>
        <div className="flex items-end gap-2"><button className="btn-primary">Apply</button><a className="btn-ghost" href="/reports">Reset</a></div>
      </form>

      <div className="space-y-4">
        <Card className="p-4">
          <h2 className="mb-3 font-semibold">Email <span className="text-sm font-normal text-muted">({f.from} to {f.to}, {r.leadCount} leads in view)</span></h2>
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Outreach emails sent" value={e.sent} hint={`${e.repliesSent} replies you sent`} /><Stat label="People contacted" value={e.contacted} /><Stat label="Replied" value={e.replies} />
            <Stat label="Interested" value={e.interested} /><Stat label="Meetings" value={e.meetings} /><Stat label="Not interested" value={e.notInterested} />
          </div>
        </Card>

        <Card className="p-4">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Straight from Instantly</h2>
            {r.fromInstantly.length > 0 && <CsvButton name="instantly" header={["Campaign", "Leads", "Contacted", "Emails sent", "Replies", "Bounced", "Unsubscribed"]} rows={r.fromInstantly.map((x) => [`${x.code} ${x.name}`, x.leads, x.contacted, x.sent, x.replies, x.bounced, x.unsubscribed])} />}
          </div>
          <p className="mb-2 text-xs text-muted">Live totals for each campaign sent to Instantly, over the campaign&apos;s whole life (the date filter does not apply). These are the sending numbers to trust.</p>
          {r.instantlyError && <p className="mb-2 text-sm text-amber-800">Could not read Instantly: {r.instantlyError}</p>}
          {!r.fromInstantly.length ? <p className="text-sm text-muted">No campaign has been sent to Instantly yet.</p> : (
            <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-sm">
              <thead><tr className="text-left text-xs text-muted"><th className="py-1.5 font-semibold">Campaign</th><th className="font-semibold">Leads</th><th className="font-semibold">Contacted</th><th className="font-semibold">Emails sent</th><th className="font-semibold">Replies</th><th className="font-semibold">Bounced</th><th className="font-semibold">Unsubscribed</th></tr></thead>
              <tbody>{r.fromInstantly.map((x) => <tr key={x.code} className="border-t border-brand-100/70"><td className="py-1.5 pr-2 font-medium">{x.code} {x.name}</td><td>{x.leads}</td><td>{x.contacted}</td><td>{x.sent}</td><td>{x.replies}</td><td>{x.bounced}</td><td>{x.unsubscribed}</td></tr>)}</tbody>
            </table></div>
          )}
        </Card>

        {(r.missingFields.country > 0 || r.missingFields.campaign > 0) && (
          <p className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-amber-900">
            {r.missingFields.country} of {r.leadCount} leads have no country and {r.missingFields.campaign} have no best-fit campaign, so they appear as &ldquo;Unknown&rdquo; and &ldquo;No campaign&rdquo; below. Fill them in on the lead, or run <b>Research with AI</b> on All leads.
          </p>
        )}

        <Card className="p-4">
          <h2 className="mb-1 font-semibold">LinkedIn funnel</h2>
          <p className="mb-3 text-xs text-muted">Identified, invited, accepted, rejected, replied, qualified, meeting, not interested. Counted from where each person stands now.</p>
          <div className="grid gap-2 sm:grid-cols-4 lg:grid-cols-8">
            <Stat label="Identified" value={li.identified} /><Stat label="Invited" value={li.invited} /><Stat label="Accepted" value={li.accepted} /><Stat label="Rejected" value={li.declined} />
            <Stat label="Replied" value={li.replied} /><Stat label="Qualified" value={li.qualified} /><Stat label="Meeting" value={li.meetings} /><Stat label="Not interested" value={li.notInterested} />
          </div>
        </Card>

        <div className="grid min-w-0 gap-4 xl:grid-cols-2 [&>*]:min-w-0">
          <RowsTable title="By campaign" rows={r.byCampaign} name="by-campaign" />
          <RowsTable title="By country" rows={r.byCountry} name="by-country" />
          <RowsTable title="By channel" rows={r.byChannel} name="by-channel" />
          <RowsTable title="Business development: by owner" rows={r.byOwner} name="by-owner" />
        </div>

        <Card className="p-4">
          <div className="mb-2 flex items-center justify-between"><h2 className="font-semibold">Client acquisition, last six months</h2><CsvButton name="acquisition" header={["Month", "New leads", "Contacted", "Meetings"]} rows={r.trend.map((t) => [t.month, t.leads, t.contacted, t.meetings])} /></div>
          <table className="w-full max-w-xl text-sm"><thead><tr className="text-left text-xs text-muted"><th className="py-1.5 font-semibold">Month</th><th className="font-semibold">New leads</th><th className="font-semibold">Contacted</th><th className="font-semibold">Meetings</th></tr></thead>
            <tbody>{r.trend.map((t) => <tr key={t.month} className="border-t border-brand-100/70"><td className="py-1.5">{t.month}</td><td>{t.leads}</td><td>{t.contacted}</td><td>{t.meetings}</td></tr>)}</tbody></table>
        </Card>

        <Card className="p-4">
          <h2 className="mb-3 font-semibold">This week <span className="text-sm font-normal text-muted">(last 7 days)</span></h2>
          <div className="grid gap-2 sm:grid-cols-5">
            <Stat label="New companies found" value={r.weekly.newCompanies} /><Stat label="Approved leads" value={r.weekly.approved} /><Stat label="Rejected" value={r.weekly.rejected} />
            <Stat label="Emails sent" value={r.weekly.emailsSent} /><Stat label="Replies" value={r.weekly.replies} /><Stat label="Interested" value={r.weekly.interested} />
            <Stat label="Meetings" value={r.weekly.meetings} /><Stat label="LinkedIn invites" value={r.weekly.invites} /><Stat label="LinkedIn accepts" value={r.weekly.accepts} /><Stat label="LinkedIn replies" value={r.weekly.liReplies} />
          </div>
          <h3 className="mt-4 mb-1 text-sm font-semibold">Why leads were rejected</h3>
          <p className="mb-2 text-xs text-muted">If one reason keeps appearing (for example &ldquo;too small&rdquo;), change the matching rule on the Ideal customer page.</p>
          {!r.rejectionReasons.length ? <p className="text-sm text-muted">No rejected leads yet.</p> : (
            <ul className="space-y-1 text-sm">{r.rejectionReasons.map((x) => <li key={x.reason} className="flex justify-between gap-3 border-b border-brand-100/60 py-1"><span>{x.reason}</span><b>{x.count}</b></li>)}</ul>
          )}
        </Card>

        <Card className="p-4">
          <div className="mb-1 flex items-center justify-between"><h2 className="font-semibold">Market size</h2><CsvButton name="market-size" header={["Campaign", "Country", "Reachable now", "Found, not added", "Already contacted", "Months of runway"]} rows={r.marketSize.map((m) => [m.campaign, m.country, m.reachable, m.prospects, m.used, m.months])} /></div>
          <p className="mb-2 text-xs text-muted">How many people are left to contact, and how long they last at the current daily limit ({r.health.limit} a day).</p>
          {!r.marketSize.length ? <Empty title="No data yet">Add leads or run the lead generator to size each niche.</Empty> : (
            <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-sm">
              <thead><tr className="text-left text-xs text-muted"><th className="py-1.5 font-semibold">Campaign</th><th className="font-semibold">Country</th><th className="font-semibold">Reachable now</th><th className="font-semibold">Found, not added</th><th className="font-semibold">Already contacted</th><th className="font-semibold">Months of runway</th></tr></thead>
              <tbody>{r.marketSize.map((m) => <tr key={`${m.campaign}${m.country}`} className="border-t border-brand-100/70"><td className="py-1.5">{m.campaign}</td><td>{m.country}</td><td>{m.reachable}</td><td>{m.prospects}</td><td>{m.used}</td><td><b>{m.months}</b></td></tr>)}</tbody>
            </table></div>
          )}
        </Card>

        <div className="grid min-w-0 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
          <Card className="p-4">
            <h2 className="mb-2 font-semibold">Reviews after launch</h2>
            <ul className="space-y-2 text-sm">
              {r.reviews.map((v) => (
                <li key={v.day} className="rounded-xl border border-white bg-white/75 p-3">
                  <div className="flex items-center justify-between"><b>Day {v.day} review</b><Badge tone={v.status === "Due now" ? "warn" : "plain"}>{v.status}{v.dueOn ? ` · ${v.dueOn}` : ""}</Badge></div>
                  <p className="mt-1 text-muted">Up to that day: {v.contacted} contacted, {v.replies} replied, {v.meetings} meetings.</p>
                </li>
              ))}
            </ul>
          </Card>
          <Card className="p-4">
            <h2 className="mb-2 font-semibold">Sending health</h2>
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between"><dt className="text-muted">Bounce rate, 7 days</dt><dd className={`font-semibold ${r.health.bounceRate > 2 ? "text-red-700" : ""}`}>{r.health.bounceRate}% of {r.health.sent7d}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Daily email limit</dt><dd className="font-semibold">{r.health.limit}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Last changed</dt><dd className="font-semibold">{r.health.limitChange ? `${r.health.limitChange.by}, ${r.health.limitChange.at.slice(0, 10)}` : "Never"}</dd></div>
              <div className="flex justify-between"><dt className="text-muted">Sending</dt><dd className="font-semibold">{r.health.paused ? "Paused" : "On"}</dd></div>
            </dl>
            <p className="mt-2 text-xs text-muted">Warm-up status is on each mailbox card on the Accounts page. Instantly does not report spam complaints to this tool.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
