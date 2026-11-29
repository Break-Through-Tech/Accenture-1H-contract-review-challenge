"use client";

import { CartesianGrid, Line, LineChart, ReferenceLine, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";

export interface EpochPoint {
  epoch: number;
  train_loss: number | null;
  val_loss: number | null;
  macro_f1: number | null;
  micro_f1: number | null;
}

const lossConfig = {
  train_loss: { label: "Train loss", color: "var(--chart-5)" },
  val_loss: { label: "Validation loss", color: "var(--chart-2)" },
} satisfies ChartConfig;

const f1Config = {
  macro_f1: { label: "Val macro F1", color: "var(--primary)" },
  micro_f1: { label: "Val micro F1", color: "var(--chart-2)" },
} satisfies ChartConfig;

const margin = { top: 16, right: 16, bottom: 0, left: 0 };

function SelectedLine({ epoch }: { epoch: number }) {
  return (
    <ReferenceLine
      x={epoch}
      stroke="var(--primary)"
      strokeDasharray="4 3"
      label={{ value: `Selected · epoch ${epoch}`, position: "top", fill: "var(--primary)", fontSize: 11 }}
    />
  );
}

export function TrainingCurve({ data, bestEpoch }: { data: EpochPoint[]; bestEpoch: number }) {
  if (!data.length) {
    return <p className="py-8 text-center text-sm text-muted-foreground">No epoch history was exported for this run.</p>;
  }
  const xTicks = data.map((d) => d.epoch);
  return (
    <div className="space-y-6">
      <figure>
        <figcaption className="mb-1 text-sm font-medium">Loss by epoch</figcaption>
        <ChartContainer config={lossConfig} className="aspect-auto h-[200px] w-full">
          <LineChart data={data} margin={margin} syncId="training">
            <CartesianGrid vertical={false} />
            <XAxis dataKey="epoch" ticks={xTicks} tickLine={false} axisLine={false} tickMargin={8} />
            <YAxis tickLine={false} axisLine={false} width={48} tickFormatter={(v: number) => v.toFixed(2)} />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  labelFormatter={(_, p) => `Epoch ${p?.[0]?.payload?.epoch ?? ""}`}
                  formatter={(value, name) => (
                    <div className="flex w-full justify-between gap-4">
                      <span className="text-muted-foreground">{lossConfig[name as keyof typeof lossConfig]?.label ?? name}</span>
                      <span className="font-mono tabular-nums">{Number(value).toFixed(4)}</span>
                    </div>
                  )}
                />
              }
            />
            <SelectedLine epoch={bestEpoch} />
            <Line dataKey="train_loss" type="monotone" stroke="var(--color-train_loss)" strokeWidth={2} dot={false} connectNulls />
            <Line dataKey="val_loss" type="monotone" stroke="var(--color-val_loss)" strokeWidth={2} dot={false} connectNulls />
            <ChartLegend content={<ChartLegendContent />} />
          </LineChart>
        </ChartContainer>
      </figure>
      <figure>
        <figcaption className="mb-1 text-sm font-medium">Validation F1 by epoch</figcaption>
        <ChartContainer config={f1Config} className="aspect-auto h-[220px] w-full">
          <LineChart data={data} margin={margin} syncId="training">
            <CartesianGrid vertical={false} />
            <XAxis dataKey="epoch" ticks={xTicks} tickLine={false} axisLine={false} tickMargin={8} />
            <YAxis
              tickLine={false}
              axisLine={false}
              width={48}
              domain={[(min: number) => Math.max(0, Math.floor(min * 10) / 10), (max: number) => Math.min(1, Math.ceil(max * 10) / 10)]}
              tickFormatter={(v: number) => v.toFixed(2)}
            />
            <ChartTooltip
              content={
                <ChartTooltipContent
                  labelFormatter={(_, p) => `Epoch ${p?.[0]?.payload?.epoch ?? ""}`}
                  formatter={(value, name) => (
                    <div className="flex w-full justify-between gap-4">
                      <span className="text-muted-foreground">{f1Config[name as keyof typeof f1Config]?.label ?? name}</span>
                      <span className="font-mono tabular-nums">{Number(value).toFixed(3)}</span>
                    </div>
                  )}
                />
              }
            />
            <SelectedLine epoch={bestEpoch} />
            <Line dataKey="macro_f1" type="monotone" stroke="var(--color-macro_f1)" strokeWidth={2.5} dot={false} connectNulls />
            <Line dataKey="micro_f1" type="monotone" stroke="var(--color-micro_f1)" strokeWidth={2} dot={false} connectNulls />
            <ChartLegend content={<ChartLegendContent />} />
          </LineChart>
        </ChartContainer>
      </figure>
    </div>
  );
}
