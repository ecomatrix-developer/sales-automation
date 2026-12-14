/** What a search cost. Safe to import in client components. */
import type { LeadRun } from "./types";

/** US dollars per million tokens: [input, output]. Anthropic list prices, December 2026. */
const PRICES: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-opus-4-8": [5, 25],
  "claude-sonnet-5-5": [2, 10],
  "claude-sonnet-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};

export const claudeUsd = (model: string, input: number, output: number) => {
  const [i, o] = PRICES[model] ?? PRICES["claude-opus-5-5"];
  return (input * i + output * o) / 1_000_000;
};

export function runCost(run: Pick<LeadRun, "jobs">) {
  const apify = run.jobs.reduce((n, j) => n + (j.cost_usd ?? 0), 0);
  const claude = run.jobs.reduce((n, j) => n + (j.ai_usd ?? 0), 0);
  return { apify, claude, total: apify + claude };
}

export const money = (usd: number) => (usd > 0 && usd < 0.01 ? "under $0.01" : `$${usd.toFixed(2)}`);
