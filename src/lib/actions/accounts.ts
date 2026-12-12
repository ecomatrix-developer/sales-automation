"use server";

import { run } from "./run";
import { requirePermission } from "../auth";
import { db } from "../db";
import { env, integrationStatus, isDemo } from "../env";
import { ensurePublicUrl, log } from "../core";
import { instantly, type NewMailbox } from "../integrations/instantly";
import { unipile, UnipileError } from "../integrations/unipile";
import { saveAccount, syncAccounts } from "../services/accounts";
import { forgetMailboxSmtp, saveMailboxSmtp } from "../services/mailbox-smtp";
import type { Account, Channel } from "../types";

const live = async () => {
  const user = await requirePermission("integrations.manage");
  if (isDemo) throw new Error("Demo mode uses sample accounts. Connect Supabase to manage real ones.");
  return user;
};

const account = async (id: string): Promise<Account> => {
  const a = await db().get("accounts", { id });
  if (!a) throw new Error("Account not found.");
  return a;
};

export async function refreshAccounts(channel: Channel) {
  return run(async () => {
    await live();
    return `${await syncAccounts(channel)} account(s) synced.`;
  });
}

export async function toggleAccount(id: string, enabled: boolean) {
  return run(async () => {
    await requirePermission("integrations.manage");
    await db().update("accounts", { id }, { enabled });
    return enabled ? "Account enabled." : "Account disabled.";
  });
}

/* ---------------------------------------------------------------- LinkedIn */

export async function connectLinkedin(accountId?: string) {
  return run<string>(async () => {
    await live();
    await ensurePublicUrl();
    const existing = accountId ? (await account(accountId)).external_id : undefined;
    const { link } = await unipile.authLink({ redirectUri: `${env.appUrl}/api/unipile/callback`, accountId: existing });
    return { message: "Opening the secure LinkedIn sign-in page.", data: link };
  });
}

export async function disconnectLinkedin(id: string) {
  return run(async () => {
    const user = await live();
    const a = await account(id);
    try {
      await unipile.deleteAccount(a.external_id);
    } catch (e) {
      if (!(e instanceof UnipileError && e.status === 404)) throw e; // already gone
    }
    await db().remove("accounts", { id });
    await log(user.name, "account.disconnected", "account", a.external_id, a.name);
    return "LinkedIn account disconnected.";
  });
}

/* ------------------------------------------------------------------- Email */

/** Google / Microsoft sign-in, handled by Instantly. The browser polls checkMailboxSignIn. */
export async function startMailboxSignIn(provider: "google" | "microsoft") {
  return run<{ url: string; session: string }>(async () => {
    await live();
    const s = await instantly.startOauth(provider);
    return { message: "Finish signing in on the page that opened.", data: { url: s.auth_url, session: s.session_id } };
  });
}

export async function checkMailboxSignIn(session: string) {
  return run<"pending" | "done">(async () => {
    const user = await live();
    const s = await instantly.oauthStatus(session);
    if (s.status === "pending") return { message: "Waiting for sign-in.", data: "pending" as const };
    if (s.status !== "success") throw new Error(s.error_description || "The sign-in expired or was refused. Try again.");
    await syncAccounts("email");
    await log(user.name, "account.connected", "account", null, s.email ?? "mailbox");
    return { message: `${s.email ?? "Mailbox"} connected.`, data: "done" as const };
  });
}

export type MailboxForm = Pick<NewMailbox, "email" | "first_name" | "last_name" | "provider_code" | "imap_host" | "imap_port" | "smtp_host" | "smtp_port" | "daily_limit"> & { password: string };

