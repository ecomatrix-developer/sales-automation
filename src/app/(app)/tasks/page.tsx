import Link from "next/link";
import { FollowUps } from "@/components/follow-ups";
import { Badge, Card, Empty, PageHeader } from "@/components/ui";
import { can, requirePageAccess } from "@/lib/auth";
import { db } from "@/lib/db";
import { visibleLeads } from "@/lib/queries";

export const metadata = { title: "My day" };

export default async function Page() {
  const user = await requirePageAccess("leads.edit");
  const [leads, drafts, enrollments] = await Promise.all([
    visibleLeads(user),
    db().list("drafts", { status: ["pending", "failed"] }),
    db().list("enrollments", { stage: ["positive", "neutral"] }),
  ]);
  const byId = new Map(leads.map((l) => [l.id, l]));
  const horizon = Date.now() + 86400_000; // anything due by tomorrow morning
  const due = leads
    .filter((l) => l.follow_up_at && Date.parse(l.follow_up_at) <= horizon)
    .sort((a, b) => a.follow_up_at!.localeCompare(b.follow_up_at!))
    .map((l) => ({ id: l.id, name: `${l.first_name} ${l.last_name}`.trim(), company: l.company, note: l.follow_up_note || "Follow up", due: l.follow_up_at!.slice(0, 10), overdue: Date.parse(l.follow_up_at!) < Date.now() - 86400_000 }));
  const upcoming = leads.filter((l) => l.follow_up_at && Date.parse(l.follow_up_at) > horizon).length;
  const waiting = drafts.filter((d) => byId.has(d.lead_id));
  const warm = enrollments.filter((e) => e.stage === "positive" && byId.has(e.lead_id)).map((e) => byId.get(e.lead_id)!);

  return (
    <>
      <PageHeader title="My day" description="What needs you today: replies to approve, follow-ups that came due, and warm people with no meeting yet." />
      <div className="space-y-4">
        <Card className="p-4">
          <h2 className="mb-2 font-semibold">Replies waiting for approval <Badge tone={waiting.length ? "warn" : "plain"}>{waiting.length}</Badge></h2>
          {waiting.length ? (
            <Link className="btn-gold" href="/inbox">Open Approvals</Link>
          ) : <p className="text-sm text-muted">Nothing waiting.</p>}
        </Card>
        <Card className="p-4">
          <h2 className="mb-2 font-semibold">Follow-ups due <Badge tone={due.length ? "warn" : "plain"}>{due.length}</Badge></h2>
          {due.length ? <FollowUps items={due} canEdit={can(user, "leads.edit")} /> : <Empty title="No follow-ups due">Set a follow-up date when you log a call or meeting. &ldquo;Not now&rdquo; and out-of-office replies appear here on their own.</Empty>}
          {upcoming > 0 && <p className="mt-2 text-xs text-muted">{upcoming} more later.</p>}
        </Card>
        <Card className="p-4">
          <h2 className="mb-2 font-semibold">Interested, no meeting yet <Badge tone="plain">{warm.length}</Badge></h2>
          {warm.length ? (
            <ul className="grid gap-1.5 text-sm sm:grid-cols-2">
              {warm.slice(0, 20).map((l) => <li key={l.id} className="rounded-lg border border-white bg-white/75 px-3 py-2"><b>{l.first_name} {l.last_name}</b> <span className="text-muted">{l.company}</span></li>)}
            </ul>
          ) : <p className="text-sm text-muted">Nobody is waiting on a meeting.</p>}
        </Card>
      </div>
    </>
  );
}
