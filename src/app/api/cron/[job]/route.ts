import { NextResponse } from "next/server";
import { env, integrationStatus } from "@/lib/env";
import { runGuardrails, secretMatches, syncCampaignLeads, syncInbox } from "@/lib/services/events";
import { runLinkedin } from "@/lib/services/linkedin";
import { stepAllRuns } from "@/lib/leadgen/engine";

export const maxDuration = 60;
export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ job: string }> }) {
  const token = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? null;
  if (!secretMatches(token, env.cronSecret)) return new NextResponse("Unauthorized", { status: 401 });
  const { job } = await params;
  try {
    if (job === "linkedin") return NextResponse.json(await runLinkedin());
    if (job === "leadgen") return NextResponse.json({ stepped: await stepAllRuns() });
    if (job === "guardrails") return NextResponse.json(await runGuardrails());
    if (job === "sync") {
      if (!integrationStatus().instantly) return NextResponse.json({ skipped: "Instantly not connected" });
      await syncInbox();
      return NextResponse.json({ ok: true, updated: await syncCampaignLeads() });
    }
    return new NextResponse("Not found", { status: 404 });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
