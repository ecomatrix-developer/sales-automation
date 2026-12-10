"use client";

export default function Error({ reset }: { reset: () => void }) {
  return (
    <div className="glass p-8 text-center">
      <h2 className="text-lg font-semibold">This page could not load</h2>
      <p className="mt-1 text-sm text-muted">Check the database and integration settings, then try again.</p>
      <button className="btn-primary mt-4" onClick={reset}>Try again</button>
    </div>
  );
}
