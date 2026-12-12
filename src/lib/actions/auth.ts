"use server";

import { redirect } from "next/navigation";
import { supabaseServer } from "../auth";
import { adminClient } from "../db";
import { env, isDemo } from "../env";
import { ensurePublicUrl } from "../core";
import { button, emailShell, mailReady, sendMail } from "../integrations/mailer";
import type { Result } from "./result";

export async function signIn(_: Result | null, form: FormData): Promise<Result> {
  if (isDemo) redirect("/dashboard");
  if (!env.supabaseUrl) return { ok: false, message: "Supabase is not configured on this deployment." };
  const { error } = await (await supabaseServer()).auth.signInWithPassword({
    email: String(form.get("email")),
    password: String(form.get("password")),
  });
  if (error) return { ok: false, message: "Email or password is not correct." };
  // Only same-site paths: "//host" and "/\host" would leave the site.
  const next = String(form.get("next") ?? "");
  redirect(/^\/(?![\/\\])/.test(next) ? next : "/dashboard");
}

export async function signOut() {
  if (!isDemo && env.supabaseUrl) await (await supabaseServer()).auth.signOut();
  redirect("/login");
}

export async function requestReset(_: Result | null, form: FormData): Promise<Result> {
  const email = String(form.get("email"));
  const done = { ok: true, message: "If that address has an account, a reset link is on its way." };
  if (isDemo || !env.supabaseUrl) return done;
  if (!mailReady()) {
    await (await supabaseServer()).auth.resetPasswordForEmail(email);
    return done;
  }
  const { data } = await adminClient().auth.admin.generateLink({ type: "recovery", email });
  if (data?.properties?.hashed_token) {
    await ensurePublicUrl();
    const link = `${env.appUrl}/auth/confirm?token_hash=${data.properties.hashed_token}&type=recovery`;
    await sendMail(email, "Reset your password", emailShell("Reset your password", button(link, "Choose a new password")));
  }
  return done;
}

/** Runs on a button press, so email link scanners cannot use up the one-time token. */
export async function confirmToken(_: Result | null, form: FormData): Promise<Result> {
  const type = String(form.get("type")) === "invite" ? "invite" : "recovery";
  const { error } = await (await supabaseServer()).auth.verifyOtp({ token_hash: String(form.get("token_hash")), type });
  if (error) return { ok: false, message: "This link has expired. Ask for a new one." };
  redirect("/reset-password");
}

export async function setPassword(_: Result | null, form: FormData): Promise<Result> {
  const password = String(form.get("password"));
  if (password.length < 10) return { ok: false, message: "Use at least 10 characters." };
  if (password !== String(form.get("confirm"))) return { ok: false, message: "The passwords do not match." };
  if (isDemo) redirect("/dashboard");
  const { error } = await (await supabaseServer()).auth.updateUser({ password });
  if (error) return { ok: false, message: error.message };
  redirect("/dashboard");
}
