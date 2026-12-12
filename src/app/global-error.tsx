"use client";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100dvh", display: "grid", placeItems: "center", background: "#eef1f8", fontFamily: "Arial, Helvetica, sans-serif", color: "#1c2540", padding: 16 }}>
        <div style={{ maxWidth: 420, width: "100%", background: "#fff", borderRadius: 16, padding: 32, textAlign: "center", border: "1px solid #dde3f0" }}>
          <p style={{ fontSize: 56, fontWeight: 800, margin: 0, color: "#334b7f" }}>500</p>
          <h1 style={{ fontSize: 20, margin: "8px 0" }}>The app hit a serious error</h1>
          <p style={{ fontSize: 14, color: "#6b7694" }}>Try again. If it keeps happening, the team has already been told.</p>
          {error.digest && <p style={{ fontSize: 11, color: "#6b7694" }}>Error reference: {error.digest}</p>}
          <div style={{ display: "flex", gap: 8, justifyContent: "center", marginTop: 20, flexWrap: "wrap" }}>
            <button onClick={reset} style={{ padding: "11px 18px", borderRadius: 8, border: 0, background: "#334b7f", color: "#fff", fontWeight: 700, cursor: "pointer" }}>Try again</button>
            <a href="/" style={{ padding: "11px 18px", borderRadius: 8, border: "1px solid #c9d2e8", color: "#334b7f", fontWeight: 700, textDecoration: "none" }}>Back to home</a>
          </div>
        </div>
      </body>
    </html>
  );
}
