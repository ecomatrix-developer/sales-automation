import { LeadsPage } from "@/components/leads-page";

export const metadata = { title: "Generated leads" };

export default function Page({ searchParams }: { searchParams: Promise<{ channel?: string }> }) {
  return <LeadsPage path="/generated" title="Generated leads" description="Saved from the Lead generator. Review, research, then send to automation." source="generated" searchParams={searchParams} />;
}
