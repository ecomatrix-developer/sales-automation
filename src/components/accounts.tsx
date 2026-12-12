"use client";

import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { Link2, Mail, MailPlus, RefreshCw, Webhook } from "lucide-react";
import { ActionButton, Field, Modal, Spinner, ToastContext, useAction } from "./client";
import { Select } from "./select";
import {
  addMailbox, allowMailboxReplies, checkMailboxSignIn, connectLinkedin, disconnectLinkedin, mailboxAction, refreshAccounts,
  registerWebhooks, setMailboxLimit, startMailboxSignIn, toggleAccount, type MailboxForm,
} from "@/lib/actions/accounts";
import type { Account, Channel } from "@/lib/types";

export function AccountActions({ channel, publicUrl }: { channel: Channel; publicUrl: boolean }) {
  const [adding, setAdding] = useState(false);
  const { run, pending } = useAction();
  const close = useCallback(() => setAdding(false), []);
  return (
    <>
      <ActionButton action={() => refreshAccounts(channel)}><RefreshCw size={14} /> Sync accounts</ActionButton>
      {publicUrl && <ActionButton action={registerWebhooks}><Webhook size={14} /> Register webhooks</ActionButton>}
      {channel === "linkedin" ? (
        <button className="btn-gold" disabled={pending} onClick={() => run(() => connectLinkedin(), (r) => r.data && window.location.assign(r.data))}>
          {pending ? <Spinner /> : <Link2 size={14} />} Connect LinkedIn
        </button>
      ) : (
        <button className="btn-gold" onClick={() => setAdding(true)}><MailPlus size={14} /> Add mailbox</button>
      )}
      {adding && <AddMailbox onClose={close} />}
    </>
  );
}

const GOOGLE = { provider_code: 2 as const, imap_host: "imap.gmail.com", imap_port: 993, smtp_host: "smtp.gmail.com", smtp_port: 465 };
const CUSTOM = { provider_code: 1 as const, imap_host: "", imap_port: 993, smtp_host: "", smtp_port: 465 };

