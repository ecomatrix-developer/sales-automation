import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { env } from "../env";

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const mailReady = () => Boolean(env.smtpUser && env.smtpPass);

let transport: Transporter | null = null;
const smtp = () =>
  (transport ??= nodemailer.createTransport({
    host: env.smtpHost,
    port: env.smtpPort,
    secure: env.smtpPort === 465, // other ports upgrade with STARTTLS
    requireTLS: true,
    auth: { user: env.smtpUser, pass: env.smtpPass },
    connectionTimeout: 15_000,
    socketTimeout: 20_000,
  }));

/** Transactional mail (alerts, approvals, invites). Never used for outreach. */
export async function sendMail(to: string, subject: string, html: string) {
  if (!mailReady()) throw new Error("Alert email is not configured. Set SMTP_USER and SMTP_PASS.");
  await smtp().sendMail({ from: env.mailFrom || `Ecomatrix Outreach <${env.smtpUser}>`, to, subject, html });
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
