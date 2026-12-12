"use client";
import { ErrorScreen } from "@/components/error-screen";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorScreen bare code="500" title="This page could not load" message="Something failed while loading this page. Try again, or open another page from the menu." digest={error.digest} onRetry={reset} />;
}
