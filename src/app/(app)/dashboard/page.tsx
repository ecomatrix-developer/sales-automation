import Link from "next/link";
import { Card, ChannelSwitch, PageHeader, parseChannel, fmtDate, Empty } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/core";
import { db } from "@/lib/db";
import { visibleLeads } from "@/lib/queries";
import { bounceStats } from "@/lib/services/events";
import { stagesFor } from "@/lib/types";

export const metadata = { title: "Dashboard" };

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ channel?: string }> }) {
  const user = await requireUser();
  const channel = parseChannel((await searchParams).channel);
  const leads = await visibleLeads(user);
  const ids = new Set(leads.map((l) => l.id));
  const [allEnrollments, allDrafts, campaigns, accounts, activity, settings, bounce] = await Promise.all([
    db().list("enrollments", { channel }),
    db().list("drafts", { status: ["pending", "failed"] }),
    db().list("campaigns", {}, { orderBy: "code" }),
    db().list("accounts", { channel }),
    db().list("activity", {}, { orderBy: "created_at", desc: true, limit: 8 }),
    getSettings(),
    bounceStats(),
  ]);
  const enrollments = allEnrollments.filter((e) => ids.has(e.lead_id));
  const count = (...stages: string[]) => enrollments.filter((e) => stages.includes(e.stage)).length;
  const contacted = enrollments.filter((e) => !["ready", "started"].includes(e.stage)).length;
  const replied = count("positive", "neutral", "negative", "out_of_office", "meeting");
  const per100 = contacted ? ((count("meeting") / contacted) * 100).toFixed(1) : "0.0";
  const max = Math.max(1, ...stagesFor(channel).map((s) => count(s.id)));

  const stats = [
    ["Leads", leads.length, "in the master list", "/leads"],
    ["Contacted", contacted, `on ${channel === "email" ? "email" : "LinkedIn"}`, `/automation?channel=${channel}`],
    ["Replies", replied, `${count("positive", "meeting")} positive`, `/inbox?channel=${channel}`],
    ["Meetings per 100", per100, "the number that matters", `/automation?channel=${channel}`],
    ["Awaiting approval", allDrafts.filter((d) => ids.has(d.lead_id)).length, "drafted, not sent", "/inbox"],
  ] as const;

  return (
    <>
      <PageHeader title="Dashboard" description="Where outreach stands today.">
        <ChannelSwitch channel={channel} path="/dashboard" />
      </PageHeader>

      {!allEnrollments.length && (
        <p className="glass mb-4 flex flex-wrap items-center gap-3 p-4 text-sm">
          <span className="mr-auto"><b>New here?</b> The guide walks you from connecting an account to your first reply.</span>
          <Link className="btn-gold btn-sm" href="/guide">Open the guide</Link>
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {stats.map(([label, value, note, href]) => (
          <Link key={label} href={href} className="glass p-4 transition hover:-translate-y-0.5">
            <p className="text-xs font-semibold text-muted">{label}</p>
            <p className="font-display mt-1 text-3xl font-bold text-brand-700">{value}</p>
            <p className="text-xs text-muted">{note}</p>
          </Link>
        ))}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <h2 className="mb-4 font-semibold">Pipeline</h2>
          <ul className="space-y-2.5">
            {stagesFor(channel).map((s) => (
              <li key={s.id} className="flex items-center gap-3 text-sm">
                <span className="w-40 shrink-0 text-muted">{s.label}</span>
                <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-brand-100/70">
                  <span className="block h-full rounded-full" style={{ width: `${(count(s.id) / max) * 100}%`, background: s.color }} />
                </span>
                <span className="w-8 text-right font-semibold tabular-nums">{count(s.id)}</span>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <h2 className="mb-3 font-semibold">Sending health</h2>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-muted">Status</dt><dd className="font-semibold">{settings.sending_paused ? "Paused" : "On"}</dd></div>
            {channel === "email" ? (
              <>
                <div className="flex justify-between"><dt className="text-muted">Daily limit</dt><dd className="font-semibold">{settings.email_daily_limit} cold emails</dd></div>
                <div className="flex justify-between"><dt className="text-muted">Bounce rate (7 days)</dt><dd className="font-semibold">{bounce.rate.toFixed(1)}% <span className="font-normal text-muted">/ {settings.bounce_threshold}%</span></dd></div>
              </>
            ) : (
              <div className="flex justify-between"><dt className="text-muted">Mode</dt><dd className="font-semibold capitalize">{settings.linkedin_mode}</dd></div>
            )}
          </dl>
          <h3 className="mt-4 mb-2 text-xs font-semibold text-muted">Accounts</h3>
          <ul className="space-y-1.5 text-sm">
            {accounts.map((a) => (
              <li key={a.id} className="flex justify-between gap-2">
                <span className="truncate">{a.name}</span>
                <span className="shrink-0 text-muted">{channel === "linkedin" ? `${a.invites_today}/${a.daily_cap ?? "–"} invites` : a.status === "ok" ? "Connected" : a.status}</span>
              </li>
            ))}
            {!accounts.length && <li className="text-muted">None connected. <Link href="/accounts" className="underline">Add one</Link></li>}
          </ul>
        </Card>

        {channel === "email" && (
          <Card className="xl:col-span-2">
            <h2 className="mb-2 font-semibold">By campaign</h2>
            <div className="overflow-x-auto">
              <table className="table">
                <thead><tr><th>Campaign</th><th>In board</th><th>Contacted</th><th>Replied</th><th>Positive</th><th>Meetings</th></tr></thead>
                <tbody>
                  {campaigns.map((c) => {
                    const mine = enrollments.filter((e) => e.campaign_id === c.id);
                    const n = (f: (s: string) => boolean) => mine.filter((e) => f(e.stage)).length;
                    return (
                      <tr key={c.id}>
                        <td><Link className="font-semibold text-brand-700" href={`/campaigns/${c.code}`}>{c.code}. {c.name}</Link></td>
                        <td>{mine.length}</td>
                        <td>{n((s) => !["ready", "started"].includes(s))}</td>
                        <td>{n((s) => ["positive", "neutral", "negative", "meeting", "out_of_office"].includes(s))}</td>
                        <td>{n((s) => s === "positive")}</td>
                        <td>{n((s) => s === "meeting")}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )}

        <Card>
          <h2 className="mb-2 font-semibold">Recent activity</h2>
          {!activity.length && <Empty title="Nothing yet" />}
          <ul className="space-y-2.5 text-sm">
            {(user.base === "manager" ? [] : activity).map((a) => (
              <li key={a.id}>
                <p><b>{a.action}</b> <span className="text-muted">{a.detail.slice(0, 80)}</span></p>
                <p className="text-xs text-muted">{a.actor} · {fmtDate(a.created_at)}</p>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </>
  );
}
