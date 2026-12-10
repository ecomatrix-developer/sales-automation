import "server-only";
import { env } from "../env";

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const mailReady = () => Boolean(env.resendKey && env.mailFrom);

/** Transactional mail (alerts, approvals, invites). Never used for outreach. */
export async function sendMail(to: string, subject: string, html: string) {
  if (!mailReady()) throw new Error("Alert email is not configured. Set RESEND_API_KEY and MAIL_FROM.");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.resendKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.mailFrom, to: [to], subject, html }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Mail provider ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

export function emailShell(title: string, inner: string) {
  return `<div style="background:#eef1f8;padding:28px 12px;font-family:Arial,Helvetica,sans-serif;color:#1c2540">
  <div style="max-width:600px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #dde3f0">
    <div style="padding:18px 24px;border-bottom:3px solid #dfa838"><img src="${env.appUrl}/brand/logo.png" alt="Ecomatrix Engineering" height="34"></div>
    <div style="padding:24px"><h2 style="margin:0 0 14px;color:#334b7f;font-size:18px">${esc(title)}</h2>${inner}</div>
  </div></div>`;
}

export const button = (href: string, label: string, bg = "#334b7f") =>
  `<a href="${href}" style="display:inline-block;margin:6px 8px 0 0;padding:11px 18px;border-radius:8px;background:${bg};color:#fff;text-decoration:none;font-weight:bold;font-size:14px">${esc(label)}</a>`;
