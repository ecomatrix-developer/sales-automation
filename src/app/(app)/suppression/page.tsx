import { RemoveSuppression, SuppressionForm } from "@/components/workspace";
import { Badge, Empty, PageHeader } from "@/components/ui";
import { can, requireUser } from "@/lib/auth";
import { db } from "@/lib/db";

export const metadata = { title: "Do not contact" };

export default async function Page() {
  const user = await requireUser();
  const manage = can(user.role, "settings.manage");
  const rows = user.role === "developer" ? [] : await db().list("suppression", {}, { orderBy: "created_at", desc: true });
  return (
    <>
      <PageHeader title="Do not contact" description="Checked before anything is queued or sent, on both channels. Opt-outs and bounces are added automatically." />
      {manage && <SuppressionForm />}
      <div className="glass overflow-x-auto">
        <table className="table">
          <thead><tr><th>Type</th><th>Value</th><th>Reason</th><th>Added</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td><Badge tone="brand">{r.kind}</Badge></td>
                <td className="font-semibold">{r.value}</td>
                <td>{r.reason}</td>
                <td className="text-muted">{r.created_at.slice(0, 10)}</td>
                <td className="text-right">{manage && <RemoveSuppression id={r.id} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && <Empty title="The list is empty">Add existing clients, partners and competitors before the first campaign.</Empty>}
      </div>
    </>
  );
}
