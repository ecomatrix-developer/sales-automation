import "server-only";
import { createHash } from "node:crypto";
import { env, isDemo } from "../env";
import { button, emailShell, esc, mailReady, sendMail } from "../integrations/mailer";
import { fmtDateTime } from "../time";

const seen = new Map<string, number>();
let hour: number[] = [];

/** Where to send the reader for the thing that broke. */
export function linkFor(entity = "", path = "") {
  if (path) return `${env.appUrl}${path.startsWith("/") ? path : `/${path}`}`;
  const page = entity === "lead" ? "/leads" : entity === "campaign" ? "/campaigns" : entity === "account" ? "/accounts" : entity === "provider" ? "/accounts" : "/dashboard";
  return `${env.appUrl}${page}`;
}

export interface ErrorReport {
  /** Short name of what failed, for example "LinkedIn invitation" */
  what: string;
  message: string;
  /** Page or area where it happened */
  where?: string;
  link?: string;
  detail?: string;
}

/**
 * Emails the error address. The same problem is only sent once every 30 minutes and never more than
 * 12 emails an hour, so one broken integration cannot fill the inbox. Never throws.
 */
export async function reportError(r: ErrorReport) {
  try {
    if (isDemo || !mailReady()) return;
    const key = createHash("sha1").update(`${r.what}|${r.message.slice(0, 120)}`).digest("hex");
    const t = Date.now();
    if ((seen.get(key) ?? 0) > t - 30 * 60_000) return;
    hour = hour.filter((x) => x > t - 3600_000);
    if (hour.length >= 12) return;
    seen.set(key, t);
    hour.push(t);

    const link = r.link ?? `${env.appUrl}/dashboard`;
    const row = (k: string, v: string) => `<tr><td style="padding:7px 12px 7px 0;color:#6b7694;font-size:13px;white-space:nowrap;vertical-align:top">${k}</td><td style="padding:7px 0;font-size:14px">${v}</td></tr>`;
    const inner = `
      <p style="margin:0 0 14px;font-size:14px;line-height:1.5">Something in Ecomatrix Outreach did not work. Here is what the app knows:</p>
      <div style="border-left:4px solid #c0392b;background:#fdf1ef;border-radius:6px;padding:12px 14px;margin-bottom:14px;font-size:14px;line-height:1.5"><b>${esc(r.what)}</b><br>${esc(r.message.slice(0, 600))}</div>
      <table style="border-collapse:collapse;width:100%">
        ${r.where ? row("Where", esc(r.where)) : ""}
        ${row("When", esc(fmtDateTime(new Date().toISOString())))}
        ${row("Site", esc(env.appUrl))}
      </table>
      ${r.detail ? `<pre style="white-space:pre-wrap;background:#f5f6fa;border-radius:6px;padding:10px 12px;font-size:12px;color:#44506e;margin:14px 0 0">${esc(r.detail.slice(0, 1200))}</pre>` : ""}
      <div style="margin-top:18px">${button(link, "Open the page")}${button(`${env.appUrl}/dashboard`, "Dashboard", "#6b7694")}</div>
      <p style="margin:16px 0 0;font-size:12px;color:#6b7694">Repeats of the same problem are held back for 30 minutes. The full history is in the Activity log.</p>`;
    await sendMail(env.errorEmail, `Error: ${r.what}`, emailShell("Something broke", inner));
  } catch {
    /* reporting must never cause another failure */
  }
}
