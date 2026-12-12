import { ApprovalQueue, SimulateReply, type InboxItem } from "@/components/inbox";
import { ChannelSwitch, Empty, PageHeader, parseChannel } from "@/components/ui";
import { can, requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/core";
import { db } from "@/lib/db";
import { isDemo } from "@/lib/env";
import { leadsByIds, visibleLeads } from "@/lib/queries";

export const metadata = { title: "Approvals" };
export const maxDuration = 120;

export default async function Page({ searchParams }: { searchParams: Promise<{ channel?: string; draft?: string }> }) {
  const user = await requireUser();
  const params = await searchParams;
  const settings = await getSettings();
  const linked = params.draft ? await db().get("drafts", { id: params.draft }) : null;
  const channel = linked && !params.channel ? linked.channel : parseChannel(params.channel);
  const drafts = await db().list("drafts", { status: ["pending", "failed"] }, { orderBy: "created_at", desc: true });
  const leads = new Map((await leadsByIds(user, drafts.map((d) => d.lead_id))).map((l) => [l.id, l]));
  const all = drafts.filter((d) => leads.has(d.lead_id));
  const mine = all.filter((d) => d.channel === channel);
  const messages = mine.length ? await db().list("messages", { lead_id: mine.map((d) => d.lead_id), channel }, { orderBy: "created_at" }) : [];

  const items: InboxItem[] = mine.map((draft) => {
    const l = leads.get(draft.lead_id)!;
    return { draft: { ...draft, token_hash: null }, leadId: l.id, name: `${l.first_name} ${l.last_name}`.trim(), company: l.company, messages: messages.filter((m) => m.lead_id === l.id) };
  });
  const sample = isDemo ? (await visibleLeads(user)).find((l) => l.email) : undefined;

  return (
    <>
      <PageHeader title="Approvals" description="Replies drafted by the AI. Edit by hand or by prompt, then send. Nothing goes out on its own.">
        {isDemo && sample && <SimulateReply leadId={sample.id} channel={channel} />}
        <ChannelSwitch channel={channel} path="/inbox" counts={{ email: all.filter((d) => d.channel === "email").length, linkedin: all.filter((d) => d.channel === "linkedin").length }} />
      </PageHeader>
      {user.role === "developer" ? (
        <div className="glass"><Empty title="No access">Conversations are not visible to the developer role.</Empty></div>
      ) : (
        <ApprovalQueue key={channel} items={items} initial={params.draft} canSend={can(user.role, "replies.send") || settings.managers_can_approve} />
      )}
    </>
  );
}
