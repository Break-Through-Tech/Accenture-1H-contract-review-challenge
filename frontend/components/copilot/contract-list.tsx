"use client";

import Link from "next/link";
import { useDeferredValue, useMemo, useState } from "react";
import { ChevronRight, FileText, Search } from "lucide-react";
import { RiskBadge } from "@/components/risk-badge";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { ContractLevel, ContractSummary } from "@/lib/types";

type Sort = "risk" | "company" | "length";
const LEVEL_RANK: Record<ContractLevel, number> = { High: 4, "Review Required": 3, Medium: 2, Low: 1 };

export function ContractList({ contracts }: { contracts: ContractSummary[] }) {
  const [query, setQuery] = useState("");
  const [level, setLevel] = useState<string>("all");
  const [sort, setSort] = useState<Sort>("risk");
  const q = useDeferredValue(query.trim().toLowerCase());

  const levels = useMemo(() => {
    const counts = new Map<ContractLevel, number>();
    for (const c of contracts) counts.set(c.triage.level, (counts.get(c.triage.level) ?? 0) + 1);
    return [...counts.entries()].sort((a, b) => LEVEL_RANK[b[0]] - LEVEL_RANK[a[0]]);
  }, [contracts]);

  const visible = useMemo(() => {
    const list = contracts.filter((c) => {
      if (level !== "all" && c.triage.level !== level) return false;
      if (!q) return true;
      return (
        c.title.toLowerCase().includes(q) ||
        c.company.toLowerCase().includes(q) ||
        c.contractType.toLowerCase().includes(q) ||
        c.detectedCategories.some((d) => d.toLowerCase().includes(q))
      );
    });
    return list.sort((a, b) => {
      if (sort === "company") return a.company.localeCompare(b.company);
      if (sort === "length") return b.characters - a.characters;
      return (
        LEVEL_RANK[b.triage.level] - LEVEL_RANK[a.triage.level] ||
        (b.triage.score ?? -1) - (a.triage.score ?? -1) ||
        b.triage.mediumGroups - a.triage.mediumGroups ||
        a.company.localeCompare(b.company)
      );
    });
  }, [contracts, level, q, sort]);

  return (
    <div className="mx-auto w-full max-w-7xl space-y-5 px-6 py-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <InputGroup className="lg:max-w-sm">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search company, type, title or clause category"
            aria-label="Search contracts"
          />
        </InputGroup>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          spacing={0}
          value={level}
          onValueChange={(v) => setLevel(v || "all")}
          aria-label="Filter by contract triage level"
        >
          <ToggleGroupItem value="all" className="px-3">
            All <span className="tabular-nums text-muted-foreground">{contracts.length}</span>
          </ToggleGroupItem>
          {levels.map(([l, n]) => (
            <ToggleGroupItem key={l} value={l} className="px-3">
              {l} <span className="tabular-nums text-muted-foreground">{n}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="flex items-center gap-2 lg:ml-auto">
          <span className="text-sm text-muted-foreground">Sort</span>
          <Select value={sort} onValueChange={(v) => setSort(v as Sort)}>
            <SelectTrigger size="sm" className="w-40" aria-label="Sort contracts">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="risk">Triage level</SelectItem>
              <SelectItem value="company">Company A–Z</SelectItem>
              <SelectItem value="length">Longest first</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <p className="text-sm text-muted-foreground" aria-live="polite">
        Showing <span className="tabular-nums font-medium text-foreground">{visible.length}</span> of{" "}
        <span className="tabular-nums">{contracts.length}</span> validation contracts
      </p>

      {visible.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed py-16 text-center">
          <Search className="size-5 text-muted-foreground" />
          <p className="font-medium">No contracts match</p>
          <p className="text-sm text-muted-foreground">Try a different search term or level filter.</p>
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visible.map((c) => (
            <li key={c.id}>
              <ContractCard contract={c} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ContractCard({ contract: c }: { contract: ContractSummary }) {
  const t = c.triage;
  return (
    <Link
      href={`/contracts/${c.id}`}
      className="group flex h-full flex-col gap-3 rounded-xl border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <FileText className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium leading-tight">{c.company}</p>
          <p className="mt-0.5 truncate text-sm text-muted-foreground">{c.contractType}</p>
        </div>
        <RiskBadge level={t.level} score={t.score} />
      </div>
      <p className="line-clamp-2 break-all font-mono text-[11px] leading-relaxed text-muted-foreground/80" title={c.title}>
        {c.title}
      </p>
      <dl className="mt-auto grid grid-cols-3 gap-2 border-t pt-3 text-xs">
        <Stat label="Evidence groups" value={t.groupCount} />
        <Stat label="In triage" value={c.findingsInTriage} />
        <Stat label="Need review" value={c.findingsNeedingReview} />
      </dl>
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span className="tabular-nums">
          {t.mediumGroups} medium · {t.lowGroups} low · {(c.characters / 1000).toFixed(0)}k chars
        </span>
        <ChevronRight className="size-4 transition-transform group-hover:translate-x-0.5" />
      </div>
    </Link>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium tabular-nums">{value}</dd>
    </div>
  );
}
