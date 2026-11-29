"use client";

import { useMemo, useState } from "react";
import { cn } from "cn";
import type { PerCategoryMetric } from "@/lib/types";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { fmtDelta, fmtScore, MODEL_META, type ModelKey } from "./format";

type SortKey = "final" | "improvement" | "alpha";

const MODEL_ORDER: ModelKey[] = ["tfidf", "roberta", "legalBert", "final"];
const FIELD: Record<ModelKey, keyof PerCategoryMetric> = {
  tfidf: "tfidfF1",
  roberta: "robertaF1",
  legalBert: "legalBertF1",
  final: "finalF1",
};
const TICKS = [0, 0.25, 0.5, 0.75, 1];

const valueOf = (row: PerCategoryMetric, key: ModelKey) => row[FIELD[key]] as number | null;
const improvementOf = (row: PerCategoryMetric) =>
  row.finalF1 != null && row.tfidfF1 != null ? row.finalF1 - row.tfidfF1 : null;
const hasTestData = (row: PerCategoryMetric) => row.testSupport > 0 && row.finalF1 != null;

function compareNullsLast(a: number | null, b: number | null) {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return b - a;
}

export function CategoryExplorer({ rows }: { rows: PerCategoryMetric[] }) {
  const [sort, setSort] = useState<SortKey>("final");
  const [visible, setVisible] = useState<ModelKey[]>(MODEL_ORDER);

  const sorted = useMemo(() => {
    const copy = [...rows];
    copy.sort((a, b) => {
      if (sort === "alpha") return a.category.localeCompare(b.category);
      const primary =
        sort === "final" ? compareNullsLast(a.finalF1, b.finalF1) : compareNullsLast(improvementOf(a), improvementOf(b));
      return primary || a.category.localeCompare(b.category);
    });
    return copy;
  }, [rows, sort]);

  const shown = MODEL_ORDER.filter((k) => visible.includes(k));
  const showRange = visible.includes("tfidf") && visible.includes("final");
  const fewCount = rows.filter((r) => r.fewTestExamples && hasTestData(r)).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p id="cat-models-label" className="text-xs font-medium text-muted-foreground">
            Models
          </p>
          <ToggleGroup
            type="multiple"
            variant="outline"
            size="sm"
            value={visible}
            onValueChange={(v) => v.length && setVisible(v as ModelKey[])}
            aria-labelledby="cat-models-label"
          >
            {MODEL_ORDER.map((key) => (
              <ToggleGroupItem key={key} value={key} aria-label={`Show ${MODEL_META[key].label}`}>
                <span
                  aria-hidden
                  className={cn("inline-block rounded-full", key === "final" ? "size-2.5" : "size-2")}
                  style={{ background: MODEL_META[key].color }}
                />
                {MODEL_META[key].short}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <div className="space-y-1.5">
          <p id="cat-sort-label" className="text-xs font-medium text-muted-foreground">
            Sort by
          </p>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={sort}
            onValueChange={(v) => v && setSort(v as SortKey)}
            aria-labelledby="cat-sort-label"
          >
            <ToggleGroupItem value="final">Final F1</ToggleGroupItem>
            <ToggleGroupItem value="improvement">Gain vs TF-IDF</ToggleGroupItem>
            <ToggleGroupItem value="alpha">A–Z</ToggleGroupItem>
          </ToggleGroup>
        </div>
      </div>

      <div className="rounded-lg border">
        <div className="grid grid-cols-[minmax(0,1fr)_3.5rem_3.5rem] items-end gap-3 border-b bg-muted/30 px-3 py-2 text-[11px] font-medium text-muted-foreground sm:grid-cols-[13rem_minmax(0,1fr)_3.5rem_4rem]">
          <span>Category</span>
          <div className="relative hidden h-4 sm:block" aria-hidden>
            {TICKS.map((t) => (
              <span
                key={t}
                className="absolute -translate-x-1/2 tabular-nums"
                style={{ left: `${t * 100}%` }}
              >
                {t === 0 ? "0" : t === 1 ? "1" : t.toFixed(2).replace(/^0/, "")}
              </span>
            ))}
          </div>
          <span className="text-right">Final F1</span>
          <span className="text-right">vs TF-IDF</span>
        </div>
        <ul aria-label="Per-category test F1">
          {sorted.map((row) => (
            <CategoryRow key={row.category} row={row} shown={shown} showRange={showRange} />
          ))}
        </ul>
      </div>

      <p className="text-xs text-muted-foreground">
        Test-set F1 per category at the reported threshold. “Gain vs TF-IDF” is final F1 minus TF-IDF F1.{" "}
        {fewCount > 0 && (
          <>
            {fewCount} categories are marked <span className="font-medium">few test examples</span>: their scores swing a
            lot on a handful of clauses, so read them as rough.{" "}
          </>
        )}
        Hover or focus a row for the final model’s precision and recall.
      </p>
    </div>
  );
}

function CategoryRow({ row, shown, showRange }: { row: PerCategoryMetric; shown: ModelKey[]; showRange: boolean }) {
  const testable = hasTestData(row);
  const gain = improvementOf(row);
  const label = testable
    ? `${row.category}: ${shown.map((k) => `${MODEL_META[k].short} ${fmtScore(valueOf(row, k))}`).join(", ")}`
    : `${row.category}: no test examples`;

  return (
    <li className="border-b last:border-b-0">
      <Tooltip>
        <TooltipTrigger asChild>
          <div
            tabIndex={0}
            role="group"
            aria-label={label}
            className={cn(
              "grid grid-cols-[minmax(0,1fr)_3.5rem_3.5rem] items-center gap-x-3 gap-y-1.5 px-3 py-2 outline-none transition-colors hover:bg-muted/40 focus-visible:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring/50 sm:grid-cols-[13rem_minmax(0,1fr)_3.5rem_4rem]",
              !testable && "text-muted-foreground",
            )}
          >
            <div className="min-w-0">
              <p className="truncate text-sm">{row.category}</p>
              {row.fewTestExamples && testable && (
                <p className="text-[11px] text-muted-foreground">
                  few test examples · n={row.testSupport}
                </p>
              )}
            </div>

            <div className="relative order-last col-span-3 h-5 sm:order-none sm:col-span-1" aria-hidden>
              {TICKS.map((t) => (
                <span
                  key={t}
                  className={cn("absolute inset-y-0 w-px", t === 0 || t === 1 ? "bg-border" : "bg-border/50")}
                  style={{ left: `${t * 100}%` }}
                />
              ))}
              {testable ? (
                <>
                  {showRange && row.tfidfF1 != null && row.finalF1 != null && (
                    <span
                      className="absolute top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-primary/25"
                      style={{
                        left: `${Math.min(row.tfidfF1, row.finalF1) * 100}%`,
                        width: `${Math.abs(row.finalF1 - row.tfidfF1) * 100}%`,
                      }}
                    />
                  )}
                  {shown.map((key) => {
                    const v = valueOf(row, key);
                    if (v == null) return null;
                    const isFinal = key === "final";
                    return (
                      <span
                        key={key}
                        className={cn(
                          "absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-background",
                          isFinal ? "z-10 size-3" : "size-2.5",
                          row.fewTestExamples && "opacity-60",
                        )}
                        style={{ left: `${v * 100}%`, background: MODEL_META[key].color }}
                      />
                    );
                  })}
                </>
              ) : (
                <span className="absolute inset-0 flex items-center pl-2 text-[11px] italic">No test examples</span>
              )}
            </div>

            <span className="text-right text-sm font-medium tabular-nums">{fmtScore(row.finalF1, 2)}</span>
            <span
              className={cn(
                "text-right text-xs tabular-nums",
                gain == null ? "text-muted-foreground" : gain > 0 ? "text-primary" : "text-muted-foreground",
              )}
            >
              {fmtDelta(gain, 2)}
            </span>
          </div>
        </TooltipTrigger>
        <TooltipContent side="top" align="start" className="max-w-xs py-2">
          <div className="space-y-1.5">
          <p className="font-medium">{row.category}</p>
          {testable ? (
            <>
              <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 tabular-nums">
                <dt className="opacity-70">Final precision</dt>
                <dd className="text-right">{fmtScore(row.finalPrecision)}</dd>
                <dt className="opacity-70">Final recall</dt>
                <dd className="text-right">{fmtScore(row.finalRecall)}</dd>
                <dt className="opacity-70">Final F1</dt>
                <dd className="text-right">{fmtScore(row.finalF1)}</dd>
                {MODEL_ORDER.filter((k) => k !== "final").map((k) => (
                  <FragmentPair key={k} label={`${MODEL_META[k].short} F1`} value={fmtScore(valueOf(row, k))} />
                ))}
              </dl>
              <p className="opacity-70">
                Test examples: {row.testSupport} · train: {row.trainSupport}
              </p>
            </>
          ) : (
            <p className="opacity-70">
              No test examples, so F1 is undefined. Train examples: {row.trainSupport}.
            </p>
          )}
          </div>
        </TooltipContent>
      </Tooltip>
    </li>
  );
}

function FragmentPair({ label, value }: { label: string; value: string }) {
  return (
    <>
      <dt className="opacity-70">{label}</dt>
      <dd className="text-right">{value}</dd>
    </>
  );
}
