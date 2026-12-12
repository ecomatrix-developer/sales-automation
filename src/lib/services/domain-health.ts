import "server-only";
import { resolveTxt, resolveCname } from "node:dns/promises";

export interface DomainHealth { domain: string; spf: boolean; dmarc: boolean; dkim: boolean; dmarcPolicy: string; managed: boolean }

const txt = async (name: string) => (await resolveTxt(name).catch(() => [] as string[][])).map((r) => r.join(""));
const SELECTORS = ["google", "selector1", "selector2", "default", "k1", "s1", "dkim"];

/** Checks the three records that decide whether cold email reaches the inbox. */
export async function domainHealth(domain: string): Promise<DomainHealth> {
  if (["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "yahoo.com"].includes(domain))
    return { domain, spf: true, dmarc: true, dkim: true, dmarcPolicy: "", managed: true };
  const [root, dmarc, dkim] = await Promise.all([
    txt(domain),
    txt(`_dmarc.${domain}`),
    Promise.all(SELECTORS.map(async (s) => (await txt(`${s}._domainkey.${domain}`)).some((t) => /v=DKIM1|p=/.test(t)) || (await resolveCname(`${s}._domainkey.${domain}`).catch(() => [])).length > 0)),
  ]);
  const record = dmarc.find((t) => /^v=DMARC1/i.test(t)) ?? "";
  return { domain, spf: root.some((t) => /^v=spf1/i.test(t)), dmarc: Boolean(record), dkim: dkim.some(Boolean), dmarcPolicy: /p=(\w+)/i.exec(record)?.[1] ?? "", managed: false };
}
