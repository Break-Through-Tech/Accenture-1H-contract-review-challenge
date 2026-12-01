"use client";

import { useDeferredValue, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, ArrowUpDown, SearchIcon, SearchX, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { RiskBadge } from "@/components/risk-badge";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { ContractLevel } from "@/lib/types";
import { CONTRACT_LEVELS, type QueueRow } from "./aggregate";

type SortKey = "score" | "medium" | "review" | "notDetected";
type SortDir = "asc" | "desc";

const ALL = "all";

const sortValue: Record<SortKey, (r: QueueRow) => number | null> = {
  score: (r) => r.score,
  medium: (r) => r.mediumGroups,
  review: (r) => r.findingsNeedingReview,
  notDetected: (r) => r.notDetectedCount,
};

function truncate(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;
}

function SortHeader({
  label,
  sortKey,
  sort,
  onSort,
  className,
  hint,
}: {
  label: string;
  sortKey: SortKey;
  sort: { key: SortKey; dir: SortDir };
  onSort: (k: SortKey) => void;
  className?: string;
  hint?: string;
}) {
  const active = sort.key === sortKey;
  const Icon = !active ? ArrowUpDown : sort.dir === "desc" ? ArrowDown : ArrowUp;
  return (
    <th
      scope="col"
      aria-sort={active ? (sort.dir === "desc" ? "descending" : "ascending") : "none"}
      className={cn("sticky top-0 z-10 bg-card px-3 py-2 text-left font-medium", className)}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        title={hint}
        className={cn(
          "-mx-1.5 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 whitespace-nowrap transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
          active && "text-foreground",
        )}
      >
        {label}
        <Icon className={cn("size-3.5", !active && "opacity-40")} aria-hidden />
      </button>
    </th>
  );
}

function GroupBar({ row, max }: { row: QueueRow; max: number }) {
  if (row.groupCount === 0) {
    return <span className="text-xs text-muted-foreground">No groups</span>;
  }
  const segments = [
    { n: row.highGroups, cls: "bg-risk-high" },
    { n: row.mediumGroups, cls: "bg-risk-medium" },
    { n: row.lowGroups, cls: "bg-risk-low" },
  ].filter((s) => s.n > 0);
  const width = `${Math.max((row.groupCount / max) * 100, 6)}%`;
  const parts = [
    row.highGroups ? `${row.highGroups} high` : null,
    `${row.mediumGroups} medium`,
    `${row.lowGroups} low`,
  ].filter(Boolean);
  return (
    <div className="flex items-center gap-2.5" aria-label={`Evidence groups: ${parts.join(", ")}`} role="img">
      <div className="h-1.5 w-20 shrink-0 rounded-full bg-muted">
        <div className="flex h-full gap-0.5" style={{ width }}>
          {segments.map((s, i) => (
            <span
              key={i}
              className={cn("h-full first:rounded-l-full last:rounded-r-full", s.cls)}
              style={{ flexGrow: s.n, flexBasis: 0 }}
            />
          ))}
        </div>
      </div>
      <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
        <span className="text-foreground">{row.mediumGroups}</span> M · {row.lowGroups} L
      </span>
    </div>
  );
}

function ReviewRequiredBadge({ row }: { row: QueueRow }) {
  const reason =
    row.findingCount === 0
      ? "No clause findings were detected in this contract, so there was nothing for the rubric to score."
      : `None of its ${row.findingCount} findings were eligible for primary triage, so the rubric deferred scoring.`;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          className="inline-flex rounded-full focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <RiskBadge level="Review Required" />
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" className="block max-w-72 leading-relaxed">
        <span className="font-medium">No scorable evidence.</span> {reason} Read it manually.
      </TooltipContent>
    </Tooltip>
  );
}

