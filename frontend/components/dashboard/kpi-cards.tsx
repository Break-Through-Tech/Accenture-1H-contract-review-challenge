import type { ReactNode } from "react";
import { AlertCircle, FileStack, Gauge, ListChecks, Quote } from "lucide-react";
import { cn } from "@/lib/utils";
import { LEVEL_STYLES } from "@/lib/labels";
import type { Kpis } from "./aggregate";

const fmt = new Intl.NumberFormat("en-US");
const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "—");

function Kpi({
  label,
  value,
  sub,
  icon,
  accent,
}: {
  label: string;
  value: ReactNode;
  sub: ReactNode;
  icon: ReactNode;
  accent?: string;
}) {
  return (
    <div className="relative flex flex-col gap-3 overflow-hidden rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      {accent && <span aria-hidden className={cn("absolute inset-x-0 top-0 h-0.5", accent)} />}
      <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
        <span>{label}</span>
        <span className="text-muted-foreground/70 [&_svg]:size-4">{icon}</span>
      </div>
      <div className="text-2xl font-semibold tracking-tight tabular-nums">{value}</div>
      <div className="text-xs leading-snug text-muted-foreground">{sub}</div>
    </div>
  );
}

export function KpiCards({ kpis, split, pipelineVersion }: { kpis: Kpis; split: string; pipelineVersion: string }) {
  const { levels } = kpis;
  return (
    <section aria-labelledby="kpi-heading" className="space-y-2">
      <h2 id="kpi-heading" className="sr-only">
        Queue summary
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <Kpi
          label="Contracts in queue"
          icon={<FileStack />}
          value={fmt.format(kpis.contracts)}
          sub={
            <>
              {fmt.format(kpis.findings)} clause findings to triage
            </>
          }
        />
        <Kpi
          label="Medium"
          icon={<Gauge />}
          accent={LEVEL_STYLES.Medium.dot}
          value={
            <span className="flex items-baseline gap-2">
              {fmt.format(levels.Medium)}
              <span className="text-sm font-normal text-muted-foreground">{pct(levels.Medium, kpis.contracts)}</span>
            </span>
          }
          sub={
            <>
              Score 3–5 · {fmt.format(levels.High)} High · {fmt.format(levels.Low)} Low
            </>
          }
        />
        <Kpi
          label="Review Required"
          icon={<AlertCircle />}
          accent={LEVEL_STYLES["Review Required"].dot}
          value={
            <span className="flex items-baseline gap-2">
              {fmt.format(levels["Review Required"])}
              <span className="text-sm font-normal text-muted-foreground">
                {pct(levels["Review Required"], kpis.contracts)}
              </span>
            </span>
          }
          sub="No findings eligible for scoring; rubric deferred to a reviewer"
        />
        <Kpi
          label="Needing review"
          icon={<ListChecks />}
          value={
            <span className="flex items-baseline gap-1.5">
              {fmt.format(kpis.findingsNeedingReview)}
              <span className="text-sm font-normal text-muted-foreground">/ {fmt.format(kpis.findings)} findings</span>
            </span>
          }
          sub={
            <>
              {fmt.format(kpis.groupsNeedingReview)} of {fmt.format(kpis.groups)} evidence groups contain a flagged finding
            </>
          }
        />
        <Kpi
          label="Wording-supported signals"
          icon={<Quote />}
          value={
            <span className="flex items-baseline gap-1.5">
              {fmt.format(kpis.wordingSupportedSignals)}
              <span className="text-sm font-normal text-muted-foreground">/ {fmt.format(kpis.signals)}</span>
            </span>
          }
          sub="Signal scores backed by a matched wording rule; the rest are category defaults or deferred"
        />
      </div>
      <p className="text-xs text-muted-foreground">
        Provisional heuristic (pipeline {pipelineVersion}) on the <span className="font-medium">{split}</span> split ·
        not human-reviewed · not legal advice.
      </p>
    </section>
  );
}
