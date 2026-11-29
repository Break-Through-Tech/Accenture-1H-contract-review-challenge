"use client";

import { useState } from "react";
import { ChevronDown, ScanSearch } from "lucide-react";
import { cn } from "@/lib/utils";
import type { NotDetected } from "@/lib/types";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { pct } from "./utils";

export function NotDetectedList({ items }: { items: NotDetected[] }) {
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;
  const sorted = [...items].sort(
    (a, b) => Number(b.mayRequireReview) - Number(a.mayRequireReview) || a.category.localeCompare(b.category),
  );
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="border-t">
      <CollapsibleTrigger className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-muted/50">
        <ScanSearch className="size-4 text-muted-foreground" />
        <span className="flex-1 font-medium">Not detected — review</span>
        <span className="text-xs tabular-nums text-muted-foreground">{items.length}</span>
        <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", open && "rotate-180")} />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <p className="px-3 pb-2 text-xs leading-relaxed text-muted-foreground">
          The model did not detect these categories. Absence is not a risk finding on its own; confirm whether each
          matters for this agreement.
        </p>
        <ul className="max-h-72 space-y-1 overflow-y-auto px-2 pb-3">
          {sorted.map((n) => (
            <li key={n.category} className="rounded-md px-2 py-1.5 text-xs">
              <div className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 font-medium text-foreground/90">{n.category}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground" title="Highest model probability in any chunk">
                  max {pct(n.maxProbability)}
                </span>
              </div>
              {n.mayRequireReview && n.reviewContext && (
                <p className="mt-0.5 leading-relaxed text-muted-foreground">{n.reviewContext}</p>
              )}
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}
