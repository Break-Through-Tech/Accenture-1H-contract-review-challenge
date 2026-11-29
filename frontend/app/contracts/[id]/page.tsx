import { PageHeader } from "@/components/page-header";
import { getContract, getContracts } from "@/lib/data";

export async function generateStaticParams() {
  return (await getContracts()).map((c) => ({ id: c.id }));
}

export default async function Page({ params }: PageProps<"/contracts/[id]">) {
  const { id } = await params;
  const contract = await getContract(id);
  return <PageHeader title={contract.company} description={contract.contractType} />;
}
