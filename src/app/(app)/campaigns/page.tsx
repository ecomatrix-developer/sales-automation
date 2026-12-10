import Link from "next/link";
import { Badge, PageHeader, type Tone } from "@/components/ui";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";

export const metadata = { title: "Campaigns" };
const TONE: Record<string, Tone> = { draft: "plain", approved: "brand", active: "good", paused: "warn" };

export default async function Page() {
  await requireUser();
  const [campaigns, enrollments] = await Promise.all([db().list("campaigns", {}, { orderBy: "code" }), db().list("enrollments", { channel: "email" })]);
  return (
    <>
      <PageHeader title="Email campaigns" description="One campaign per service, each with its own audience, templates and sequence.">
        <Link className="btn-ghost" href="/linkedin-sequence">LinkedIn messages</Link>
      </PageHeader>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {campaigns.map((c) => {
          const mine = enrollments.filter((e) => e.campaign_id === c.id);
          return (
            <Link key={c.id} href={`/campaigns/${c.code}`} className="glass group flex flex-col p-5 transition hover:-translate-y-0.5">
              <div className="flex items-center justify-between">
                <span className="font-display grid h-10 w-10 place-items-center rounded-xl bg-brand-600 text-lg font-bold text-gold-400">{c.code}</span>
                <Badge tone={TONE[c.status]}>{c.status}</Badge>
              </div>
              <h2 className="mt-3 text-lg font-semibold group-hover:text-brand-600">{c.name}</h2>
              <p className="mt-1 flex-1 text-sm text-muted">{c.audience}</p>
              <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-brand-100 pt-3 text-center">
                <div><dd className="font-display text-xl font-bold">{mine.length}</dd><dt className="text-xs text-muted">leads</dt></div>
                <div><dd className="font-display text-xl font-bold">{c.steps.length}</dd><dt className="text-xs text-muted">emails</dt></div>
                <div><dd className="font-display text-xl font-bold">{mine.filter((e) => ["positive", "meeting"].includes(e.stage)).length}</dd><dt className="text-xs text-muted">positive</dt></div>
              </dl>
              <p className="mt-2 text-xs text-muted">{c.synced_at ? "Synced to Instantly" : "Not synced to Instantly yet"}</p>
            </Link>
          );
        })}
      </div>
    </>
  );
}
