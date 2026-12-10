// Creates the first super admin.
// Usage: node --env-file=.env.local scripts/create-admin.mjs you@company.com "Your Name" "a-long-password"
import { createClient } from "@supabase/supabase-js";

const [email, name, password] = process.argv.slice(2);
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!email || !name || !password || password.length < 10 || !url || !key) {
  console.error('Usage: node --env-file=.env.local scripts/create-admin.mjs email "Full Name" "password (10+ chars)"');
  process.exit(1);
}
const supabase = createClient(url, key, { auth: { persistSession: false } });
const { data, error } = await supabase.auth.admin.createUser({ email, password, email_confirm: true });
if (error) throw error;
const { error: pe } = await supabase.from("profiles").insert({ id: data.user.id, email, full_name: name, role: "super_admin" });
if (pe) throw pe;
console.log(`Super admin created: ${email}`);
