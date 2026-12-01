import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { buildDashboard } from "@/components/dashboard/aggregate";
import { ClauseTotalChart, ContractTypeChart, LevelDistributionChart, SignalStatusChart } from "@/components/dashboard/charts";
import { HowToRead } from "@/components/dashboard/how-to-read";
import { KpiCards } from "@/components/dashboard/kpi-cards";
import { ReviewQueue } from "@/components/dashboard/review-queue";
import { getContract, getContracts, getMetrics } from "@/lib/data";

export default async function Page() {
  const [contracts, metrics] = await Promise.all([getContracts(), getMetrics()]);
  const details = await Promise.all(contracts.map((c) => getContract(c.id)));
  const data = buildDashboard(contracts, details);
  const { split, pipelineVersion } = metrics.riskRun;

  return (
    <>
      <PageHeader
        title="Triage dashboard"
        description="Which contracts to review first, ranked by a provisional four-signal risk heuristic."
        actions={
          <Badge variant="outline" className="capitalize">
            {split} · {data.kpis.contracts} contracts
          </Badge>
        }
      />
      <div className="mx-auto w-full max-w-[1440px] space-y-6 px-4 py-6 sm:px-6">
        <KpiCards kpis={data.kpis} split={split} pipelineVersion={pipelineVersion} />
        <HowToRead />
        <ReviewQueue rows={data.rows} />
        <section aria-labelledby="charts-heading" className="space-y-3">
          <h2 id="charts-heading" className="text-base font-semibold tracking-tight">
            Distribution
          </h2>
          <div className="grid gap-4 lg:grid-cols-2">
            <LevelDistributionChart data={data.levelDistribution} />
            <ClauseTotalChart data={data.totalDistribution} />
            <SignalStatusChart data={data.signalStatus} labels={data.statusLabels} />
            <ContractTypeChart data={data.contractTypes} other={data.otherTypes} />
          </div>
        </section>
      </div>
    </>
  );
}
