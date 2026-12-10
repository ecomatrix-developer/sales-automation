import Link from "next/link";
import { SequenceEditor } from "@/components/sequence-editor";
import { Badge, PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth";
import { getSettings } from "@/lib/core";
import { db } from "@/lib/db";
import { visibleLeads } from "@/lib/queries";

export const metadata = { title: "LinkedIn messages" };

export default async function Page() {
  const user = await requireUser();
  const [settings, campaigns, leads] = await Promise.all([getSettings(), db().list("campaigns", {}, { orderBy: "code" }), visibleLeads(user)]);
  return (
    <>
      <PageHeader title="LinkedIn messages" description="No campaigns on LinkedIn: everyone you add gets a connection request, then these messages once they accept.">
        <Badge tone={settings.linkedin_sequence_approved ? "good" : "warn"}>{settings.linkedin_sequence_approved ? "approved" : "needs approval"}</Badge>
        <Link className="btn-ghost" href="/automation?channel=linkedin">LinkedIn board</Link>
      </PageHeader>
      <SequenceEditor
        key={JSON.stringify([settings.linkedin_sequence, settings.linkedin_sequence_approved])}
        settings={settings}
        campaigns={campaigns}
        samples={leads.filter((l) => l.public_identifier).slice(0, 30)}
        canEdit={can(user.role, "campaigns.manage")}
      />
    </>
  );
}
