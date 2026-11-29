"use client";

import { Fragment, useMemo, useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RiskBadge } from "@/components/risk-badge";
import { SIGNAL_LABELS } from "@/lib/labels";
import { SIGNALS, type ClauseLevel, type Signal } from "@/lib/types";
import { cn } from "@/lib/utils";

export interface RubricRow {
  category: string;
  scores: Record<Signal, number>;
  total: number;
  level: ClauseLevel | null;
  canSetContractScore: boolean;
  explanation: string;
  couldIncrease: string[];
  couldDecrease: string[];
  exceptions: string[];
  missingContext: string;
  missingMayRequireReview: boolean;
  absenceAloneIncreasesRisk: boolean;
}

function SignalValue({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-1.5" aria-label={`${value} of 2`}>
      <span className="tabular-nums">{value}</span>
      <span className="flex gap-0.5" aria-hidden>
        {[0, 1].map((i) => (
          <span key={i} className={cn("h-1.5 w-2.5 rounded-sm", i < value ? "bg-foreground/60" : "bg-muted")} />
        ))}
      </span>
    </span>
  );
}

function NoteList({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</p>
      <ul className="mt-1 list-disc space-y-1 pl-4 text-sm leading-relaxed">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

export function RubricExplorer({ rows }: { rows: RubricRow[] }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<Set<string>>(() => new Set());

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      [r.category, r.explanation, ...r.couldIncrease, ...r.couldDecrease, ...r.exceptions, r.missingContext]
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }, [rows, query]);

  const toggle = (category: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="relative w-full max-w-sm">
          <span className="sr-only">Search category profiles</span>
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search categories or wording cues…"
            className="pl-8"
          />
        </label>
        <p className="text-xs text-muted-foreground tabular-nums" aria-live="polite">
          {filtered.length} of {rows.length} categories
        </p>
      </div>

      <div className="overflow-hidden rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="w-8"><span className="sr-only">Expand</span></TableHead>
              <TableHead>Category</TableHead>
              {SIGNALS.map((s) => (
                <TableHead key={s} title={SIGNAL_LABELS[s].hint}>
                  {SIGNAL_LABELS[s].label}
                </TableHead>
              ))}
              <TableHead className="text-right">Total</TableHead>
              <TableHead>Default level</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="py-10 text-center text-sm text-muted-foreground">
                  No category profile matches “{query}”.
                </TableCell>
              </TableRow>
            )}
            {filtered.map((r) => {
              const isOpen = open.has(r.category);
              const detailId = `rubric-${r.category.replace(/[^a-z0-9]+/gi, "-")}`;
              return (
                <Fragment key={r.category}>
                  <TableRow className="cursor-pointer" onClick={() => toggle(r.category)}>
                    <TableCell className="pr-0">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        aria-controls={detailId}
                        aria-label={`${isOpen ? "Hide" : "Show"} notes for ${r.category}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggle(r.category);
                        }}
                        className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        <ChevronRight className={cn("size-4 transition-transform", isOpen && "rotate-90")} />
                      </button>
                    </TableCell>
                    <TableCell className="font-medium">
                      {r.category}
                      {!r.canSetContractScore && (
                        <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[10px] font-normal text-muted-foreground">
                          cannot set score
                        </span>
                      )}
                    </TableCell>
                    {SIGNALS.map((s) => (
                      <TableCell key={s}>
                        <SignalValue value={r.scores[s]} />
                      </TableCell>
                    ))}
                    <TableCell className="text-right font-medium tabular-nums">{r.total}</TableCell>
                    <TableCell>{r.level ? <RiskBadge level={r.level} /> : <span className="text-muted-foreground">—</span>}</TableCell>
                  </TableRow>
                  {isOpen && (
                    <TableRow id={detailId} className="bg-muted/20 hover:bg-muted/20">
                      <TableCell />
                      <TableCell colSpan={7} className="whitespace-normal py-4">
                        <div className="grid max-w-3xl gap-4">
                          <p className="text-sm leading-relaxed">
                            <span className="font-medium">Why this default: </span>
                            {r.explanation}
                          </p>
                          <div className="grid gap-4 sm:grid-cols-2">
                            <NoteList title="Wording that could increase risk" items={r.couldIncrease} />
                            <NoteList title="Wording that could decrease risk" items={r.couldDecrease} />
                          </div>
                          <NoteList title="Exceptions and qualifications" items={r.exceptions} />
                          {!r.canSetContractScore && (
                            <p className="text-sm text-muted-foreground">
                              This category is informational or an exception, so it cannot set a contract triage score.
                            </p>
                          )}
                          <div className="rounded-md border border-dashed bg-background p-3 text-sm leading-relaxed">
                            <p className="font-medium">If not detected</p>
                            <p className="mt-1 text-muted-foreground">
                              {r.missingMayRequireReview ? "May require review depending on context: " : ""}
                              {r.missingContext}{" "}
                              {r.absenceAloneIncreasesRisk
                                ? "Absence alone is treated as increasing risk."
                                : "Absence alone does not increase risk."}
                            </p>
                          </div>
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
