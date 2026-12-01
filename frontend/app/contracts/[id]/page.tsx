import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { ContractWorkspace } from "@/components/copilot/contract-workspace";
import { getContract, getContracts } from "@/lib/data";

export const dynamicParams = false;

export async function generateStaticParams() {
  return (await getContracts()).map((c) => ({ id: c.id }));
}

async function findSummary(id: string) {
  return (await getContracts()).find((c) => c.id === id);
}

export async function generateMetadata({ params }: PageProps<"/contracts/[id]">): Promise<Metadata> {
  const summary = await findSummary((await params).id);
  return summary ? { title: summary.title, description: `${summary.company} · ${summary.contractType}` } : {};
}

export default async function Page({ params }: PageProps<"/contracts/[id]">) {
  const { id } = await params;
  if (!(await findSummary(id))) notFound();
  const contract = await getContract(id);
  return (
    <div className="flex flex-col xl:h-svh">
      <PageHeader
        title="Contract copilot"
        description="Review detected clauses against the source text."
        actions={
          <Button asChild variant="outline" size="sm">
            <Link href="/contracts">
              <ArrowLeft /> All contracts
            </Link>
          </Button>
        }
      />
      <ContractWorkspace contract={contract} />
    </div>
  );
}
