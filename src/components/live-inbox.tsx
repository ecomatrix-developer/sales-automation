"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/** While the app is open, checks for new mail every 20 seconds and refreshes the page when a draft appears. */
export function LiveInbox({ pending }: { pending: number }) {
  const router = useRouter();
  const last = useRef(pending);
  useEffect(() => {
    last.current = pending;
  }, [pending]);

  useEffect(() => {
    let stopped = false;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const r = await fetch("/api/inbox/poll", { cache: "no-store" });
        if (!r.ok || stopped) return;
        const { pending: now } = (await r.json()) as { pending: number };
        if (now !== last.current) {
          last.current = now;
          router.refresh();
        }
      } catch {
        /* offline: try again next time */
      }
    };
    const timer = setInterval(check, 20_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [router]);
  return null;
}
