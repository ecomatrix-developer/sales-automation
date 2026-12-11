import Link from "next/link";
import { notFound } from "next/navigation";
import { CampaignEditor } from "@/components/campaign-editor";
import { Badge, PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/core";
import { db } from "@/lib/db";
import { isDemo } from "@/lib/env";
import { instantly, type CampaignStats } from "@/lib/integrations/instantly";
import { visibleLeads } from "@/lib/queries";
import { campaignChecks } from "@/lib/services/campaigns";

export const maxDuration = 60;

export default async function Page({ params }: { params: Promise<{ code: string }> }) {
  const user = await requireUser();
  const { code } = await params;
  const campaign = await db().get("campaigns", { code });
  if (!campaign) notFound();
  const settings = await getSettings();
  const leads = await visibleLeads(user);
  const enrollments = await db().list("enrollments", { campaign_id: campaign.id });
  const sample = leads.find((l) => enrollments.some((e) => e.lead_id === l.id)) ?? leads[0] ?? null;
  const mailboxes = (await db().list("accounts", { channel: "email" })).map(({ external_id, name }) => ({ external_id, name }));

  let stats: CampaignStats | undefined;
  if (!isDemo && campaign.instantly_campaign_id) {
    // Results are a nice-to-have: the editor must still open if Instantly is unreachable.
    stats = await instantly.campaignStats(campaign.instantly_campaign_id).then((r) => r[0], () => undefined);
  }

  return (
    <>
      <PageHeader title={`${campaign.code}. ${campaign.name}`} description={campaign.audience}>
        <Badge tone={campaign.status === "active" ? "good" : "brand"}>{campaign.status}</Badge>
        <Link className="btn-ghost" href="/automation?channel=email">{enrollments.length} lead(s) on the board</Link>
        <Link className="btn-ghost" href="/leads?channel=email">Add leads</Link>
      </PageHeader>
      {stats && (
        <dl className="glass mb-4 grid grid-cols-3 gap-2 p-4 text-center md:grid-cols-6">
          {([["Leads", stats.leads_count], ["Contacted", stats.contacted_count], ["Emails sent", stats.emails_sent_count], ["Replies", stats.reply_count], ["Bounced", stats.bounced_count], ["Unsubscribed", stats.unsubscribed_count]] as const).map(([label, value]) => (
            <div key={label}><dd className="font-display text-xl font-bold">{value ?? 0}</dd><dt className="text-xs text-muted">{label}</dt></div>
          ))}
        </dl>
      )}
      <CampaignEditor
        key={`${campaign.id}-${campaign.status}`}
        initial={campaign}
        mailboxes={mailboxes}
        settings={settings}
        sample={sample}
        issues={campaignChecks(campaign, settings)}
        canEdit={can(user.role, "campaigns.manage")}
      />
    </>
  );
}
