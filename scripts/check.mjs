// Tests every connection in .env.local without changing or sending anything.
// Usage: npm run check            (add --send to email yourself a test message)
import nodemailer from "nodemailer";

const v = (n) => process.env[n]?.trim() || "";
let failed = 0;
const ok = (name, detail = "") => console.log(`  OK    ${name}${detail ? `: ${detail}` : ""}`);
const bad = (name, detail) => { failed++; console.log(`  FIX   ${name}: ${detail}`); };

async function get(url, headers) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(30_000) });
  const text = await res.text();
  if (!res.ok) throw Object.assign(new Error(`${res.status} ${text.slice(0, 160)}`), { status: res.status });
  return JSON.parse(text);
}
async function check(name, vars, run) {
  const missing = vars.filter((n) => !v(n));
  if (missing.length) return bad(name, `add ${missing.join(" and ")} to .env.local`);
  try {
    ok(name, await run());
  } catch (e) {
    bad(name, e.message);
  }
}

await check("Supabase", ["SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"], async () => {
  const base = v("SUPABASE_URL").replace(/\/$/, "");
  const headers = { apikey: v("SUPABASE_SERVICE_ROLE_KEY"), Authorization: `Bearer ${v("SUPABASE_SERVICE_ROLE_KEY")}` };
  await get(`${base}/auth/v1/settings`, { apikey: v("SUPABASE_ANON_KEY") });
  const tables = Object.keys((await get(`${base}/rest/v1/`, headers)).definitions ?? {});
  const needed = ["profiles", "settings", "campaigns", "accounts", "lead_runs", "leads", "enrollments", "prospects", "messages", "drafts", "prompt_versions", "knowledge_docs", "suppression", "activity", "webhook_events"];
  const absent = needed.filter((t) => !tables.includes(t));
  if (absent.length) throw new Error(`run supabase/migrations/0001_init.sql in the SQL editor (${absent.length} tables missing)`);
  const admins = await get(`${base}/rest/v1/profiles?role=eq.super_admin&select=id`, headers);
  if (!admins.length) throw new Error("tables are ready; now create your sign-in with: npm run create-admin");
  return `${needed.length} tables, ${admins.length} super admin`;
});

await check("Instantly", ["INSTANTLY_API_KEY"], async () => {
  const { items } = await get("https://api.instantly.ai/api/v2/accounts?limit=100", { Authorization: `Bearer ${v("INSTANTLY_API_KEY")}` });
  if (!items.length) throw new Error("connect a sending mailbox inside Instantly");
  return `${items.length} mailbox(es)`;
});

await check("Unipile", ["UNIPILE_API_KEY"], async () => {
  try {
    const { data } = await get("https://api.unipile.com/v2/accounts/?provider=linkedin&limit=100", { "X-API-KEY": v("UNIPILE_API_KEY"), accept: "application/json" });
    return data.length ? `${data.length} LinkedIn account(s)` : "connected; no LinkedIn account yet (Accounts page, Connect LinkedIn)";
  } catch (e) {
    if (e.status !== 401) throw e;
    throw new Error("this is not a v2 key. Create a Service Key at dashboardv2.unipile.com and paste it into UNIPILE_API_KEY");
  }
});

await check("Claude", ["ANTHROPIC_API_KEY"], async () => {
  await get("https://api.anthropic.com/v1/models/claude-opus-5-5", { "x-api-key": v("ANTHROPIC_API_KEY"), "anthropic-version": "2023-06-01" });
  return "key accepted";
});

await check("Email (SMTP)", ["SMTP_USER", "SMTP_PASS"], async () => {
  const port = Number(v("SMTP_PORT")) || 465;
  const pass = v("SMTP_PASS").replace(/^(\w{4}) (\w{4}) (\w{4}) (\w{4})$/, "$1$2$3$4");
  const transport = nodemailer.createTransport({ host: v("SMTP_HOST") || "smtp.gmail.com", port, secure: port === 465, requireTLS: true, auth: { user: v("SMTP_USER"), pass }, connectionTimeout: 15_000 });
  await transport.verify();
  if (!process.argv.includes("--send")) return "sign-in accepted";
  await transport.sendMail({ from: v("MAIL_FROM") || v("SMTP_USER"), to: v("SMTP_USER"), subject: "Ecomatrix Outreach test", text: "Alert email works." });
  return "test message sent to your own address";
});

await check("Secrets", ["WEBHOOK_SECRET", "CRON_SECRET"], async () => "set");

console.log(failed ? `\n${failed} item(s) need attention.` : "\nEverything is connected.");
process.exitCode = failed ? 1 : 0;
