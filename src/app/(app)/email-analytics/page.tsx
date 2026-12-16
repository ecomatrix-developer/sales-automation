import Link from "next/link";
import { CsvButton } from "@/components/csv-button";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { requirePageAccess } from "@/lib/auth";
import { getSettings } from "@/lib/core";
import { db } from "@/lib/db";
import { isDemo } from "@/lib/env";
import { instantly } from "@/lib/integrations/instantly";
import { saveStats, storedStats } from "@/lib/services/email-stats";
import { allInstantlyLeads } from "@/lib/services/instantly-leads";
import { fmtDateTime } from "@/lib/time";

export const metadata = { title: "Email analytics" };
export const maxDuration = 60;

const RANGES = [7, 30, 90];
const rate = (part: number, whole: number) => (whole ? `${((part / whole) * 100).toFixed(1)}%` : "0%");

function Table({ title, note, head, rows, name }: { title: string; note?: string; head: string[]; rows: (string | number)[][]; name: string }) {
  return (
    <Card className="mb-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        {rows.length > 0 && <CsvButton name={name} header={head} rows={rows} />}
      </div>
      {note && <p className="mb-2 text-xs text-muted">{note}</p>}
      {!rows.length ? <p className="text-sm text-muted">Nothing yet.</p> : (
        <div className="max-h-[28rem] overflow-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead><tr className="text-left text-xs text-muted">{head.map((h) => <th key={h} className="py-1.5 pr-3 font-semibold">{h}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-brand-100">{r.map((v, j) => <td key={j} className="py-1.5 pr-3">{v}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

export default async function Page({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  await requirePageAccess("reports.view");
  const asked = Number((await searchParams).days);
  const days = RANGES.find((d) => d === asked) ?? 30;
  const header = (
    <PageHeader title="Email analytics" description="Read from Instantly for the mailboxes connected to it.">
      {RANGES.map((d) => <Link key={d} href={`/email-analytics?days=${d}`} className={`btn btn-sm ${d === days ? "bg-brand-600 text-white" : "btn-ghost"}`}>{d} days</Link>)}
      <Link className="btn-ghost" href="/instantly-contacts">Instantly contacts</Link>
    </PageHeader>
  );
  if (isDemo) return <>{header}<Card><Empty title="Demo mode">Connect Instantly to see real numbers.</Empty></Card></>;

  const day = (ago: number) => new Date(Date.now() - ago * 86400_000).toISOString().slice(0, 10);
  const from = day(days - 1);
  const to = day(0);
  const problems: string[] = [];
  const get = <T,>(label: string, job: Promise<T>, empty: T) => job.catch((e: Error) => { problems.push(`${label}: ${e.message}`); return empty; });

  const [settings, campaigns, leads, messages] = await Promise.all([getSettings(), db().list("campaigns"), db().list("leads"), db().list("messages", { channel: "email", direction: "outbound" })]);
  const mine = campaigns.filter((c) => c.instantly_campaign_id);
  const nameOf = new Map(mine.map((c) => [c.instantly_campaign_id!, c.name]));
  const accounts = await get("Mailboxes", instantly.listAccounts().then((r) => r.items ?? []), []);
  const emails = accounts.map((a) => a.email);

  const [overview, totals, daily, mailboxes, warmup, steps, live] = await Promise.all([
    get("Totals", instantly.overview(from, to), null),
    get("Campaigns", instantly.allCampaignTotals(from, to), []),
    get("Daily", instantly.dailyTotals(from, to), []),
    Promise.all(emails.map((email) => get(email, instantly.mailboxDaily(email, from, to), []))),
    emails.length ? get("Warm-up", instantly.warmupTotals(emails), {}) : Promise.resolve({}),
    Promise.all(mine.map(async (c) => ({ name: c.name, rows: await get(c.name, instantly.stepTotals(c.instantly_campaign_id!), []) }))),
    get("Contacts", allInstantlyLeads(), []),
  ]);
  await get("Saving numbers", saveStats(live), undefined);
  const stats = await storedStats();

  const sent = overview?.emails_sent_count ?? 0;
  const bounced = overview?.bounced_count ?? 0;
  const contacted = overview?.contacted_count ?? 0;
  const tiles: [string, string | number, string][] = overview ? [
    ["Emails sent", sent, `${contacted} people contacted`],
    ["Delivered", Math.max(0, sent - bounced), "Sent minus bounced. Includes mail that went to spam."],
    ["Bounced", bounced, rate(bounced, sent)],
    ["Opened", overview.open_count_unique, settings.track_opens ? `${rate(overview.open_count_unique, contacted)} of people contacted` : "Open counting is off"],
    ["Clicked", overview.link_click_count_unique, settings.track_clicks ? `${rate(overview.link_click_count_unique, contacted)} of people contacted` : "Click counting is off"],
    ["Replied", overview.reply_count_unique, `${rate(overview.reply_count_unique, contacted)} of people contacted`],
    ["Unsubscribed", overview.unsubscribed_count, rate(overview.unsubscribed_count, contacted)],
  ] : [];

  const sentTo = new Map<string, number>();
  const leadById = new Map(leads.map((l) => [l.id, l]));
  for (const m of messages) {
    const email = leadById.get(m.lead_id)?.email;
    if (m.author === "sequence" && email) sentTo.set(email, (sentTo.get(email) ?? 0) + 1);
  }
  const yes = (on: boolean) => (on ? "Yes" : "");

  return (
    <>
      {header}
      {problems.length > 0 && <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">Some numbers could not be read. {problems.join(" · ")}</p>}
      {(settings.track_opens || settings.track_clicks) && <p className="mb-3 text-xs text-muted">Opens and clicks are counted only for campaigns saved with tracking on, from that moment. Earlier emails show none.</p>}

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
        {tiles.map(([label, value, hint]) => (
          <Card key={label} className="!p-3">
            <p className="text-xs text-muted">{label}</p>
            <p className="text-2xl font-bold text-brand-700">{value}</p>
            <p className="text-[11px] text-muted">{hint}</p>
          </Card>
        ))}
      </div>

      <Card className="mb-4">
        <h2 className="mb-1 font-semibold">Inbox or spam</h2>
        <p className="mb-3 text-xs text-muted">No tool can see which folder a real recipient&apos;s email landed in. These figures are from Instantly warm-up mail between test mailboxes, the closest measure of how each mailbox is treated.</p>
        <div className="flex flex-wrap gap-3">
          {accounts.map((a) => {
            const w = (warmup as { aggregate_data?: Record<string, { sent?: number; landed_inbox?: number; landed_spam?: number }> }).aggregate_data?.[a.email];
            const total = (w?.landed_inbox ?? 0) + (w?.landed_spam ?? 0);
            return (
              <div key={a.email} className="rounded-xl border border-white bg-white/75 p-3 text-sm">
                <p className="font-medium">{a.email}</p>
                {total ? (
                  <p className="mt-1 flex gap-1.5"><Badge tone="good">Inbox {rate(w!.landed_inbox ?? 0, total)}</Badge><Badge tone={w!.landed_spam ? "bad" : "plain"}>Spam {w!.landed_spam ?? 0} of {total}</Badge></p>
                ) : <p className="mt-1 text-xs text-muted">No warm-up figures. Turn warm-up on for this mailbox.</p>}
              </div>
            );
          })}
          {!accounts.length && <p className="text-sm text-muted">No mailbox is connected in Instantly.</p>}
        </div>
      </Card>

      <Table title="By mailbox" name="mailboxes" head={["Mailbox", "Sent", "Bounced", "Opened", "Clicked", "Replied"]}
        rows={emails.map((email, i) => {
          const sum = (k: "sent" | "bounced" | "unique_opened" | "unique_clicks" | "unique_replies") => mailboxes[i].reduce((n, d) => n + (d[k] ?? 0), 0);
          return [email, sum("sent"), sum("bounced"), sum("unique_opened"), sum("unique_clicks"), sum("unique_replies")];
        })} />

      <Table title="By campaign" name="campaigns" head={["Campaign", "Sent", "People contacted", "Opened", "Clicked", "Replied", "Bounced", "Unsubscribed"]}
        note="Instantly may drop a removed contact from these campaign totals. The per-person numbers below are kept by this app."
        rows={totals.map((t) => [nameOf.get(t.campaign_id) ?? t.campaign_name, t.emails_sent_count, t.contacted_count, t.open_count_unique, t.link_click_count_unique, t.reply_count_unique, t.bounced_count, t.unsubscribed_count])} />

      <Table title="By email in the sequence" name="sequence-steps" head={["Campaign", "Email", "Sent", "Opened", "Clicked", "Replied"]}
        rows={steps.flatMap((s) => s.rows.filter((r) => r.step != null && r.step !== "").sort((a, b) => Number(a.step) - Number(b.step) || Number(a.variant) - Number(b.variant)).map((r) => [s.name, `Email ${Number(r.step) + 1}${Number(r.variant) ? ` (version ${Number(r.variant) + 1})` : ""}`, r.sent, r.unique_opened, r.unique_clicks, r.unique_replies]))} />

      <Table title="By day" name="daily" head={["Date", "Sent", "People contacted", "Opened", "Clicked", "Replied"]}
        rows={[...daily].reverse().map((d) => [d.date, d.sent, d.contacted, d.unique_opened, d.unique_clicks, d.unique_replies])} />

      <Table title="By person" name="people" head={["Person", "Email", "Campaign", "Emails sent", "Opens", "Clicks", "Replied", "Bounced", "Unsubscribed", "Last email"]}
        note="All time, including people since removed from Instantly."
        rows={[...stats].sort((a, b) => (b.lastContact ?? "").localeCompare(a.lastContact ?? "")).map((s) => [
          s.name || s.email, s.email, nameOf.get(s.campaign) ?? "", sentTo.get(s.email) ?? (s.lastContact ? "1 or more" : 0), s.opens, s.clicks, yes(s.replies > 0), yes(s.status === -1), yes(s.status === -2), fmtDateTime(s.lastContact),
        ])} />
    </>
  );
}
