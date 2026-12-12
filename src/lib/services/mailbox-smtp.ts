import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import nodemailer from "nodemailer";
import { db } from "../db";
import { env } from "../env";

/**
 * Instantly only answers mail that belongs to one of its campaigns. A question from someone who
 * found us on their own is answered from the mailbox itself, over SMTP, using the app password
 * the user saved for that mailbox. The password is encrypted and kept apart from the main settings.
 */
const ROW = "mailbox_smtp";
const key = () => createHash("sha256").update(`mailbox-smtp:${env.supabaseServiceKey || env.cronSecret || env.webhookSecret}`).digest();

interface Saved { host: string; port: number; secret: string }

function seal(text: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString("base64")).join(".");
}

function open(secret: string) {
  const [iv, tag, enc] = secret.split(".").map((p) => Buffer.from(p, "base64"));
  const d = createDecipheriv("aes-256-gcm", key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString("utf8");
}

async function load(): Promise<Record<string, Saved>> {
  return ((await db().get("settings", { id: ROW }))?.data ?? {}) as unknown as Record<string, Saved>;
}

async function store(all: Record<string, Saved>) {
  const data = all as never;
  if (await db().get("settings", { id: ROW })) await db().update("settings", { id: ROW }, { data });
  else await db().insert("settings", [{ id: ROW, data }]);
}

const transport = (host: string, port: number, user: string, pass: string) =>
  nodemailer.createTransport({ host, port, secure: port === 465, requireTLS: true, auth: { user, pass }, connectionTimeout: 15_000, socketTimeout: 20_000 });

const clean = (p: string) => p.replace(/\s/g, "");

/** Checks the password against the mail server first, so a wrong one is caught now, not at send time. */
export async function saveMailboxSmtp(email: string, password: string, host = "smtp.gmail.com", port = 465) {
  const user = email.toLowerCase();
  const pass = clean(password);
  try {
    await transport(host, port, user, pass).verify();
  } catch (e) {
    throw new Error(`The mail server refused that password (${(e as Error).message.slice(0, 120)}). For Gmail, use a 16-letter app password.`);
  }
  const all = await load();
  all[user] = { host, port, secret: seal(pass) };
  await store(all);
}

export async function forgetMailboxSmtp(email: string) {
  const all = await load();
  delete all[email.toLowerCase()];
  await store(all);
}

export async function mailboxesWithReplyAccess(): Promise<string[]> {
  const mine = env.smtpUser ? [env.smtpUser.toLowerCase()] : [];
  return [...new Set([...Object.keys(await load()), ...mine])];
}

export async function canSendFromMailbox(email: string) {
  return (await mailboxesWithReplyAccess()).includes(email.toLowerCase());
}

export async function sendFromMailbox(p: { from: string; to: string; subject: string; text: string; html: string }) {
  const from = p.from.toLowerCase();
  const saved = (await load())[from];
  let t;
  if (saved) t = transport(saved.host, saved.port, from, open(saved.secret));
  else if (env.smtpUser.toLowerCase() === from && env.smtpPass) t = transport(env.smtpHost, env.smtpPort, from, env.smtpPass);
  else throw new Error(`To answer this person, save the app password for ${p.from} on the Accounts page (Allow replies).`);
  const info = await t.sendMail({ from: p.from, to: p.to, subject: p.subject, text: p.text, html: p.html });
  return info.messageId as string;
}
