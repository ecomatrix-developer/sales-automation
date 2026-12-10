"use client";

import Link from "next/link";
import { useState } from "react";
import { Send, X } from "lucide-react";
import { Spinner, useAction } from "./client";
import { decideByToken } from "@/lib/actions/replies";

export function ApprovePanel({ token, draftId, intent, canSend }: { token: string; draftId: string; intent: "send" | "reject"; canSend: boolean }) {
  const [done, setDone] = useState("");
  const { run, pending } = useAction();
  const decide = (what: "send" | "reject") => run(() => decideByToken(token, what), (r) => setDone(r.message));

  if (done) return <p role="status" className="mt-4 rounded-xl bg-emerald-50 p-3 text-center font-semibold text-emerald-800">{done}</p>;

  return (
    <div className="mt-4 flex flex-wrap gap-2">
      {canSend && <button className={intent === "send" ? "btn-success" : "btn-ghost"} disabled={pending} onClick={() => decide("send")}>{pending ? <Spinner /> : <Send size={14} />} Send this reply</button>}
      <button className={intent === "reject" ? "btn bg-red-600 text-white hover:bg-red-700" : "btn-danger"} disabled={pending} onClick={() => decide("reject")}><X size={14} /> Reject</button>
      <Link className="btn-ghost" href={`/inbox?draft=${draftId}`}>Edit or update with AI</Link>
    </div>
  );
}
