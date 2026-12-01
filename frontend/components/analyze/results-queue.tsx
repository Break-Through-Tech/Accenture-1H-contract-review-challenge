"use client";

import { ChevronRight } from "lucide-react";
import { RiskBadge } from "@/components/risk-badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { ContractDetail } from "@/lib/types";
import type { BatchItem } from "./batch-list";

export type DoneItem = BatchItem & { result: ContractDetail };

// Unscorable ("Review Required", score null) contracts are pinned first rather than treated as 0.
export function compareTriage(a: ContractDetail, b: ContractDetail) {
  const sa = a.triage.score;
  const sb = b.triage.score;
  if (sa == null || sb == null) {
    if (sa == null && sb != null) return -1;
    if (sb == null && sa != null) return 1;
  } else if (sa !== sb) {
    return sb - sa;
  }
  return (
    b.triage.highGroups - a.triage.highGroups ||
    b.triage.mediumGroups - a.triage.mediumGroups ||
    b.findingsNeedingReview - a.findingsNeedingReview
  );
}

export function ResultsQueue({
  items,
  selectedKey,
  onSelect,
}: {
  items: DoneItem[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
}) {
  return (
    <div className="overflow-hidden rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow className="bg-muted/40 hover:bg-muted/40">
            <TableHead className="w-10 pl-4 text-right">#</TableHead>
            <TableHead>Contract</TableHead>
            <TableHead>Triage</TableHead>
            <TableHead className="hidden text-right sm:table-cell">Groups H / M / L</TableHead>
            <TableHead className="hidden text-right lg:table-cell">Categories</TableHead>
            <TableHead className="hidden text-right md:table-cell">Findings to review</TableHead>
            <TableHead className="w-8 pr-4">
              <span className="sr-only">Open</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item, i) => {
            const c = item.result;
            const t = c.triage;
            const selected = item.key === selectedKey;
            return (
              <TableRow
                key={item.key}
                data-state={selected ? "selected" : undefined}
                className={cn("cursor-pointer", selected && "bg-primary/5 hover:bg-primary/5")}
                onClick={() => onSelect(item.key)}
              >
                <TableCell className="pl-4 text-right text-muted-foreground tabular-nums">{i + 1}</TableCell>
                <TableCell className="w-full max-w-0 whitespace-normal">
                  <button
                    type="button"
                    className="block w-full min-w-0 rounded-sm text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                    aria-pressed={selected}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect(item.key);
                    }}
                  >
                    <span className="block truncate font-medium" title={c.title}>
                      {c.title}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {[c.contractType, c.company].filter(Boolean).join(" · ") || item.name}
                    </span>
                  </button>
                </TableCell>
                <TableCell>
                  <div className="flex flex-col items-start gap-1">
                    <RiskBadge level={t.level} score={t.score} />
                    {t.needsReview && <span className="text-xs text-muted-foreground">Needs review</span>}
                  </div>
                </TableCell>
                <TableCell className="hidden text-right tabular-nums sm:table-cell">
                  {t.highGroups} / {t.mediumGroups} / {t.lowGroups}
                </TableCell>
                <TableCell className="hidden text-right tabular-nums lg:table-cell">{c.detectedCategories.length}</TableCell>
                <TableCell className="hidden text-right tabular-nums md:table-cell">
                  {c.findingsNeedingReview} <span className="text-muted-foreground">of {t.findingCount}</span>
                </TableCell>
                <TableCell className="pr-4">
                  <ChevronRight className={cn("size-4 text-muted-foreground", selected && "text-primary")} aria-hidden />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
