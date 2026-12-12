"use client";

import { Download } from "lucide-react";

/** Downloads a table as a CSV file from the data already on the page. */
export function CsvButton({ name, header, rows }: { name: string; header: string[]; rows: (string | number)[][] }) {
  const download = () => {
    const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const body = [header, ...rows].map((r) => r.map(cell).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([body], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `${name}.csv` });
    a.click();
    URL.revokeObjectURL(url);
  };
  return <button type="button" className="btn-ghost btn-sm" onClick={download}><Download size={13} /> CSV</button>;
}
