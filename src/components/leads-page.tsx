import { LeadsTable, type Row } from "./leads-table";
import { ChannelSwitch, PageHeader, parseChannel } from "./ui";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { visibleLeads } from "@/lib/queries";

export async function LeadsPage({ path, title, description, source, searchParams }: {
  path: string; title: string; description: string; source?: "generated"; searchParams: Promise<{ channel?: string }>;
}) {
  const user = await requireUser();
  const channel = parseChannel((await searchParams).channel);
  const leads = (await visibleLeads(user)).filter((l) => !source || l.source === source);
  const enrollments = await db().list("enrollments", { channel });
  const stage = new Map(enrollments.map((e) => [e.lead_id, e.stage]));
  const campaigns = (await db().list("campaigns", {}, { orderBy: "code" })).map(({ id, code, name }) => ({ id, code, name }));
  const rows: Row[] = leads.map((l) => ({ ...l, stage: stage.get(l.id) ?? null }));
  return (
    <>
      <PageHeader title={title} description={description}>
        <ChannelSwitch channel={channel} path={path} counts={{ email: leads.filter((l) => l.email).length, linkedin: leads.filter((l) => l.public_identifier).length }} />
      </PageHeader>
      <LeadsTable key={channel} rows={rows} channel={channel} campaigns={campaigns} role={user.role} source={source} />
    </>
  );
}
