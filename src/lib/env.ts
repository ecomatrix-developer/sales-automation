const v = (name: string) => process.env[name]?.trim() || "";

export const env = {
  supabaseUrl: v("NEXT_PUBLIC_SUPABASE_URL"),
  supabaseAnonKey: v("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
  supabaseServiceKey: v("SUPABASE_SERVICE_ROLE_KEY"),
  appUrl: (v("NEXT_PUBLIC_APP_URL") || "http://localhost:3000").replace(/\/$/, ""),
  instantlyKey: v("INSTANTLY_API_KEY"),
  unipileDsn: v("UNIPILE_DSN").replace(/^https?:\/\//, "").replace(/\/$/, ""),
  unipileKey: v("UNIPILE_API_KEY"),
  anthropicKey: v("ANTHROPIC_API_KEY"),
  apifyToken: v("APIFY_TOKEN"),
  apolloKey: v("APOLLO_API_KEY"),
  resendKey: v("RESEND_API_KEY"),
  mailFrom: v("MAIL_FROM"),
  webhookSecret: v("WEBHOOK_SECRET"),
  cronSecret: v("CRON_SECRET"),
};

/**
 * Demo mode: in-memory sample data, no login, no external calls.
 * Automatic in local dev without Supabase; in production it must be opted into.
 */
export const isDemo =
  v("DEMO_MODE") === "true" || (!env.supabaseUrl && process.env.NODE_ENV !== "production");

export const integrationStatus = () => ({
  supabase: Boolean(env.supabaseUrl && env.supabaseServiceKey && env.supabaseAnonKey),
  instantly: Boolean(env.instantlyKey),
  unipile: Boolean(env.unipileDsn && env.unipileKey),
  anthropic: Boolean(env.anthropicKey),
  apify: Boolean(env.apifyToken),
  apollo: Boolean(env.apolloKey),
  mail: Boolean(env.resendKey && env.mailFrom),
  webhooks: Boolean(env.webhookSecret),
  cron: Boolean(env.cronSecret),
});
