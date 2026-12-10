"use server";

import { run } from "./run";
import { can, requirePermission, requireUser } from "../auth";
import { db } from "../db";
import { getSettings } from "../core";
import { isDemo } from "../env";
import { draftByToken, ingestInbound, rejectDraft, rewriteDraft, saveDraft, sendDraft } from "../services/replies";
import { scopeLeads } from "../queries";

async function allowed(draftId: string, sending: boolean) {
  const user = await requireUser();
  const draft = await db().get("drafts", { id: draftId });
  if (!draft) throw new Error("Draft not found.");
  const lead = await db().get("leads", { id: draft.lead_id });
  if (!lead || !scopeLeads(user, [lead]).length || !can(user.role, "replies.draft")) throw new Error("Your role does not allow this action.");
  if (sending && !can(user.role, "replies.send") && !(await getSettings()).managers_can_approve)
    throw new Error("Only a super admin can send replies. Save your edit and ask for approval.");
  return user;
}

export async function saveDraftAction(id: string, body: string, subject: string) {
  return run(async () => {
    const user = await allowed(id, false);
    await saveDraft(id, body, subject, user.name);
    return "Draft saved.";
  });
}

export async function rewriteDraftAction(id: string, instruction: string, body: string) {
  return run<string>(async () => {
    const user = await allowed(id, false);
    if (!instruction.trim()) throw new Error("Tell the AI what to change.");
    await rewriteDraft(id, instruction.slice(0, 1000), body, user.name);
    return { message: "Rewritten. Review it before sending.", data: (await db().get("drafts", { id }))?.body };
  });
}

/** Saves what is on screen, then sends exactly that. */
export async function sendDraftAction(id: string, body: string, subject: string) {
  return run(async () => {
    const user = await allowed(id, true);
    await saveDraft(id, body, subject, user.name);
    await sendDraft(id, user.name);
    return isDemo ? "Marked as sent (demo mode, nothing left the app)." : "Reply sent.";
  });
}

export async function rejectDraftAction(id: string) {
  return run(async () => {
    const user = await allowed(id, false);
    await rejectDraft(id, user.name);
    return "Draft rejected. Nothing was sent.";
  });
}

/** From the approval email. The single-use link token is the authorisation. */
export async function decideByToken(token: string, intent: "send" | "reject") {
  return run(async () => {
    const draft = await draftByToken(token);
    if (!draft) throw new Error("This link has expired or was already used.");
    const by = `${(await getSettings()).owner_name} (email link)`;
    if (intent === "send") await sendDraft(draft.id, by);
    else await rejectDraft(draft.id, by);
    return intent === "send" ? "Reply sent." : "Draft rejected. Nothing was sent.";
  });
}

export async function simulateReply(leadId: string, channel: "email" | "linkedin", text: string) {
  return run(async () => {
    await requirePermission("settings.manage");
    if (!isDemo) throw new Error("Only available in demo mode.");
    const lead = await db().get("leads", { id: leadId });
    if (!lead) throw new Error("Lead not found.");
    await ingestInbound({
      channel, externalId: crypto.randomUUID(), text, subject: channel === "email" ? "Re: quick question" : "",
      email: channel === "email" ? lead.email ?? undefined : undefined, providerId: lead.provider_id ?? undefined,
      publicIdentifier: lead.public_identifier, threadRef: `demo-${lead.id}`,
    });
    return "Reply received. Check the approval queue.";
  });
}
