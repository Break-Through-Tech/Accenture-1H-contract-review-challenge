import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { ContractList } from "@/components/copilot/contract-list";
import { getContracts } from "@/lib/data";

export const metadata: Metadata = { title: "Contracts" };

export default async function Page() {
  const contracts = await getContracts();
  return (
    <>
      <PageHeader
        title="Contracts"
        description={`${contracts.length} CUAD validation contracts with provisional heuristic triage — not human-reviewed, not legal advice.`}
      />
      <ContractList contracts={contracts} />
    </>
  );
}