/** The password goes to Instantly, and an encrypted copy is kept to answer people who write in on their own. */
export async function addMailbox({ password, ...input }: MailboxForm) {
  return run(async () => {
    const user = await live();
    const email = input.email.trim().toLowerCase();
    if (!email || !password || !input.imap_host || !input.smtp_host) throw new Error("Fill in the address, password and servers.");
    const secret = password.replace(/^(\w{4}) (\w{4}) (\w{4}) (\w{4})$/, "$1$2$3$4");
    await instantly.addAccount({ ...input, email, imap_username: email, imap_password: secret, smtp_username: email, smtp_password: secret });
    await saveAccount("email", email, `${input.first_name} ${input.last_name}`.trim(), "ok");
    // Kept (encrypted) so people who write to this mailbox on their own can be answered from it.
    await saveMailboxSmtp(email, secret, input.smtp_host, input.smtp_port).catch(() => undefined);
    await log(user.name, "account.connected", "account", null, email);
    return `${email} connected. Turn warmup on and let it run before sending.`;
  });
}

export async function mailboxAction(id: string, action: "pause" | "resume" | "warmupOn" | "warmupOff" | "remove") {
  return run(async () => {
    const user = await live();
    const a = await account(id);
    if (action === "pause" || action === "resume") {
      await instantly.accountAction(a.external_id, action);
      await db().update("accounts", { id }, { status: action === "pause" ? "paused" : "ok" });
    } else if (action === "remove") {
      await instantly.removeAccount(a.external_id);
      await forgetMailboxSmtp(a.external_id);
      await db().remove("accounts", { id });
    } else await instantly.warmup(a.external_id, action === "warmupOn");
    await log(user.name, `mailbox.${action}`, "account", id, a.external_id);
    return { pause: "Mailbox paused.", resume: "Mailbox resumed.", warmupOn: "Warmup is starting.", warmupOff: "Warmup is stopping.", remove: "Mailbox removed from Instantly." }[action];
  });
}

export async function allowMailboxReplies(id: string, password: string, host = "smtp.gmail.com", port = 465) {
  return run(async () => {
    const user = await live();
    const a = await account(id);
    if (!password.trim()) throw new Error("Paste the app password.");
    if (!host.trim() || !(port > 0)) throw new Error("Enter the mail server and port.");
    await saveMailboxSmtp(a.external_id, password, host.trim(), Math.round(port));
    await log(user.name, "mailbox.replies_allowed", "account", id, a.external_id);
    return "Done. Replies to people who write in on their own will now send from this mailbox.";
  });
}

export async function setMailboxLimit(id: string, limit: number) {
  return run(async () => {
    await live();
    if (!(limit >= 1 && limit <= 100)) throw new Error("Choose between 1 and 100 emails a day.");
    await instantly.updateAccount((await account(id)).external_id, { daily_limit: Math.round(limit) });
    return "Daily limit saved.";
  });
}

/* ---------------------------------------------------------------- Webhooks */

/** Only useful once the app has a public address. Safe to press more than once. */
export async function registerWebhooks() {
  return run(async () => {
    const user = await live();
    await ensurePublicUrl();
    if (!env.appUrl.startsWith("https://")) throw new Error("Webhooks need a public https address.");
    const done: string[] = [];
    let note = "";
    const status = integrationStatus();
    if (status.unipile) {
      const url = `${env.appUrl}/api/webhooks/unipile`;
      const hook = ((await unipile.listWebhooks()).data ?? []).find((h) => h.url === url) ?? (await unipile.createWebhook(url));
      // Kept apart from the main settings row, which is sent to the browser.
      const data = { secret: hook.secret } as never;
      if (await db().get("settings", { id: "unipile_webhook" })) await db().update("settings", { id: "unipile_webhook" }, { data });
      else await db().insert("settings", [{ id: "unipile_webhook", data }]);
      done.push("LinkedIn");
    }
    if (status.instantly) {
      if (!env.webhookSecret) throw new Error("Set WEBHOOK_SECRET first.");
      try {
        await instantly.createWebhook(`${env.appUrl}/api/webhooks/instantly`, env.webhookSecret);
        done.push("email");
      } catch (e) {
        // Instantly webhooks need Hypergrowth; the 10-minute sync covers Growth.
        note = ` Instantly did not accept a webhook (${(e as Error).message.slice(0, 80)}). The scheduled sync keeps email status up to date instead.`;
      }
    }
    await log(user.name, "webhooks.registered", "workspace", null, done.join(", "));
    return (done.length ? `Webhooks registered for ${done.join(" and ")}.` : "No webhooks registered.") + note;
  });
}
