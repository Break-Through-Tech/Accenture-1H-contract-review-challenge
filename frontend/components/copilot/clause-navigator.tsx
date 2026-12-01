"use client";

import { forwardRef, useEffect, useRef } from "react";
import { ArrowUpDown, Flag, ListFilter, Search, Target, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { LEVEL_STYLES } from "@/lib/labels";
import type { ClauseLevel } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Toggle } from "@/components/ui/toggle";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { LEVEL_ORDER, type GroupMeta } from "./utils";

export type SortMode = "risk" | "position";

export interface NavigatorFilters {
  levels: ClauseLevel[];
  category: string;
  needsReviewOnly: boolean;
  triageOnly: boolean;
  query: string;
  sort: SortMode;
}

export const DEFAULT_FILTERS: NavigatorFilters = {
  levels: [...LEVEL_ORDER],
  category: "all",
  needsReviewOnly: false,
  triageOnly: false,
  query: "",
  sort: "risk",
};

export function isFiltered(f: NavigatorFilters) {
  return (
    f.levels.length !== LEVEL_ORDER.length || f.category !== "all" || f.needsReviewOnly || f.triageOnly || f.query.trim() !== ""
  );
}

export const ClauseNavigator = forwardRef<
  HTMLInputElement,
  {
    items: GroupMeta[];
    totalGroups: number;
    levelCounts: Record<ClauseLevel, number>;
    categories: string[];
    filters: NavigatorFilters;
    onFiltersChange: (f: NavigatorFilters) => void;
    selectedGroupId: string | null;
    selectedFindingIndex: number | null;
    onSelectGroup: (id: string) => void;
    onSelectFinding: (groupId: string, findingIndex: number) => void;
    onStep: (delta: 1 | -1) => void;
  }
