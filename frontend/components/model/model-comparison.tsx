import { cn } from "cn";
import { fmtScore, MODEL_META, type ModelKey } from "./format";

export interface ComparisonRow {
  key: ModelKey;
  macro: number | null;
  micro: number | null;
  macroDerived: boolean;
}

function Panel({ title, rows, metric }: { title: string; rows: ComparisonRow[]; metric: "macro" | "micro" }) {
  return (
    <figure className="min-w-0 flex-1">
      <figcaption className="mb-3 text-sm font-medium">{title}</figcaption>
      <ul className="space-y-2.5">
        {rows.map((row) => {
          const value = row[metric];
          const isFinal = row.key === "final";
          const derived = metric === "macro" && row.macroDerived;
          return (
            <li key={row.key} className="grid grid-cols-[6.5rem_1fr] items-center gap-3 text-xs">
              <span className={cn("truncate", isFinal ? "font-medium text-foreground" : "text-muted-foreground")}>
                {MODEL_META[row.key].short}
              </span>
              {value == null ? (
                <span className="text-muted-foreground/80 italic">Not exported for this model</span>
              ) : (
                <div className="flex items-center gap-2">
                  <div className="relative h-5 flex-1 rounded-sm bg-muted/60">
                    <div
                      className="absolute inset-y-0 left-0 rounded-sm"
                      style={{
                        width: `${Math.max(0, Math.min(1, value)) * 100}%`,
                        background: isFinal ? MODEL_META.final.color : "var(--chart-5)",
                        opacity: isFinal ? 1 : 0.55,
                      }}
                      role="img"
                      aria-label={`${MODEL_META[row.key].label} ${title}: ${fmtScore(value)}`}
                    />
                  </div>
                  <span className={cn("w-12 text-right tabular-nums", isFinal && "font-semibold text-primary")}>
                    {fmtScore(value)}
                    {derived && <sup className="ml-0.5 text-muted-foreground">*</sup>}
                  </span>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </figure>
  );
}

export function ModelComparison({
  rows,
  categoriesScored,
  derivationMatches,
}: {
  rows: ComparisonRow[];
  categoriesScored: number | null;
  derivationMatches: boolean;
}) {
  const anyDerived = rows.some((r) => r.macroDerived);
  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-8 md:flex-row">
        <Panel title="Test macro F1" rows={rows} metric="macro" />
        <Panel title="Test micro F1" rows={rows} metric="micro" />
      </div>
      <p className="text-xs text-muted-foreground">
        Chunk-level scores on the held-out test split, bars on a 0–1 scale.
        {anyDerived && (
          <>
            {" "}
            * Mean of per-category test F1{categoriesScored != null ? ` over ${categoriesScored} scored categories` : ""}
            {derivationMatches && "; the same calculation reproduces the reported macro F1 for TF-IDF and the final model"}.
            Micro F1 was not exported for RoBERTa or unweighted Legal-BERT.
          </>
        )}
      </p>
    </div>
  );
}
