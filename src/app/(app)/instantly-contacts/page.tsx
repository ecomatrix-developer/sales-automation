import Link from "next/link";
import { ActionButton } from "@/components/client";
import { CsvButton } from "@/components/csv-button";
import { Badge, Card, Empty, PageHeader, type Tone } from "@/components/ui";
import { freeInstantly } from "@/lib/actions/workspace";
import { can, requirePageAccess } from "@/lib/auth";
import { getSettings } from "@/lib/core";
import { isDemo } from "@/lib/env";
import { instantly } from "@/lib/integrations/instantly";
import { saveStats, storedStats } from "@/lib/services/email-stats";
import { contactRows } from "@/lib/services/instantly-leads";
import { fmtDateTime } from "@/lib/time";

export const metadata = { title: "Instantly contacts" };
export const maxDuration = 60;

const STATUS: Record<number, [string, Tone]> = {
  1: ["In sequence", "brand"], 2: ["Paused", "warn"], 3: ["Finished", "good"], [-1]: ["Bounced", "bad"], [-2]: ["Unsubscribed", "bad"], [-3]: ["Skipped", "warn"],
};

export default async function Page() {
  const user = await requirePageAccess("reports.view");
  const manage = can(user, "campaigns.manage");
  const settings = await getSettings();
  let problem = "";
  const fail = (e: Error) => { problem = e.message; return null; };
  const [rows, plan] = isDemo ? [null, null] : await Promise.all([contactRows().catch(fail), instantly.planDetails().catch(() => null)]);
  if (rows) await saveStats(rows.map((r) => r.lead)).catch(fail);
  const removed = (await storedStats()).filter((s) => s.removedAt).sort((a, b) => b.removedAt!.localeCompare(a.removedAt!));
  const outreach = plan?.subscriptions?.outreach;
  const used = rows?.length ?? outreach?.current_lead_count ?? 0;
  const limit = outreach?.total_lead_limit;
  const ready = rows?.filter((r) => r.ours && r.reason).length ?? 0;

  return (
    <>
      <PageHeader title="Instantly contacts" description="Everyone stored in Instantly right now. Each one takes a place on your Instantly plan until removed.">
        <Link className="btn-ghost" href="/email-analytics">Email analytics</Link>
        {manage && <ActionButton className="btn-primary" action={freeInstantly.bind(null, undefined)} confirm={`Remove ${ready} finished contact(s) from Instantly now? Their numbers and history stay in this app.`} disabled={!ready}>Free up space now ({ready})</ActionButton>}
      </PageHeader>

      {isDemo && <Card><Empty title="Demo mode">Connect Instantly to see your contacts.</Empty></Card>}
      {problem && <p className="mb-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">Instantly did not answer: {problem}</p>}

      {rows && (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-3">
            {[
              ["Places used", limit ? `${used} of ${limit}` : String(used), outreach?.plan_name ? `Instantly plan: ${outreach.plan_name}` : ""],
              ["Places free", limit ? String(Math.max(0, limit - used)) : "Unknown", ""],
              ["Removed by this app", String(removed.length), settings.instantly_cleanup ? `Automatic. Finished sequences after ${settings.cleanup_after_days} day(s).` : "Automatic removal is off in Settings."],
            ].map(([label, value, hint]) => (
              <Card key={label}>
                <p className="text-xs text-muted">{label}</p>
                <p className="text-2xl font-bold text-brand-700">{value}</p>
                <p className="text-[11px] text-muted">{hint}</p>
              </Card>
            ))}
          </div>

          <Card className="mb-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="font-semibold">In Instantly now ({rows.length})</h2>
              {rows.length > 0 && <CsvButton name="instantly-contacts" header={["Email", "Name", "Company", "Campaign", "Status", "Opens", "Clicks", "Replies", "Last contact"]}
                rows={rows.map(({ lead: l, campaignName }) => [l.email ?? "", `${l.first_name ?? ""} ${l.last_name ?? ""}`.trim(), l.company_name ?? "", campaignName, STATUS[l.status ?? 1]?.[0] ?? "", l.email_open_count ?? 0, l.email_click_count ?? 0, l.email_reply_count ?? 0, fmtDateTime(l.timestamp_last_contact)])} />}
            </div>
            {!rows.length ? <Empty title="Instantly is empty">No contacts are taking a place.</Empty> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-sm">
                  <thead><tr className="text-left text-xs text-muted">{["Person", "Campaign", "Status", "Opens", "Clicks", "Replies", "Last email", "Next cleanup", ""].map((h) => <th key={h} className="py-1.5 pr-3 font-semibold">{h}</th>)}</tr></thead>
                  <tbody>
                    {rows.map(({ lead: l, campaignName, ours, reason }) => (
                      <tr key={l.id} className="border-t border-brand-100">
                        <td className="py-2 pr-3"><p className="font-medium">{`${l.first_name ?? ""} ${l.last_name ?? ""}`.trim() || l.email}</p><p className="text-xs text-muted">{l.email}</p></td>
                        <td className="pr-3">{campaignName}</td>
                        <td className="pr-3"><Badge tone={STATUS[l.status ?? 1]?.[1]}>{STATUS[l.status ?? 1]?.[0] ?? l.status}</Badge></td>
                        <td className="pr-3">{l.email_open_count ?? 0}</td>
                        <td className="pr-3">{l.email_click_count ?? 0}</td>
                        <td className="pr-3">{l.email_reply_count ?? 0}</td>
                        <td className="pr-3 text-xs">{fmtDateTime(l.timestamp_last_contact) || "Not yet"}</td>
                        <td className="pr-3 text-xs">{!ours ? "Kept: not from this app" : reason ? `Remove: ${reason}` : "Stays"}</td>
                        <td className="text-right">{manage && <ActionButton className="btn-ghost btn-sm" action={freeInstantly.bind(null, l.id)} confirm={`Remove ${l.email} from Instantly? No more campaign emails will go to them.`}>Remove</ActionButton>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {removed.length > 0 && (
        <Card>
          <h2 className="mb-2 font-semibold">Removed from Instantly ({removed.length})</h2>
          <div className="max-h-96 overflow-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead><tr className="text-left text-xs text-muted">{["Person", "Why", "When"].map((h) => <th key={h} className="py-1.5 pr-3 font-semibold">{h}</th>)}</tr></thead>
              <tbody>{removed.slice(0, 500).map((s) => (
                <tr key={s.email} className="border-t border-brand-100">
                  <td className="py-1.5 pr-3">{s.name || s.email} <span className="text-xs text-muted">{s.email}</span></td>
                  <td className="pr-3">{s.removedReason}</td>
                  <td className="text-xs">{fmtDateTime(s.removedAt)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
