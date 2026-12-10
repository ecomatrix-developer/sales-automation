import { AgentStudio } from "@/components/agent-studio";
import { PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";

export const metadata = { title: "Master reply agent" };
export const maxDuration = 120;

export default async function Page() {
  const user = await requireUser();
  const [versions, docs] = await Promise.all([
    db().list("prompt_versions", {}, { orderBy: "created_at", desc: true }),
    db().list("knowledge_docs", {}, { orderBy: "created_at" }),
  ]);
  return (
    <>
      <PageHeader title="Master reply agent" description="One brain for every reply, on email and LinkedIn, across all six services. It drafts; you send." />
      <AgentStudio key={versions.find((v) => v.active)?.id} versions={versions} docs={docs} canEdit={can(user.role, "agent.manage")} />
    </>
  );
}
