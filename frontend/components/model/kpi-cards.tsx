import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { fmtDelta, fmtScore } from "./format";

export interface Kpi {
  label: string;
  value: number | null;
  context: string;
  delta?: { value: number; baselineLabel: string; baselineValue: number } | null;
}

export function KpiCards({ items }: { items: Kpi[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {items.map((kpi) => (
        <Card key={kpi.label} size="sm">
          <CardHeader>
            <CardDescription>{kpi.label}</CardDescription>
            <p className="text-3xl font-semibold tracking-tight tabular-nums">{fmtScore(kpi.value)}</p>
          </CardHeader>
          <CardContent className="space-y-1 text-xs text-muted-foreground">
            {kpi.delta ? (
              <p>
                <span className="font-medium text-primary tabular-nums">{fmtDelta(kpi.delta.value)}</span> vs{" "}
                {kpi.delta.baselineLabel} <span className="tabular-nums">({fmtScore(kpi.delta.baselineValue)})</span>
              </p>
            ) : (
              <p className="text-muted-foreground/80">No TF-IDF baseline for this metric</p>
            )}
            <p>{kpi.context}</p>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
