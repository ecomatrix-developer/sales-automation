import { NextResponse } from "next/server";
import writeXlsxFile from "write-excel-file/node";
import { can, currentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { log } from "@/lib/core";
import { visibleLeads } from "@/lib/queries";

const COLUMNS = ["first_name", "last_name", "email", "email_status", "title", "company", "website", "linkedin_url", "city", "country", "sector", "score", "best_campaign", "hook", "source", "created_at"] as const;
const PROSPECT_COLUMNS = ["kind", "first_name", "last_name", "title", "company", "website", "email", "email_status", "email_source", "linkedin_url", "company_linkedin_url", "phone", "city", "country", "industry", "employees", "score", "tier", "service", "reason", "hook", "signal", "signal_url", "source", "status"] as const;

/** Stops spreadsheet formula injection from imported data. */
const safe = (v: unknown) => {
  const s = v == null ? "" : String(v);
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
};

export async function GET(request: Request) {
  const user = await currentUser();
  if (!user || !can(user.role, "leads.bulk")) return new NextResponse("Forbidden", { status: 403 });
  const q = new URL(request.url).searchParams;
  const format = q.get("format") === "xlsx" ? "xlsx" : "csv";
  const runId = q.get("run");

  let rows: Record<string, unknown>[];
  let columns: readonly string[] = COLUMNS;
  if (runId) {
    const ids = q.get("ids")?.split(",");
    rows = (await db().list("prospects", { run_id: runId }, { orderBy: "created_at" }))
      .filter((p) => !ids || ids.includes(p.id))
      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1)) as unknown as Record<string, unknown>[];
    columns = PROSPECT_COLUMNS;
  } else {
    const source = q.get("source");
    const ids = q.get("ids")?.split(",");
    rows = (await visibleLeads(user)).filter((l) => (!source || l.source === source) && (!ids || ids.includes(l.id))) as unknown as Record<string, unknown>[];
  }
  await log(user.name, "leads.exported", "leads", null, `${rows.length} rows as ${format}`);
  const name = `ecomatrix-leads-${new Date().toISOString().slice(0, 10)}.${format}`;

  if (format === "xlsx") {
    const data = [
      columns.map((c) => ({ value: c, fontWeight: "bold" as const })),
      ...rows.map((r) => columns.map((c) => ({ type: String, value: safe(r[c]) }))),
    ];
    const buffer = await writeXlsxFile(data).toBuffer();
    return new NextResponse(new Uint8Array(buffer), {
      headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${name}"` },
    });
  }
  const cell = (v: unknown) => `"${safe(v).replace(/"/g, '""')}"`;
  const csv = [columns.join(","), ...rows.map((r) => columns.map((c) => cell(r[c])).join(","))].join("\r\n");
  return new NextResponse("﻿" + csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` } });
}
