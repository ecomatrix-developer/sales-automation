import Image from "next/image";
import { ApprovePanel } from "@/components/approve-panel";
import { db } from "@/lib/db";
import { draftByToken } from "@/lib/services/replies";
import { LABELS } from "@/lib/types";

export const metadata = { title: "Approve reply", referrer: "no-referrer", robots: { index: false } };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const HANDLED = {
  sending: "This reply is being sent.",
  sent: "Reply sent.",
  rejected: "Draft rejected. Nothing was sent.",
  superseded: "A newer message arrived and replaced this draft. Open the console to review the new one.",
} as const;

/** Opening this page changes nothing: a decision needs a button press. */
export default async function Page({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ intent?: string }> }) {
  const { token } = await params;
  const intent = (await searchParams).intent === "reject" ? "reject" : "send";
  const draft = await draftByToken(token);
  const open = draft && ["pending", "failed"].includes(draft.status);
  const lead = open ? await db().get("leads", { id: draft.lead_id }) : null;
  const inbound = open ? (await db().list("messages", { lead_id: draft.lead_id, channel: draft.channel, direction: "inbound" }, { orderBy: "created_at", desc: true, limit: 1 }))[0] : null;

  return (
    <main className="grid min-h-screen place-items-center p-4">
      <div className="glass-strong w-full max-w-xl p-6">
        <Image src="/brand/logo.png" alt="Ecomatrix Engineering" width={182} height={34} priority />
        {!open || !lead ? (
          <p role="status" className="mt-6 text-sm text-muted">{draft && !["pending", "failed"].includes(draft.status) ? HANDLED[draft.status as keyof typeof HANDLED] : "This link has expired. Open the console to see the reply."}</p>
        ) : (
          <>
            <h1 className="mt-5 text-xl font-bold">{lead.first_name} {lead.last_name}{lead.company ? `, ${lead.company}` : ""}</h1>
            <p className="text-sm text-muted">{LABELS[draft.label]} · {draft.channel === "email" ? "Email" : "LinkedIn"}</p>
            <h2 className="mt-4 text-xs font-semibold text-muted">Their message</h2>
            <p className="mt-1 max-h-52 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 text-sm whitespace-pre-wrap">{inbound?.body}</p>
            <h2 className="mt-4 text-xs font-semibold text-muted">Drafted reply</h2>
            {draft.subject && draft.channel === "email" && <p className="mt-1 text-sm font-semibold">{draft.subject}</p>}
            <p className="mt-1 max-h-72 overflow-y-auto rounded-xl border border-gold-400/70 bg-gold-100/60 p-3 text-sm whitespace-pre-wrap">{draft.body || "No reply was drafted."}</p>
            {draft.warnings.map((w) => <p key={w} className="mt-2 text-xs font-semibold text-red-700">{w}</p>)}
            <ApprovePanel token={token} draftId={draft.id} intent={intent} canSend={Boolean(draft.body)} />
          </>
        )}
      </div>
    </main>
  );
}