export function ReviewQueue({ rows }: { rows: QueueRow[] }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState<string>(ALL);
  const [type, setType] = useState<string>(ALL);
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: "score", dir: "desc" });
  const deferredQuery = useDeferredValue(query);

  const maxGroups = useMemo(() => Math.max(1, ...rows.map((r) => r.groupCount)), [rows]);
  const levelCounts = useMemo(() => {
    const m = new Map<ContractLevel, number>();
    for (const r of rows) m.set(r.level, (m.get(r.level) ?? 0) + 1);
    return m;
  }, [rows]);
  const types = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(r.contractType, (m.get(r.contractType) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [rows]);

  const visible = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    const filtered = rows.filter(
      (r) =>
        (level === ALL || r.level === level) &&
        (type === ALL || r.contractType === type) &&
        (!q || r.title.toLowerCase().includes(q) || r.company.toLowerCase().includes(q)),
    );
    const get = sortValue[sort.key];
    return filtered.sort((a, b) => {
      const av = get(a);
      const bv = get(b);
      if (av == null || bv == null) {
        if (av == null && bv == null) return a.order - b.order;
        return av == null ? 1 : -1;
      }
      return (sort.dir === "desc" ? bv - av : av - bv) || a.order - b.order;
    });
  }, [rows, deferredQuery, level, type, sort]);

  const firstUnscored = sort.key === "score" ? visible.findIndex((r) => r.score == null) : -1;
  const unscoredCount = firstUnscored >= 0 ? visible.length - firstUnscored : 0;
  const filtersActive = query !== "" || level !== ALL || type !== ALL;
  const stale = query !== deferredQuery;

  const onSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === "desc" ? "asc" : "desc" } : { key, dir: "desc" }));
  const reset = () => {
    setQuery("");
    setLevel(ALL);
    setType(ALL);
  };
  const href = (id: string) => `/contracts/${id}`;

  return (
    <section aria-labelledby="queue-heading" className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/10">
      <div className="flex flex-col gap-3 border-b px-4 py-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-0.5">
          <h2 id="queue-heading" className="text-base font-semibold tracking-tight">
            Review queue
          </h2>
          <p className="text-sm text-muted-foreground">
            Ranked by provisional triage score, then medium-level evidence groups. Open a row to review the evidence.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <InputGroup className="w-full sm:w-64">
            <InputGroupAddon>
              <SearchIcon aria-hidden />
            </InputGroupAddon>
            <InputGroupInput
              type="text"
              placeholder="Search title or company"
              aria-label="Search contracts by title or company"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <InputGroupAddon align="inline-end">
                <InputGroupButton size="icon-xs" aria-label="Clear search" onClick={() => setQuery("")}>
                  <X />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
          <Select value={level} onValueChange={setLevel}>
            <SelectTrigger aria-label="Filter by triage level" className="min-w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="end">
              <SelectItem value={ALL}>All levels</SelectItem>
              {CONTRACT_LEVELS.map((l) => (
                <SelectItem key={l} value={l}>
                  <span className="flex w-full items-center justify-between gap-3">
                    {l}
                    <span className="text-muted-foreground tabular-nums">{levelCounts.get(l) ?? 0}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={type} onValueChange={setType}>
            <SelectTrigger aria-label="Filter by contract type" className="max-w-56 min-w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent position="popper" align="end" className="max-h-80">
              <SelectItem value={ALL}>All contract types</SelectItem>
              {types.map(([t, n]) => (
                <SelectItem key={t} value={t} title={t}>
                  <span className="flex w-full items-center justify-between gap-3">
                    {truncate(t, 40)}
                    <span className="text-muted-foreground tabular-nums">{n}</span>
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 px-4 py-2 text-xs text-muted-foreground">
        <span aria-live="polite" className="tabular-nums">
          {visible.length === rows.length
            ? `${rows.length} contracts`
            : `${visible.length} of ${rows.length} contracts`}
        </span>
        {filtersActive && (
          <Button variant="ghost" size="xs" onClick={reset}>
            Clear filters
          </Button>
        )}
      </div>

      <div className={cn("max-h-[68vh] overflow-auto border-t transition-opacity", stale && "opacity-70")}>
        <table className="w-full min-w-[920px] border-separate border-spacing-0 text-sm">
          <caption className="sr-only">Contracts ranked for review; select a row to open the contract.</caption>
          <thead className="text-xs text-muted-foreground [&_th]:border-b">
            <tr>
              <th scope="col" className="sticky top-0 z-10 w-12 bg-card py-2 pr-1 pl-4 text-left font-medium">
                #
              </th>
              <th scope="col" className="sticky top-0 z-10 bg-card px-3 py-2 text-left font-medium">
                Contract
              </th>
              <th scope="col" className="sticky top-0 z-10 bg-card px-3 py-2 text-left font-medium">
                Type
              </th>
              <SortHeader label="Triage" sortKey="score" sort={sort} onSort={onSort} hint="Sort by triage score" />
              <SortHeader
                label="Evidence groups"
                sortKey="medium"
                sort={sort}
                onSort={onSort}
                hint="Sort by medium-level evidence groups"
              />
              <SortHeader
                label="Needs review"
                sortKey="review"
                sort={sort}
                onSort={onSort}
                className="text-right"
                hint="Findings flagged for human review / all findings"
              />
              <th scope="col" className="sticky top-0 z-10 bg-card px-3 py-2 text-right font-medium">
                Detected
              </th>
              <SortHeader
                label="Not detected"
                sortKey="notDetected"
                sort={sort}
                onSort={onSort}
                className="pr-4"
                hint="Categories the model did not detect — review, not a penalty"
              />
            </tr>
          </thead>
          <tbody className="[&_td]:border-b [&_tr:last-child_td]:border-b-0">
            {visible.map((r, i) => (
              <QueueRowView
                key={r.id}
                row={r}
                maxGroups={maxGroups}
                href={href(r.id)}
                divider={i === firstUnscored ? unscoredCount : null}
                onOpen={() => router.push(href(r.id))}
                onPrefetch={() => router.prefetch(href(r.id))}
              />
            ))}
          </tbody>
        </table>

        {visible.length === 0 && (
          <div className="flex flex-col items-center gap-2 px-4 py-16 text-center">
            <SearchX className="size-6 text-muted-foreground" aria-hidden />
            <p className="font-medium">No contracts match</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              {level !== ALL && (levelCounts.get(level as ContractLevel) ?? 0) === 0
                ? `No contract in this run is at the ${level} level.`
                : "Try a different search term or clear the filters."}
            </p>
            <Button variant="outline" size="sm" className="mt-2" onClick={reset}>
              Clear filters
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

function QueueRowView({
  row,
  maxGroups,
  href,
  divider,
  onOpen,
  onPrefetch,
}: {
  row: QueueRow;
  maxGroups: number;
  href: string;
  divider: number | null;
  onOpen: () => void;
  onPrefetch: () => void;
}) {
  return (
    <>
      {divider != null && (
        <tr>
          <td colSpan={8} className="bg-muted/50 px-4 py-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">Not scored · {divider}</span> — no findings were eligible for
            the rubric, so these need a manual read rather than a rank.
          </td>
        </tr>
      )}
      <tr
        onClick={onOpen}
        onMouseEnter={onPrefetch}
        className="group cursor-pointer transition-colors hover:bg-muted/50"
      >
        <td className="py-2.5 pr-1 pl-4 text-xs text-muted-foreground tabular-nums">{row.rank ?? "—"}</td>
        <td className="w-[34%] min-w-60 max-w-0 px-3 py-2.5">
          <Link
            href={href}
            prefetch={false}
            onClick={(e) => e.stopPropagation()}
            title={row.title}
            className="block rounded-sm focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
          >
            <span className="block truncate font-medium group-hover:text-primary">{row.company}</span>
            <span className="block truncate text-xs text-muted-foreground">{row.title}</span>
          </Link>
        </td>
        <td className="max-w-44 px-3 py-2.5">
          <span className="block truncate text-muted-foreground" title={row.contractType}>
            {row.contractType}
          </span>
        </td>
        <td className="px-3 py-2.5">
          {row.score == null ? <ReviewRequiredBadge row={row} /> : <RiskBadge level={row.level} score={row.score} />}
        </td>
        <td className="px-3 py-2.5">
          <GroupBar row={row} max={maxGroups} />
        </td>
        <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
          {row.findingsNeedingReview}
          <span className="text-muted-foreground"> / {row.findingCount}</span>
        </td>
        <td className="px-3 py-2.5 text-right tabular-nums">{row.detectedCount}</td>
        <td className="py-2.5 pr-4 pl-3">
          <span
            className="inline-flex items-center gap-1 rounded-md border border-dashed px-1.5 py-0.5 text-xs whitespace-nowrap text-muted-foreground"
            title={`${row.notDetectedCount} categories not detected — review whether they apply`}
          >
            <span className="font-medium text-foreground tabular-nums">{row.notDetectedCount}</span> not detected —
            review
          </span>
        </td>
      </tr>
    </>
  );
}
