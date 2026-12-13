import { NextResponse } from "next/server";
import { can, currentUser } from "@/lib/auth";
import { ensurePublicUrl, log } from "@/lib/core";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { unipile } from "@/lib/integrations/unipile";
import { linkedinStatus, saveAccount } from "@/lib/services/accounts";

/** Where Unipile sends the browser after the hosted LinkedIn sign-in. */
export async function GET(request: Request) {
  await ensurePublicUrl();
  const back = (params: string) => NextResponse.redirect(`${env.appUrl}/accounts?channel=linkedin&${params}`);
  const user = await currentUser();
  if (!user || !can(user, "integrations.manage")) return NextResponse.redirect(`${env.appUrl}/login`);

  const query = new URL(request.url).searchParams;
  const failed = query.get("error_type");
  if (failed) return back(`error=${encodeURIComponent(failed)}`);
  const id = query.get("account_id");
  if (!id) return back("error=missing_account");
  try {
    // Ask Unipile rather than trusting the address bar: the account must belong to our key.
    const account = await unipile.getAccount(id);
    if (account.provider !== "linkedin") return back("error=not_linkedin");
    await saveAccount("linkedin", account.id, account.name ?? "", linkedinStatus(account));
    // A fresh sign-in ends any rest period left over from the failure.
    if (linkedinStatus(account) === "ok") await db().update("accounts", { channel: "linkedin", external_id: account.id }, { next_send_after: null });
    await log(user.name, "account.connected", "account", account.id, account.name ?? "");
    return back("connected=1");
  } catch (e) {
    await log("system", "account.connect_failed", "account", id, (e as Error).message);
    return back("error=lookup_failed");
  }
}
