// Creates (or resets) a super admin sign-in. Usage:
//   node scripts/create-owner.mjs --env .env.local "Full Name" email@company.com "password"
// Reads SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from the env file. Nothing is stored in the repo.
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const args = process.argv.slice(2);
const envFile = args[0] === "--env" ? (args.shift(), args.shift()) : ".env.local";
const [name, email, password] = args;
if (!name || !email || !password || password.length < 10) {
  console.error('Usage: node scripts/create-owner.mjs [--env .env.local] "Full Name" email "password (10+ characters)"');
  process.exit(1);
}
const env = Object.fromEntries(readFileSync(envFile, "utf8").split(/\r?\n/).filter((l) => l.includes("=") && !l.trim().startsWith("#")).map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, "")]; }));
const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const mail = email.trim().toLowerCase();

let id;
const created = await admin.auth.admin.createUser({ email: mail, password, email_confirm: true, user_metadata: { full_name: name } });
if (created.error) {
  if (!/already|registered|exists/i.test(created.error.message)) { console.error("Could not create:", created.error.message); process.exit(1); }
  const { data } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
  id = data.users.find((u) => u.email?.toLowerCase() === mail)?.id;
  if (!id) { console.error("The account exists but could not be found."); process.exit(1); }
  const upd = await admin.auth.admin.updateUserById(id, { password, email_confirm: true });
  if (upd.error) { console.error("Could not reset the password:", upd.error.message); process.exit(1); }
  console.log("Account existed: password reset.");
} else {
  id = created.data.user.id;
  console.log("Account created.");
}
const { error } = await admin.from("profiles").upsert({ id, email: mail, full_name: name, role: "super_admin", active: true }, { onConflict: "id" });
if (error) { console.error("Profile not saved:", error.message); process.exit(1); }
console.log(`${mail} is now a super admin and can sign in.`);
