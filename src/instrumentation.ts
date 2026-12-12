/**
 * Runs the background jobs while the app is on your own computer. Once deployed,
 * supabase/cron.sql does this instead, so nothing happens here on a public address.
 */
export function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const base = (process.env.APP_URL || "http://localhost:3001").replace(/\/$/, "");
  const secret = process.env.CRON_SECRET?.trim();
  const demo = process.env.DEMO_MODE === "true" || !process.env.SUPABASE_URL;
  if (demo || !secret || !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base)) return;

  const state = globalThis as unknown as { __scheduler?: boolean };
  if (state.__scheduler) return;
  state.__scheduler = true;

  // Same timings as supabase/cron.sql, in minutes.
  const jobs = { leadgen: 1, inbox: 1, linkedin: 5, sync: 5, guardrails: 24 * 60 };
  const busy = new Set<string>();
  const run = async (job: string) => {
    if (busy.has(job)) return;
    busy.add(job);
    try {
      await fetch(`${base}/api/cron/${job}`, { headers: { Authorization: `Bearer ${secret}` }, signal: AbortSignal.timeout(120_000) });
    } catch {
      /* the next tick tries again */
    } finally {
      busy.delete(job);
    }
  };
  for (const [job, minutes] of Object.entries(jobs)) {
    setTimeout(() => run(job), 15_000);
    setInterval(() => run(job), minutes * 60_000);
  }
}

/** Called by Next.js for every error thrown while rendering a page or running a route. */
export async function onRequestError(err: unknown, request: { path: string; method: string }, context: { routeType: string }) {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { reportError, linkFor } = await import("./lib/services/errors");
  const e = err as Error & { digest?: string };
  // Redirects and "not found" are normal control flow, not failures.
  if (/NEXT_REDIRECT|NEXT_NOT_FOUND|NEXT_HTTP_ERROR_FALLBACK/.test(`${e?.message} ${e?.digest}`)) return;
  await reportError({
    what: `Page error on ${request.path.split("?")[0]}`,
    message: e?.message || "Unknown error",
    where: `${request.method} ${request.path} (${context.routeType})`,
    link: linkFor("", request.path.split("?")[0]),
    detail: [e?.digest ? `Error code: ${e.digest}` : "", e?.stack ?? ""].filter(Boolean).join("\n"),
  });
}