function AddMailbox({ onClose }: { onClose: () => void }) {
  const toast = useContext(ToastContext);
  const [form, setForm] = useState<MailboxForm>({ email: "", first_name: "", last_name: "", password: "", daily_limit: 20, ...GOOGLE });
  const [session, setSession] = useState("");
  const { run, pending } = useAction();
  const set = (patch: Partial<MailboxForm>) => setForm((f) => ({ ...f, ...patch }));
  const popup = useRef<Window | null>(null);

  // Ask every few seconds whether the sign-in in the other tab has finished.
  useEffect(() => {
    if (!session) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      const r = await checkMailboxSignIn(session);
      if (stopped) return;
      if (r.ok && r.data === "pending") timer = setTimeout(check, 4000);
      else {
        toast(r.ok, r.message);
        setSession("");
        if (r.ok) onClose();
      }
    };
    timer = setTimeout(check, 4000);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [session, onClose, toast]);

  function signIn(provider: "google" | "microsoft") {
    // The tab must open during the click, or the browser blocks it.
    popup.current = window.open("", "_blank");
    run(() => startMailboxSignIn(provider), (r) => {
      if (!r.data) return;
      if (popup.current) popup.current.location.href = r.data.url;
      else window.location.assign(r.data.url);
      setSession(r.data.session);
    });
  }

  return (
    <Modal title="Add a sending mailbox" onClose={onClose}>
      <p className="mb-2 text-sm text-muted"><b className="text-ink">Easiest: sign in, no password to copy.</b> Use Google for Gmail or Google Workspace addresses (such as your company domain), Microsoft for Outlook or Microsoft 365.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <button type="button" className="btn-ghost justify-center" disabled={pending || !!session} onClick={() => signIn("google")}><Mail size={14} /> Sign in with Google</button>
        <button type="button" className="btn-ghost justify-center" disabled={pending || !!session} onClick={() => signIn("microsoft")}><Mail size={14} /> Sign in with Microsoft</button>
      </div>
      {session && <p className="mt-3 flex items-center gap-2 text-sm text-muted"><Spinner /> Waiting for you to finish signing in on the other tab.</p>}

      <form className="mt-4 space-y-3 border-t border-brand-100 pt-4" onSubmit={(e) => { e.preventDefault(); run(() => addMailbox(form.provider_code === 2 ? { ...form, password: form.password.replace(/\s/g, "") } : form), onClose); }}>
        <p className="text-sm font-semibold">Or connect with an app password</p>
        <Field label="Mail provider">
          <Select className="input" value={form.provider_code} onChange={(e) => set(Number(e.target.value) === 2 ? GOOGLE : CUSTOM)}>
            <option value={2}>Gmail / Google Workspace (app password)</option>
            <option value={1}>Other (IMAP and SMTP)</option>
          </Select>
        </Field>
        {form.provider_code === 2 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-sm text-amber-900">
            <p className="font-semibold">Do not type your normal email password. Google needs a 16-letter app password:</p>
            <ol className="mt-1.5 list-decimal space-y-1 pl-5">
              <li>Turn on <a className="font-semibold underline" href="https://myaccount.google.com/signinoptions/two-step-verification" target="_blank" rel="noreferrer">2-Step Verification</a> for that Google account (needed once).</li>
              <li>Open <a className="font-semibold underline" href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">App passwords</a>, signed in to the same account.</li>
              <li>Type a name such as <b>Instantly</b> and press <b>Create</b>.</li>
              <li>Copy the 16 letters Google shows and paste them in <b>App password</b> below.</li>
            </ol>
            <p className="mt-1.5 text-xs">No App passwords page? On a company (Workspace) account your admin may have turned it off. Use Sign in with Google instead.</p>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="First name"><input className="input" required value={form.first_name} onChange={(e) => set({ first_name: e.target.value })} /></Field>
          <Field label="Last name"><input className="input" required value={form.last_name} onChange={(e) => set({ last_name: e.target.value })} /></Field>
          <Field label="Email address"><input className="input" type="email" required value={form.email} onChange={(e) => set({ email: e.target.value })} /></Field>
          <Field label={form.provider_code === 2 ? "App password" : "Password"} hint={form.provider_code === 2 ? "16 letters from Google, not your login password. Sent to Instantly; an encrypted copy lets this tool answer people who write in." : "If your provider offers app passwords, use one. Sent to Instantly; an encrypted copy lets this tool answer people who write in."}>
            {/* "new-password" stops the browser filling in a saved login password. */}
            <input className="input" type="password" required autoComplete="new-password" value={form.password} onChange={(e) => set({ password: e.target.value })}
              {...(form.provider_code === 2 && { pattern: "\\s*([A-Za-z]\\s*){16}", title: "An app password is 16 letters. Your normal password will not work.", placeholder: "abcd efgh ijkl mnop" })} />
          </Field>
          {form.provider_code === 1 && (
            <>
              <Field label="IMAP server"><input className="input" required value={form.imap_host} onChange={(e) => set({ imap_host: e.target.value })} /></Field>
              <Field label="IMAP port"><input className="input" type="number" required value={form.imap_port} onChange={(e) => set({ imap_port: Number(e.target.value) })} /></Field>
              <Field label="SMTP server"><input className="input" required value={form.smtp_host} onChange={(e) => set({ smtp_host: e.target.value })} /></Field>
              <Field label="SMTP port"><input className="input" type="number" required value={form.smtp_port} onChange={(e) => set({ smtp_port: Number(e.target.value) })} /></Field>
            </>
          )}
          <Field label="Emails per day"><input className="input" type="number" min={1} max={100} value={form.daily_limit} onChange={(e) => set({ daily_limit: Number(e.target.value) })} /></Field>
        </div>
        <button className="btn-primary" disabled={pending}>{pending && <Spinner />} Connect mailbox</button>
      </form>
    </Modal>
  );
}

export function MailboxControls({ account, warming, limit, canReply }: { account: Account; warming: boolean; limit: number | null; canReply: boolean }) {
  const [value, setValue] = useState(limit ?? 20);
  const [setup, setSetup] = useState(false);
  const { run, pending } = useAction();
  return (
    <div className="space-y-2">
      <form className="flex items-center gap-2 text-sm" onSubmit={(e) => { e.preventDefault(); run(() => setMailboxLimit(account.id, value)); }}>
        <label htmlFor={`limit-${account.id}`}>Emails per day</label>
        <input id={`limit-${account.id}`} className="input !w-20" type="number" min={1} max={100} value={value} onChange={(e) => setValue(Number(e.target.value))} />
        <button className="btn btn-sm text-brand-700" disabled={pending || value === limit}>Save</button>
      </form>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>Answering people who write in: <b className={canReply ? "text-emerald-700" : "text-amber-700"}>{canReply ? "ready" : "not set up"}</b></span>
        <button type="button" className="btn-ghost btn-sm" onClick={() => setSetup(true)}>{canReply ? "Change app password" : "Set up replies"}</button>
      </div>
      {setup && <ReplySetup account={account} onClose={() => setSetup(false)} />}
      <div className="flex flex-wrap gap-2">
        <ActionButton className="btn-ghost btn-sm" action={() => mailboxAction(account.id, warming ? "warmupOff" : "warmupOn")}>{warming ? "Stop warmup" : "Start warmup"}</ActionButton>
        <ActionButton className="btn-ghost btn-sm" action={() => mailboxAction(account.id, account.status === "paused" ? "resume" : "pause")}>{account.status === "paused" ? "Resume" : "Pause"}</ActionButton>
        <ActionButton className="btn btn-sm text-red-600" confirm={`Remove ${account.external_id} from Instantly?`} action={() => mailboxAction(account.id, "remove")}>Remove</ActionButton>
      </div>
    </div>
  );
}

const REPLY_SERVERS = {
  google: { host: "smtp.gmail.com", port: 465 },
  microsoft: { host: "smtp.office365.com", port: 587 },
  other: { host: "", port: 465 },
};

/** Instantly can only answer its own campaigns, so everyone else is answered from the mailbox itself. */
function ReplySetup({ account, onClose }: { account: Account; onClose: () => void }) {
  const [kind, setKind] = useState<keyof typeof REPLY_SERVERS>(/@(outlook|hotmail|live)\./i.test(account.external_id) ? "microsoft" : "google");
  const [server, setServer] = useState(REPLY_SERVERS[kind]);
  const [pass, setPass] = useState("");
  const { run, pending } = useAction();
  const pick = (k: keyof typeof REPLY_SERVERS) => { setKind(k); setServer(REPLY_SERVERS[k]); };
  return (
    <Modal title={`Let ${account.external_id} answer people who write in`} onClose={onClose}>
      <p className="text-sm text-muted">Campaign replies go through Instantly. When someone emails this address on their own, Instantly cannot answer, so this tool answers from the mailbox itself. It needs an <b className="text-ink">app password</b> for that. This works even if the mailbox was connected with Sign in with Google or Microsoft.</p>
      <Field label="Mail provider">
        <Select className="input" value={kind} onChange={(e) => pick(e.target.value as keyof typeof REPLY_SERVERS)}>
          <option value="google">Gmail / Google Workspace</option>
          <option value="microsoft">Outlook / Microsoft 365</option>
          <option value="other">Other (SMTP)</option>
        </Select>
      </Field>
      {kind === "google" && (
        <ol className="mt-3 list-decimal space-y-1 rounded-xl border border-amber-200 bg-amber-50/80 p-3 pl-8 text-sm text-amber-900">
          <li>Sign in to <b>{account.external_id}</b> in your browser, then turn on <a className="font-semibold underline" href="https://myaccount.google.com/signinoptions/two-step-verification" target="_blank" rel="noreferrer">2-Step Verification</a> (once).</li>
          <li>Open <a className="font-semibold underline" href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">App passwords</a> on that same account.</li>
          <li>Type a name such as <b>Outreach replies</b> and press <b>Create</b>.</li>
          <li>Copy the 16 letters Google shows and paste them below.</li>
          <li className="list-none text-xs">No App passwords page? On a company account your admin has turned it off. Ask them to allow it, or answer those emails by hand in Instantly.</li>
        </ol>
      )}
      {kind === "microsoft" && (
        <ol className="mt-3 list-decimal space-y-1 rounded-xl border border-amber-200 bg-amber-50/80 p-3 pl-8 text-sm text-amber-900">
          <li>Open <a className="font-semibold underline" href="https://account.microsoft.com/security" target="_blank" rel="noreferrer">Security settings</a> on that account and turn on two-step verification.</li>
          <li>Create an <b>app password</b> there and paste it below.</li>
          <li className="list-none text-xs">Microsoft 365 work accounts may need your admin to allow SMTP sign-in.</li>
        </ol>
      )}
      <form className="mt-3 space-y-3" onSubmit={(e) => { e.preventDefault(); run(() => allowMailboxReplies(account.id, pass, server.host, server.port), onClose); }}>
        <Field label="App password" hint="Checked with the mail server before saving. Stored encrypted, and used only when you press Send on a reply.">
          <input className="input" type="password" required autoComplete="new-password" value={pass} onChange={(e) => setPass(e.target.value)} placeholder="abcd efgh ijkl mnop" />
        </Field>
        {kind === "other" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="SMTP server"><input className="input" required value={server.host} onChange={(e) => setServer({ ...server, host: e.target.value })} /></Field>
            <Field label="SMTP port"><input className="input" type="number" required value={server.port} onChange={(e) => setServer({ ...server, port: Number(e.target.value) })} /></Field>
          </div>
        )}
        <button className="btn-primary" disabled={pending || !pass.trim()}>{pending && <Spinner />} Save and check</button>
      </form>
    </Modal>
  );
}

export function LinkedinControls({ account }: { account: Account }) {
  const { run, pending } = useAction();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="mr-auto flex items-center gap-2 text-sm">
        <input type="checkbox" checked={account.enabled} disabled={pending} onChange={(e) => run(() => toggleAccount(account.id, e.target.checked))} /> Use for sending
      </label>
      <button className="btn-ghost btn-sm" disabled={pending} onClick={() => run(() => connectLinkedin(account.id), (r) => r.data && window.location.assign(r.data))}>Reconnect</button>
      <ActionButton className="btn btn-sm text-red-600" confirm={`Disconnect ${account.name} from this tool?`} action={() => disconnectLinkedin(account.id)}>Disconnect</ActionButton>
    </div>
  );
}
