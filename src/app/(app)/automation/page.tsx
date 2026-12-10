import Link from "next/link";
import { Kanban, type KanbanCard } from "@/components/kanban";
import { TaskList, type Task } from "@/components/tasks";
import { ChannelSwitch, PageHeader, parseChannel } from "@/components/ui";
import { can, requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/core";
import { db } from "@/lib/db";
import { visibleLeads } from "@/lib/queries";
import { nextAction } from "@/lib/services/linkedin";

export const metadata = { title: "Automation" };
export const maxDuration = 60;

const ago = (iso: string) => {
  const h = Math.floor((Date.now() - new Date(iso).getTime()) / 3600_000);
  return h < 1 ? "now" : h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
};

export default async function Page({ searchParams }: { searchParams: Promise<{ channel?: string }> }) {
  const user = await requireUser();
  const channel = parseChannel((await searchParams).channel);
  const settings = await getSettings();
  const leads = new Map((await visibleLeads(user)).map((l) => [l.id, l]));
  const [enrollments, campaigns, drafts, messages] = await Promise.all([
    db().list("enrollments", {}, { orderBy: "last_activity_at", desc: true }),
    db().list("campaigns", {}, { orderBy: "code" }),
    db().list("drafts", { status: ["pending", "failed"], channel }),
    db().list("messages", { channel }, { orderBy: "created_at", desc: true, limit: 2000 }),
  ]);
  const byId = new Map(campaigns.map((c) => [c.id, c]));
  const mine = enrollments.filter((e) => e.channel === channel && leads.has(e.lead_id));

  const cards: KanbanCard[] = mine.map((e) => {
    const l = leads.get(e.lead_id)!;
    const reply = user.role === "developer" ? undefined : messages.find((m) => m.lead_id === l.id && m.direction === "inbound");
    return {
      id: e.id, leadId: l.id, name: `${l.first_name} ${l.last_name}`.trim(), title: l.title, company: l.company,
      campaign: e.campaign_id ? byId.get(e.campaign_id)?.code ?? "?" : l.best_campaign ?? "", campaignId: e.campaign_id, stage: e.stage,
      note: reply?.body.slice(0, 120) ?? "",
      last: ago(e.last_activity_at), score: l.score, hasDraft: drafts.some((d) => d.lead_id === l.id), error: e.last_error,
    };
  });

  const tasks: Task[] =
    channel === "linkedin" && settings.linkedin_mode === "manual"
      ? mine
          .filter((e) => e.state === "active" && e.stage !== "ready")
          .flatMap((e) => {
            const l = leads.get(e.lead_id)!;
            const a = nextAction(e, l, campaigns, settings);
            const due = !e.next_action_at || e.next_action_at <= new Date().toISOString();
            if (a.type === "done" || (a.type !== "wait" && !due)) return [];
            return [{ id: e.id, name: `${l.first_name} ${l.last_name}`, company: l.company, url: l.linkedin_url, type: a.type, text: a.text }];
          })
          .slice(0, settings.linkedin_cap_max)
      : [];

  return (
    <>
      <PageHeader title="Automation" description={channel === "email" ? "Email sequences run inside Instantly. A reply stops the sequence." : `LinkedIn is in ${settings.linkedin_mode} mode. A reply on either channel stops both.`}>
        <ChannelSwitch channel={channel} path="/automation" counts={{ email: enrollments.filter((e) => e.channel === "email" && leads.has(e.lead_id)).length, linkedin: enrollments.filter((e) => e.channel === "linkedin" && leads.has(e.lead_id)).length }} />
      </PageHeader>
      {channel === "linkedin" && !settings.linkedin_sequence_approved && (
        <p className="mb-3 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-amber-900">
          LinkedIn messages are not approved yet, so nothing can be sent. <Link className="font-semibold underline" href="/linkedin-sequence">Review and approve them</Link>.
        </p>
      )}
      {channel === "linkedin" && settings.linkedin_mode === "manual" && <TaskList tasks={tasks} />}
      <Kanban key={channel} cards={cards} channel={channel} campaigns={campaigns.map(({ id, code, name }) => ({ id, code, name }))} canStart={can(user.role, "automation.run")} />
    </>
  );
}
