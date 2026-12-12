"use client";
import { ErrorScreen } from "@/components/error-screen";

export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorScreen code="500" title="Something went wrong" message="The page could not be shown. Try again; if it keeps happening, the team has already been told." digest={error.digest} onRetry={reset} />;
}
