import { NextResponse } from "next/server";
import { env, integrationStatus } from "@/lib/env";
import { runGuardrails, secretMatches, syncCampaignLeads, syncInbox, syncSentEmails } from "@/lib/services/events";
import { runLinkedin } from "@/lib/services/linkedin";
import { syncLinkedin } from "@/lib/services/linkedin-sync";
import { stepAllRuns } from "@/lib/leadgen/engine";
import { recordHeartbeat } from "@/lib/services/readiness";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ job: string }> }) {
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? null;
  if (!secretMatches(token, env.cronSecret)) return new NextResponse("Unauthorized", { status: 401 });
  const { job } = await params;
  try {
    await recordHeartbeat();
    if (job === "linkedin") return NextResponse.json(await runLinkedin());
    if (job === "leadgen") return NextResponse.json({ stepped: await stepAllRuns() });
    if (job === "guardrails") return NextResponse.json(await runGuardrails());
    if (job === "sync") {
      const status = integrationStatus();
      const result: Record<string, unknown> = {};
      // One channel failing must not stop the other.
      if (status.instantly)
        result.email = await syncInbox().then(() => syncSentEmails()).then(syncCampaignLeads).then((updated) => ({ updated })).catch((e: Error) => ({ error: e.message }));
      if (status.unipile) result.linkedin = await syncLinkedin().catch((e: Error) => ({ error: e.message }));
      return NextResponse.json(result);
    }
    return new NextResponse("Not found", { status: 404 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
