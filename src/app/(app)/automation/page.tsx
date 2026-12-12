import { Kanban, type KanbanCard } from "@/components/kanban";
import { SendingControls } from "@/components/sending-controls";
import { TaskList, type Task } from "@/components/tasks";
import { ChannelSwitch, PageHeader, parseChannel } from "@/components/ui";
import { can, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { leadsByIds } from "@/lib/queries";
import { nextAction } from "@/lib/services/linkedin";
import { boardStatus } from "@/lib/services/readiness";
import type { Enrollment } from "@/lib/types";

export const metadata = { title: "Automation" };
export const maxDuration = 60;

const ago = (iso: string) => {
  const h = Math.floor((Date.now() - new Date(iso).getTime()) / 3600_000);
  return h < 1 ? "now" : h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
};

const when = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

function nextStep(e: Enrollment, emails = Infinity) {
  if (e.stage === "ready") return "Waiting for you to start";
  if (e.state === "completed") return "Sequence finished";
  if (e.state !== "active") return "Stopped";
  const later = e.next_action_at && e.next_action_at > new Date().toISOString() ? when(e.next_action_at) : null;
  if (e.channel === "email")
    return e.stage === "started" ? "In Instantly, first email on schedule" : e.step >= emails ? "All emails sent, waiting for a reply" : `${e.step} of ${emails} sent, next on schedule`;
  if (e.stage === "started") return later ? `Invitation retries ${later}` : "Invitation queued";
  if (e.stage === "request_sent") return "Waiting for them to accept";
  if (e.stage === "accepted") return later ? `First message ${later}` : "First message queued";
  return later ? `Follow-up ${later}` : "Follow-up queued";
}

export default async function Page({ searchParams }: { searchParams: Promise<{ channel?: string }> }) {
  const user = await requireUser();
  const channel = parseChannel((await searchParams).channel);
  const status = await boardStatus(channel);
  const settings = status.settings;
  const [enrollments, campaigns, drafts, messages] = await Promise.all([
    db().list("enrollments", { channel }, { orderBy: "last_activity_at", desc: true }),
    db().list("campaigns", {}, { orderBy: "code" }),
    db().list("drafts", { status: ["pending", "failed"], channel }),
    db().list("messages", { channel, direction: "inbound" }, { orderBy: "created_at", desc: true, limit: 2000 }),
  ]);
  const leads = new Map((await leadsByIds(user, enrollments.map((e) => e.lead_id))).map((l) => [l.id, l]));
  const byId = new Map(campaigns.map((c) => [c.id, c]));
  const mine = enrollments.filter((e) => leads.has(e.lead_id));
  const otherCount = await db().count("enrollments", { channel: channel === "email" ? "linkedin" : "email" });

  const cards: KanbanCard[] = mine.map((e) => {
    const l = leads.get(e.lead_id)!;
    const reply = user.base === "developer" ? undefined : messages.find((m) => m.lead_id === l.id && m.direction === "inbound");
    return {
      id: e.id, leadId: l.id, name: `${l.first_name} ${l.last_name}`.trim(), title: l.title, company: l.company,
      campaign: e.campaign_id ? byId.get(e.campaign_id)?.code ?? "?" : l.best_campaign ?? "", campaignId: e.campaign_id, stage: e.stage,
      note: reply?.body.slice(0, 120) ?? "",
      next: nextStep(e, byId.get(e.campaign_id ?? "")?.steps.length), last: ago(e.last_activity_at), score: l.score, hasDraft: drafts.some((d) => d.lead_id === l.id), error: e.last_error,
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
        <ChannelSwitch channel={channel} path="/automation" counts={{ email: channel === "email" ? mine.length : otherCount, linkedin: channel === "linkedin" ? mine.length : otherCount }} />
      </PageHeader>
      <SendingControls
        channel={channel}
        settings={settings}
        windowOpen={status.windowOpen}
        nextOpening={status.nextOpening}
        blockers={status.blockers}
        canManage={can(user, "settings.manage")}
        canRun={can(user, "automation.run")}
      />
      {channel === "linkedin" && settings.linkedin_mode === "manual" && <TaskList tasks={tasks} />}
      <Kanban key={channel} cards={cards} channel={channel} campaigns={campaigns.map(({ id, code, name }) => ({ id, code, name }))} canStart={can(user, "automation.run")} noteDefault={settings.linkedin_send_note} />
    </>
  );
}
