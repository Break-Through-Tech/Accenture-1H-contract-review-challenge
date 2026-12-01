"use client";

import type { ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Cell, LabelList, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import type { ContractLevel } from "@/lib/types";
import type { DashboardData, StatusBucket, TypeRow } from "./aggregate";

const LEVEL_FILL: Record<ContractLevel, string> = {
  Low: "var(--risk-low)",
  Medium: "var(--risk-medium)",
  High: "var(--risk-high)",
  "Review Required": "var(--risk-review)",
};

const STATUS_FILL: Record<StatusBucket, string> = {
  wording: "var(--chart-2)",
  default: "var(--chart-5)",
  deferred: "var(--risk-review)",
  other: "var(--muted-foreground)",
};

const fmt = new Intl.NumberFormat("en-US");

function truncate(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;
}

function listJoin(items: string[]) {
  return items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`;
}

function ChartCard({
  title,
  description,
  footnote,
  children,
}: {
  title: string;
  description: string;
  footnote?: ReactNode;
  children: ReactNode;
}) {
  return (
    <figure className="flex flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <figcaption className="space-y-0.5">
        <div className="text-sm font-medium">{title}</div>
        <p className="text-xs text-muted-foreground">{description}</p>
      </figcaption>
      <div className="flex-1">{children}</div>
      {footnote && <p className="border-t pt-3 text-xs leading-relaxed text-muted-foreground">{footnote}</p>}
    </figure>
  );
}

function Swatch({ color }: { color: string }) {
  return <span aria-hidden className="inline-block size-2 shrink-0 rounded-[2px]" style={{ backgroundColor: color }} />;
}

const countConfig = { count: { label: "Contracts" } } satisfies ChartConfig;

export function LevelDistributionChart({ data }: { data: DashboardData["levelDistribution"] }) {
  const rows = data.map((d) => ({ ...d, fill: LEVEL_FILL[d.level] }));
  const empty = data.filter((d) => d.count === 0).map((d) => d.level);
  return (
    <ChartCard
      title="Contract triage levels"
      description="Contracts per provisional triage level"
      footnote={
        empty.length > 0 && (
          <>
            No contract is {listJoin(empty)} in this run; the empty columns stay on the axis so the absence is visible.
          </>
        )
      }
    >
      <ChartContainer config={countConfig} className="aspect-auto h-[220px] w-full">
        <BarChart data={rows} margin={{ top: 20, right: 4, left: -16, bottom: 0 }} accessibilityLayer>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="level" tickLine={false} axisLine={false} tickMargin={8} interval={0} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={40} />
          <ChartTooltip cursor={false} content={<ChartTooltipContent />} />
          <Bar dataKey="count" radius={[4, 4, 0, 0]} maxBarSize={44}>
            {rows.map((d) => (
              <Cell key={d.level} fill={d.fill} />
            ))}
            <LabelList dataKey="count" position="top" offset={6} className="fill-foreground tabular-nums" fontSize={12} />
          </Bar>
        </BarChart>
      </ChartContainer>
    </ChartCard>
  );
}

const findingsConfig = { count: { label: "Findings" } } satisfies ChartConfig;

export function ClauseTotalChart({ data }: { data: DashboardData["totalDistribution"] }) {
  const rows = data.map((d) => ({ ...d, label: String(d.total), fill: LEVEL_FILL[d.bucket] }));
  const buckets = (["Low", "Medium", "High"] as const).map((b) => ({
    b,
    range: b === "Low" ? "0–2" : b === "Medium" ? "3–5" : "6–8",
    n: data.filter((d) => d.bucket === b).reduce((s, d) => s + d.count, 0),
  }));
  const emptyBuckets = buckets.filter((b) => b.n === 0);
  return (
    <ChartCard
      title="Clause risk totals"
      description="Every clause finding by its four-signal total (0–8)"
      footnote={
        <>
          {emptyBuckets.length > 0 &&
            `No finding totalled ${listJoin(emptyBuckets.map((b) => b.range))}, so there are no ${listJoin(
              emptyBuckets.map((b) => b.b),
            )} clauses in this run. `}
          Few totals rest on wording-level evidence; most signals are category defaults or deferred for review.
        </>
      }
    >
      <ChartContainer config={findingsConfig} className="aspect-auto h-[220px] w-full">
        <BarChart data={rows} margin={{ top: 20, right: 4, left: -8, bottom: 0 }} accessibilityLayer>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8} interval={0} />
          <YAxis allowDecimals={false} tickLine={false} axisLine={false} width={48} tickFormatter={(v: number) => fmt.format(v)} />
          <ChartTooltip
            cursor={false}
            content={<ChartTooltipContent labelFormatter={(_, p) => `Total ${p?.[0]?.payload?.label ?? ""}`} />}
          />
          <Bar dataKey="count" radius={[4, 4, 0, 0]} maxBarSize={28}>
            {rows.map((d) => (
              <Cell key={d.total} fill={d.fill} />
            ))}
            <LabelList
              dataKey="count"
              position="top"
              offset={6}
              className="fill-muted-foreground tabular-nums"
              fontSize={11}
              formatter={(v) => fmt.format(Number(v))}
            />
          </Bar>
        </BarChart>
      </ChartContainer>
      <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {buckets.map(({ b, range, n }) => (
          <li key={b} className="flex items-center gap-1.5">
            <Swatch color={LEVEL_FILL[b]} />
            <span className="text-foreground">{b}</span> {range}
            <span className="tabular-nums">· {fmt.format(n)}</span>
          </li>
        ))}
      </ul>
    </ChartCard>
  );
}

export function SignalStatusChart({
  data,
  labels,
}: {
  data: DashboardData["signalStatus"];
  labels: DashboardData["statusLabels"];
}) {
  const keys: StatusBucket[] = ["wording", "default", "deferred", "other"];
  const shown = keys.filter((k) => k !== "other" || data.some((d) => d.other > 0));
  const config = Object.fromEntries(shown.map((k) => [k, { label: labels[k], color: STATUS_FILL[k] }])) as ChartConfig;
  const totals = Object.fromEntries(shown.map((k) => [k, data.reduce((s, d) => s + d[k], 0)])) as Record<StatusBucket, number>;
  return (
    <ChartCard
      title="Signal evidence status"
      description="How each signal score was set, across all findings"
      footnote="Supported by wording means a rubric rule matched the clause text. Category defaults come from the category profile; deferred signals are left for a human reviewer."
    >
      <ChartContainer config={config} className="aspect-auto h-[168px] w-full">
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 8, left: 0, bottom: 0 }} accessibilityLayer>
          <CartesianGrid horizontal={false} />
          <XAxis type="number" tickLine={false} axisLine={false} tickFormatter={(v: number) => fmt.format(v)} />
          <YAxis type="category" dataKey="label" tickLine={false} axisLine={false} width={72} />
          <ChartTooltip cursor={false} content={<ChartTooltipContent indicator="dot" />} />
          {shown.map((k, i) => (
            <Bar
              key={k}
              dataKey={k}
              stackId="status"
              fill={`var(--color-${k})`}
              stroke="var(--card)"
              strokeWidth={2}
              maxBarSize={20}
              radius={i === shown.length - 1 ? [0, 4, 4, 0] : 0}
            />
          ))}
        </BarChart>
      </ChartContainer>
      <table className="mt-3 w-full text-xs">
        <caption className="sr-only">Signal status counts per signal</caption>
        <thead className="text-muted-foreground">
          <tr>
            <th scope="col" className="py-1 text-left font-normal">
              Signal
            </th>
            {shown.map((k) => (
              <th key={k} scope="col" className="py-1 text-right font-normal">
                <span className="inline-flex items-center gap-1.5">
                  <Swatch color={STATUS_FILL[k]} />
                  {labels[k]}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="tabular-nums">
          {data.map((d) => (
            <tr key={d.signal} className="border-t">
              <th scope="row" className="py-1 text-left font-normal text-muted-foreground">
                {d.label}
              </th>
              {shown.map((k) => (
                <td key={k} className="py-1 text-right">
                  {fmt.format(d[k])}
                </td>
              ))}
            </tr>
          ))}
          <tr className="border-t font-medium">
            <th scope="row" className="py-1 text-left font-medium">
              Total
            </th>
            {shown.map((k) => (
              <td key={k} className="py-1 text-right">
                {fmt.format(totals[k])}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </ChartCard>
  );
}

function TypeTooltip({ active, payload }: { active?: boolean; payload?: ReadonlyArray<{ payload?: TypeRow }> }) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="grid max-w-64 gap-1 rounded-lg border border-border/50 bg-background px-2.5 py-1.5 text-xs shadow-xl">
      <div className="font-medium">{row.type}</div>
      <div className="flex justify-between gap-4 text-muted-foreground">
        Contracts <span className="font-mono font-medium text-foreground tabular-nums">{row.count}</span>
      </div>
      <div className="flex justify-between gap-4 text-muted-foreground">
        Avg. medium groups
        <span className="font-mono font-medium text-foreground tabular-nums">{row.avgMedium.toFixed(1)}</span>
      </div>
    </div>
  );
}

const typeConfig = { count: { label: "Contracts", color: "var(--chart-1)" } } satisfies ChartConfig;

export function ContractTypeChart({ data, other }: { data: TypeRow[]; other: DashboardData["otherTypes"] }) {
  return (
    <ChartCard
      title="Top contract types"
      description="Most common types in the queue; hover for average medium-level groups"
      footnote={
        other.types > 0 && (
          <>
            Plus {other.types} other types covering {other.contracts} contracts. Types come from filing titles, so some
            are inconsistent.
          </>
        )
      }
    >
      <ChartContainer config={typeConfig} className="aspect-auto w-full" style={{ height: Math.max(160, data.length * 30) }}>
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 28, left: 0, bottom: 0 }} accessibilityLayer>
          <CartesianGrid horizontal={false} />
          <XAxis type="number" allowDecimals={false} tickLine={false} axisLine={false} />
          <YAxis
            type="category"
            dataKey="type"
            tickLine={false}
            axisLine={false}
            width={156}
            interval={0}
            tickFormatter={(v: string) => truncate(v, 24)}
          />
          <ChartTooltip cursor={false} content={(p) => <TypeTooltip active={p.active} payload={p.payload} />} />
          <Bar dataKey="count" fill="var(--color-count)" radius={[0, 4, 4, 0]} maxBarSize={18}>
            <LabelList dataKey="count" position="right" offset={6} className="fill-muted-foreground tabular-nums" fontSize={11} />
          </Bar>
        </BarChart>
      </ChartContainer>
    </ChartCard>
  );
}
