import { redirect } from "next/navigation";
import { Assistant } from "@/components/assistant";
import { Sidebar } from "@/components/sidebar";
import { TourProvider } from "@/components/tour";
import { currentUser } from "@/lib/auth";
import { ensureSeed, getSettings } from "@/lib/core";
import { db } from "@/lib/db";
import { isDemo } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login?error=access");
  await ensureSeed();
  const [settings, drafts] = await Promise.all([getSettings(), db().list("drafts", { status: ["pending", "failed"] })]);
  return (
    <TourProvider>
    <div className="lg:flex">
      <Sidebar user={user} pending={drafts.length} paused={settings.sending_paused} />
      <main className="min-w-0 flex-1 px-4 pt-5 pb-24 sm:px-6 lg:px-8 lg:pt-7">
        {isDemo && (
          <p className="mb-4 rounded-xl border border-gold-400/70 bg-gold-100/70 px-4 py-2 text-sm text-gold-700">
            <b>Demo mode.</b> Sample data held in memory. No emails or LinkedIn messages are sent. Add the Supabase keys to go live.
          </p>
        )}
        <div data-tour="page">{children}</div>
      </main>
    </div>
    <Assistant />
    </TourProvider>
  );
}
