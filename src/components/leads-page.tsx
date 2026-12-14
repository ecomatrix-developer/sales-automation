import { Duplicates } from "./duplicates";
import { LeadsTable, type Row } from "./leads-table";
import { ChannelSwitch, PageHeader, parseChannel } from "./ui";
import { can, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { findDuplicates } from "@/lib/actions/leads";
import { visibleLeads } from "@/lib/queries";

export async function LeadsPage({ path, title, description, source, searchParams, summary }: {
  path: string; title: string; description: string; summary?: React.ReactNode; source?: "generated"; searchParams: Promise<{ channel?: string }>;
}) {
  const user = await requireUser();
  const channel = parseChannel((await searchParams).channel);
  const caps = {
    bulk: can(user, "leads.bulk"), delete: can(user, "leads.delete"), automation: can(user, "automation.run"),
    edit: can(user, "leads.edit"), masked: user.base === "developer",
  };
  const [visible, enrollments, campaignRows, profiles, duplicates] = await Promise.all([
    visibleLeads(user),
    db().list("enrollments", { channel }),
    db().list("campaigns", {}, { orderBy: "code" }),
    caps.bulk ? db().list("profiles", { active: true }) : Promise.resolve([]),
    caps.delete && !source ? findDuplicates().catch(() => []) : Promise.resolve([]),
  ]);
  const leads = visible.filter((l) => !source || l.source === source);
  const stage = new Map(enrollments.map((e) => [e.lead_id, e.stage]));
  const campaigns = campaignRows.map(({ id, code, name }) => ({ id, code, name }));
  // People you are already connected to on LinkedIn come first: they get a personal message, not a cold one.
  const rows: Row[] = leads
    .map((l) => ({ ...l, stage: stage.get(l.id) ?? null }))
    .sort((a, b) => Number(b.custom?.first_degree === "yes") - Number(a.custom?.first_degree === "yes"));
  return (
    <>
      <PageHeader title={title} description={description}>
        <ChannelSwitch channel={channel} path={path} counts={{ email: leads.filter((l) => l.email).length, linkedin: leads.filter((l) => l.public_identifier).length }} />
      </PageHeader>
      {summary}
      <Duplicates groups={duplicates} />
      <LeadsTable key={channel} rows={rows} channel={channel} campaigns={campaigns} caps={caps} owners={profiles.map((p) => ({ id: p.id, name: p.full_name || p.email }))} source={source} />
    </>
  );
}
