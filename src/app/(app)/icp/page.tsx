import { IcpEditor } from "@/components/icp-editor";
import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/core";
import { db } from "@/lib/db";
import { SOURCES } from "@/lib/leadgen/types";

export const metadata = { title: "Ideal customer" };

export default async function Page() {
  const user = await requireUser();
  const [{ icp }, prospects] = await Promise.all([getSettings(), db().list("prospects")]);
  const bySource = SOURCES.map((s) => {
    const mine = prospects.filter((p) => p.source === s.id);
    return {
      label: s.label, found: mine.length, strong: mine.filter((p) => p.tier === "hot").length,
      added: mine.filter((p) => p.status === "added").length, dismissed: mine.filter((p) => p.status === "dismissed").length,
    };
  }).filter((r) => r.found);
  const reasons = Object.entries(
    prospects.filter((p) => p.status === "dismissed").reduce<Record<string, number>>((out, p) => ({ ...out, [p.dismiss_reason]: (out[p.dismiss_reason] ?? 0) + 1 }), {}),
  ).sort((a, b) => b[1] - a[1]);

  return (
    <>
      <PageHeader title="Ideal customer" description="Who is worth contacting. Searches and scoring follow these rules." />
      <IcpEditor initial={icp} canEdit={can(user.role, "settings.manage")} />
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <section className="glass overflow-x-auto p-4 lg:col-span-2">
          <h2 className="mb-2 font-semibold">Which sources work</h2>
          {bySource.length ? (
            <table className="table">
              <thead><tr><th>Source</th><th>Found</th><th>Strong fit</th><th>Added</th><th>Dismissed</th></tr></thead>
              <tbody>{bySource.map((r) => <tr key={r.label}><td>{r.label}</td><td>{r.found}</td><td>{r.strong}</td><td>{r.added}</td><td>{r.dismissed}</td></tr>)}</tbody>
            </table>
          ) : <p className="text-sm text-muted">Run a search to see results here.</p>}
        </section>
        <section className="glass p-4">
          <h2 className="mb-2 font-semibold">Why results were dismissed</h2>
          {reasons.length ? (
            <ul className="space-y-1 text-sm">{reasons.map(([reason, count]) => <li key={reason} className="flex justify-between"><span className="capitalize">{reason}</span><b>{count}</b></li>)}</ul>
          ) : <p className="text-sm text-muted">Nothing dismissed yet. If one reason keeps coming up, tighten the rules above.</p>}
        </section>
      </div>
    </>
  );
}
