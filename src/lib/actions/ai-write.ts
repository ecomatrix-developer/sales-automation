"use server";

import { run } from "./run";
import { requirePermission } from "../auth";
import { env } from "../env";
import { getSettings, log } from "../core";
import { writeSteps } from "../integrations/ai";

export interface WrittenStep {
  day: number;
  subject: string;
  body: string;
}

/**
 * Drafts copy for a sequence from a plain request. Nothing is saved or sent: the text lands in the editor
 * and only goes live after the person saves and approves it.
 */
export async function aiWrite(input: { channel: "email" | "linkedin"; request: string; roles: string[]; existing?: string[]; days?: number[] }) {
  return run<WrittenStep[]>(async () => {
    const user = await requirePermission("campaigns.manage");
    if (!env.anthropicKey) throw new Error("The AI is not connected. Set ANTHROPIC_API_KEY.");
    const roles = input.roles.slice(0, 8).map((r) => String(r).slice(0, 200));
    if (!roles.length) throw new Error("Nothing to write.");
    const s = await getSettings();
    const steps = await writeSteps({ model: s.ai_model, channel: input.channel, request: String(input.request ?? "").slice(0, 2000), roles, existing: input.existing?.map((t) => String(t).slice(0, 1500)), days: input.days });
    await log(user.name, "sequence.ai_written", "workspace", null, `${input.channel}, ${roles.length} step(s)`);
    return { message: roles.length === 1 ? "Written. Read it and edit anything you like." : `Wrote ${roles.length} steps. Read them and edit anything you like.`, data: steps };
  });
}