>(function ClauseNavigator(
  {
    items,
    totalGroups,
    levelCounts,
    categories,
    filters,
    onFiltersChange,
    selectedGroupId,
    selectedFindingIndex,
    onSelectGroup,
    onSelectFinding,
    onStep,
  },
  searchRef,
) {
  const set = (patch: Partial<NavigatorFilters>) => onFiltersChange({ ...filters, ...patch });
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!selectedGroupId) return;
    const list = listRef.current;
    const item = list?.querySelector<HTMLElement>(`[data-group-id="${CSS.escape(selectedGroupId)}"]`);
    if (!list || !item) return;
    const l = list.getBoundingClientRect();
    const r = item.getBoundingClientRect();
    if (r.top < l.top) list.scrollTop += r.top - l.top - 4;
    else if (r.bottom > l.bottom) list.scrollTop += r.bottom - l.bottom + 4;
    if (list.contains(document.activeElement)) item.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  }, [selectedGroupId]);

  const toggleLevel = (l: ClauseLevel) => {
    const has = filters.levels.includes(l);
    set({ levels: has ? filters.levels.filter((x) => x !== l) : LEVEL_ORDER.filter((x) => x === l || filters.levels.includes(x)) });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="space-y-2.5 border-b p-3">
        <InputGroup>
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            ref={searchRef}
            value={filters.query}
            onChange={(e) => set({ query: e.target.value })}
            placeholder="Search categories"
            aria-label="Search evidence by category"
          />
          {filters.query ? (
            <InputGroupAddon align="inline-end">
              <InputGroupButton size="icon-xs" aria-label="Clear search" onClick={() => set({ query: "" })}>
                <X />
              </InputGroupButton>
            </InputGroupAddon>
          ) : (
            <InputGroupAddon align="inline-end">
              <kbd className="rounded border bg-muted px-1.5 font-mono text-[10px] text-muted-foreground">/</kbd>
            </InputGroupAddon>
          )}
        </InputGroup>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by level">
          {LEVEL_ORDER.map((l) => {
            const on = filters.levels.includes(l);
            return (
              <Toggle
                key={l}
                size="sm"
                variant="outline"
                pressed={on}
                onPressedChange={() => toggleLevel(l)}
                className="gap-1.5 px-2 data-[state=off]:text-muted-foreground"
                aria-label={`${l} (${levelCounts[l]})`}
              >
                <span className={cn("size-1.5 rounded-full", LEVEL_STYLES[l].dot, !on && "opacity-40")} />
                {l}
                <span className="tabular-nums text-muted-foreground">{levelCounts[l]}</span>
              </Toggle>
            );
          })}
        </div>

        <Select value={filters.category} onValueChange={(v) => set({ category: v })}>
          <SelectTrigger size="sm" className="w-full" aria-label="Filter by category">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {categories.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <div className="flex flex-wrap items-center gap-1.5">
          <Toggle
            size="sm"
            variant="outline"
            pressed={filters.needsReviewOnly}
            onPressedChange={(v) => set({ needsReviewOnly: v })}
            className="gap-1.5 px-2"
          >
            <Flag /> Needs review
          </Toggle>
          <Toggle
            size="sm"
            variant="outline"
            pressed={filters.triageOnly}
            onPressedChange={(v) => set({ triageOnly: v })}
            className="gap-1.5 px-2"
          >
            <Target /> In triage
          </Toggle>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                className="ml-auto"
                aria-label={filters.sort === "risk" ? "Sorted by risk; switch to document order" : "Sorted by document order; switch to risk"}
                onClick={() => set({ sort: filters.sort === "risk" ? "position" : "risk" })}
              >
                <ArrowUpDown />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{filters.sort === "risk" ? "Sorted by level, then score" : "Sorted by document order"}</TooltipContent>
          </Tooltip>
        </div>
      </div>

      <div className="flex items-center justify-between px-3 pt-2.5 pb-1 text-xs text-muted-foreground">
        <span className="tabular-nums">
          {items.length === totalGroups ? `${totalGroups} evidence groups` : `${items.length} of ${totalGroups} groups`}
        </span>
        {isFiltered(filters) && (
          <button
            type="button"
            className="inline-flex items-center gap-1 hover:text-foreground"
            onClick={() => onFiltersChange({ ...DEFAULT_FILTERS, sort: filters.sort })}
          >
            <ListFilter className="size-3" /> Reset
          </button>
        )}
      </div>

      <ul
        ref={listRef}
        aria-label="Evidence groups"
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            onStep(e.key === "ArrowDown" ? 1 : -1);
          }
        }}
        className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 pb-3 max-xl:max-h-[50svh]"
      >
        {items.length === 0 && (
          <li className="px-3 py-10 text-center text-sm text-muted-foreground">
            {totalGroups === 0 ? "No evidence groups were formed for this contract." : "No groups match these filters."}
          </li>
        )}
        {items.map((m) => {
          const selected = m.group.id === selectedGroupId;
          const style = LEVEL_STYLES[m.group.level];
          return (
            <li
              key={m.group.id}
              data-group-id={m.group.id}
            >
              <div
                className={cn(
                  "relative rounded-lg border border-transparent transition-colors",
                  selected ? "border-border bg-card shadow-sm" : "hover:bg-muted/60",
                )}
              >
                <span
                  aria-hidden
                  className={cn("absolute inset-y-2 left-0 w-[3px] rounded-full", style.dot, !selected && "opacity-60")}
                />
                <button
                  type="button"
                  aria-current={selected || undefined}
                  onClick={() => onSelectGroup(m.group.id)}
                  className="block w-full rounded-lg py-2 pr-2.5 pl-3.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <div className="flex items-start gap-2">
                    <p className="min-w-0 flex-1 text-[13px] leading-snug font-medium">{m.group.categories.join(" · ")}</p>
                    <span className={cn("shrink-0 text-xs font-medium tabular-nums", style.text)}>{m.group.score}/8</span>
                  </div>
                  <p className="mt-1 line-clamp-2 font-serif text-xs leading-relaxed text-muted-foreground">{m.excerpt}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span className={cn("font-medium", style.text)}>{m.group.level}</span>
                    <span aria-hidden>·</span>
                    <span className="tabular-nums">
                      {m.findings.length} finding{m.findings.length === 1 ? "" : "s"}
                    </span>
                    {m.needsReview && (
                      <span className="inline-flex items-center gap-0.5 text-risk-review">
                        <Flag className="size-3" /> review
                      </span>
                    )}
                    {m.inTriage && (
                      <span className="inline-flex items-center gap-0.5 text-primary">
                        <Target className="size-3" /> triage
                      </span>
                    )}
                  </div>
                </button>
                {selected && m.findings.length > 1 && (
                  <ul className="space-y-0.5 border-t px-1.5 py-1.5" aria-label="Findings in this group">
                    {m.findings.map((f) => (
                      <li key={f.index}>
                        <button
                          type="button"
                          aria-current={f.index === selectedFindingIndex || undefined}
                          onClick={() => onSelectFinding(m.group.id, f.index)}
                          className={cn(
                            "flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs",
                            f.index === selectedFindingIndex ? "bg-muted font-medium" : "text-muted-foreground hover:bg-muted/60",
                          )}
                        >
                          <span className={cn("size-1.5 shrink-0 rounded-full", LEVEL_STYLES[f.level].dot)} />
                          <span className="min-w-0 flex-1 truncate">{f.category}</span>
                          <span className="tabular-nums">{f.total}/8</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
});
