import { can, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { money, runCost } from "@/lib/leadgen/cost";
import { apifyMonth } from "@/lib/leadgen/providers";

/** What lead generation has cost so far. Shown only to people who can run searches. */
export async function LeadCosts() {
  if (!can(await requireUser(), "leads.bulk")) return null;
  const [runs, saved, month] = await Promise.all([db().list("lead_runs"), db().count("leads", { source: "generated" }), apifyMonth()]);
  const spent = runs.map(runCost).reduce((a, b) => ({ apify: a.apify + b.apify, claude: a.claude + b.claude, total: a.total + b.total }), { apify: 0, claude: 0, total: 0 });
  const tiles = [
    ...(month ? [["Apify this month", `${money(month.used)} of $${month.limit}`, month.resets ? `Resets after ${new Date(month.resets).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}` : "From your Apify account"]] : []),
    ["All searches", money(spent.total), `Apify ${money(spent.apify)} · Claude ${money(spent.claude)}`],
    ["Generated leads saved", String(saved), saved && spent.total ? `about ${money(spent.total / saved)} each` : "Strong and possible fits"],
  ];
  return (
    <dl className="mb-3 grid gap-2 sm:grid-cols-3" aria-label="Lead generation cost">
      {tiles.map(([label, value, hint]) => (
        <div key={label} className="glass px-4 py-3">
          <dt className="text-xs text-muted">{label}</dt>
          <dd className="font-display text-xl font-bold">{value}</dd>
          <dd className="text-xs text-muted">{hint}</dd>
        </div>
      ))}
    </dl>
  );
}
