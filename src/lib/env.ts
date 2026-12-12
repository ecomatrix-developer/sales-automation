const v = (name: string) => process.env[name]?.trim() || "";

const configured = (v("APP_URL") || "http://localhost:3001").replace(/\/$/, "");
/** The address the live site was last seen on. Used when APP_URL is missing or still says localhost. */
let learned = "";
export const learnPublicUrl = (url: string) => {
  learned = url.replace(/\/$/, "");
};

export const env = {
  supabaseUrl: v("SUPABASE_URL"),
  supabaseAnonKey: v("SUPABASE_ANON_KEY"),
  supabaseServiceKey: v("SUPABASE_SERVICE_ROLE_KEY"),
  /** Links in emails and redirects. A real https APP_URL wins; otherwise the live address the app has seen. */
  get appUrl() {
    return configured.startsWith("https://") ? configured : learned || configured;
  },
  instantlyKey: v("INSTANTLY_API_KEY"),
  unipileKey: v("UNIPILE_API_KEY"),
  anthropicKey: v("ANTHROPIC_API_KEY"),
  apifyToken: v("APIFY_TOKEN"),
  apolloKey: v("APOLLO_API_KEY"),
  smtpHost: v("SMTP_HOST") || "smtp.gmail.com",
  smtpPort: Number(v("SMTP_PORT")) || 465,
  smtpUser: v("SMTP_USER"),
  // Google shows app passwords in four groups; the spaces are not part of the password.
  smtpPass: v("SMTP_PASS").replace(/^(\w{4}) (\w{4}) (\w{4}) (\w{4})$/, "$1$2$3$4"),
  mailFrom: v("MAIL_FROM"),
  webhookSecret: v("WEBHOOK_SECRET"),
  cronSecret: v("CRON_SECRET"),
  /** Everything that breaks is emailed here, with a link to the place it broke. */
  errorEmail: v("ERROR_EMAIL") || "abeergandhi2@gmail.com",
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
  unipile: Boolean(env.unipileKey),
  anthropic: Boolean(env.anthropicKey),
  apify: Boolean(env.apifyToken),
  apollo: Boolean(env.apolloKey),
  mail: Boolean(env.smtpUser && env.smtpPass),
  webhooks: Boolean(env.webhookSecret),
  cron: Boolean(env.cronSecret),
});
