"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Flag, Info, Keyboard, MousePointerClick, ShieldAlert, Target } from "lucide-react";
import { cn } from "@/lib/utils";
import { LEVEL_STYLES, humanize } from "@/lib/labels";
import type { ClauseLevel, ContractDetail, Finding } from "@/lib/types";
import { RiskBadge } from "@/components/risk-badge";
import { AiAssistant } from "@/components/copilot/ai-assistant";
import { usePublishAssistantPage } from "@/components/assistant/assistant-provider";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ClauseNavigator, DEFAULT_FILTERS, type NavigatorFilters } from "./clause-navigator";
import { DocumentViewer, type FocusRequest } from "./document-viewer";
import { FindingDetail } from "./finding-detail";
import { NotDetectedList } from "./not-detected-list";
import { LEVEL_ORDER, buildGroupMeta, compareByRisk, primaryFindingIndex } from "./utils";

type Source = "validation" | "uploaded";

export function ContractWorkspace({ contract, source = "validation" }: { contract: ContractDetail; source?: Source }) {
  return <Workspace key={contract.id} contract={contract} source={source} />;
}

function Workspace({ contract, source }: { contract: ContractDetail; source: Source }) {
  const meta = useMemo(() => buildGroupMeta(contract), [contract]);
  const findingsByIndex = useMemo(() => new Map(contract.findings.map((f) => [f.index, f])), [contract.findings]);
  const [filters, setFilters] = useState<NavigatorFilters>(DEFAULT_FILTERS);
  const searchRef = useRef<HTMLInputElement>(null);

  const all = useMemo(() => [...meta.values()], [meta]);
  const categories = useMemo(() => [...new Set(contract.groups.flatMap((g) => g.categories))].sort(), [contract.groups]);
  const levelCounts = useMemo(() => {
    const c: Record<ClauseLevel, number> = { High: 0, Medium: 0, Low: 0 };
    for (const g of contract.groups) c[g.level]++;
    return c;
  }, [contract.groups]);

  const visible = useMemo(() => {
    const q = filters.query.trim().toLowerCase();
    const list = all.filter(
      (m) =>
        filters.levels.includes(m.group.level) &&
        (filters.category === "all" || m.group.categories.includes(filters.category)) &&
        (!filters.needsReviewOnly || m.needsReview) &&
        (!filters.triageOnly || m.inTriage) &&
        (!q || m.group.categories.some((c) => c.toLowerCase().includes(q))),
    );
    return list.sort((a, b) => (filters.sort === "risk" ? compareByRisk(a.group, b.group) : a.group.start - b.group.start));
  }, [all, filters]);
  const visibleIds = useMemo(() => new Set(visible.map((m) => m.group.id)), [visible]);

  const [selection, setSelection] = useState<{ groupId: string | null; findingIndex: number | null }>(() => {
    const first = [...contract.groups].sort(compareByRisk)[0];
    return { groupId: first?.id ?? null, findingIndex: first ? primaryFindingIndex(first) : null };
  });
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);

  const selectGroup = (groupId: string, scroll: boolean, findingIndex?: number) => {
    const g = meta.get(groupId);
    if (!g) return;
    setSelection({ groupId, findingIndex: findingIndex ?? primaryFindingIndex(g.group) });
    if (scroll) setFocusRequest((prev) => ({ groupId, nonce: (prev?.nonce ?? 0) + 1 }));
  };

  const step = (delta: 1 | -1) => {
    if (!visible.length) return;
    const i = visible.findIndex((m) => m.group.id === selection.groupId);
    const next = i < 0 ? (delta > 0 ? 0 : visible.length - 1) : Math.min(visible.length - 1, Math.max(0, i + delta));
    if (next !== i) selectGroup(visible[next].group.id, true);
  };

  const onGlobalKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest("[role=combobox],[role=listbox],[role=menu],[role=dialog]")))
      return;
    if (e.key === "j" || e.key === "k") {
      e.preventDefault();
      step(e.key === "j" ? 1 : -1);
    } else if (e.key === "/") {
      e.preventDefault();
      searchRef.current?.focus();
    }
  });
  useEffect(() => {
    const handler = (e: KeyboardEvent) => onGlobalKey(e);
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const selectedMeta = selection.groupId ? meta.get(selection.groupId) : undefined;
  const selectedFinding: Finding | null =
    selection.findingIndex != null ? (findingsByIndex.get(selection.findingIndex) ?? null) : null;
  const excerpt = selectedFinding
    ? contract.text.slice(selectedFinding.start, selectedFinding.end)
    : selectedMeta
      ? contract.text.slice(selectedMeta.group.start, selectedMeta.group.end)
      : null;
  const ungrouped = useMemo(() => contract.findings.filter((f) => f.groupId == null).length, [contract.findings]);
  const presentLevels = LEVEL_ORDER.filter((l) => levelCounts[l] > 0);
  const assistantDetails = useMemo(
    () => describeForAssistant(contract, source, selectedFinding, excerpt),
    [contract, source, selectedFinding, excerpt],
  );
  usePublishAssistantPage(contract.company || contract.title, assistantDetails);

  return (
    <div className="flex min-h-0 flex-1 flex-col xl:max-h-svh">
      <HeaderStrip contract={contract} source={source} />

      <div className="grid min-h-0 flex-1 grid-cols-1 xl:grid-cols-[248px_minmax(0,1fr)_340px] 2xl:grid-cols-[280px_minmax(0,1fr)_400px] xl:grid-rows-[minmax(0,1fr)]">
        <aside aria-label="Clause navigator" className="flex min-h-0 flex-col border-b bg-muted/25 xl:border-r xl:border-b-0">
          <ClauseNavigator
            ref={searchRef}
            items={visible}
            totalGroups={all.length}
            levelCounts={levelCounts}
            categories={categories}
            filters={filters}
            onFiltersChange={setFilters}
            selectedGroupId={selection.groupId}
            selectedFindingIndex={selection.findingIndex}
            onSelectGroup={(id) => selectGroup(id, true)}
            onSelectFinding={(gid, fi) => selectGroup(gid, true, fi)}
            onStep={step}
          />
          {ungrouped > 0 && (
            <p className="border-t px-3 py-2 text-[11px] leading-relaxed text-muted-foreground">
              <span className="tabular-nums">{ungrouped}</span> further candidate finding{ungrouped === 1 ? " was" : "s were"} not
              grouped as evidence and {ungrouped === 1 ? "is" : "are"} not highlighted.
            </p>
          )}
          <NotDetectedList items={contract.notDetected} />
        </aside>

        <section aria-label="Document" className="flex min-h-0 flex-col">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b px-4 py-2 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">Document</span>
            <span className="tabular-nums">{contract.text.length.toLocaleString("en-US")} characters</span>
            {presentLevels.map((l) => (
              <span key={l} className="inline-flex items-center gap-1.5">
                <span className={cn("h-2.5 w-4 rounded-[3px] border-b-2", LEVEL_STYLES[l].bg, LEVEL_STYLES[l].border)} />
                {l}
              </span>
            ))}
            <span className="ml-auto hidden items-center gap-1 sm:inline-flex">
              <MousePointerClick className="size-3.5" /> Click a highlight to inspect
            </span>
          </div>
          {contract.text ? (
            <DocumentViewer
              text={contract.text}
              groups={contract.groups}
              selectedGroupId={selection.groupId}
              focusRequest={focusRequest}
              visibleGroupIds={visibleIds}
              onSelectGroup={selectGroup}
            />
          ) : (
            <p className="p-10 text-center text-sm text-muted-foreground">No contract text available.</p>
          )}
        </section>

        <aside aria-label="Finding detail" className="min-h-0 space-y-6 overflow-y-auto border-t p-4 xl:border-t-0 xl:border-l">
          {selectedMeta ? (
            <FindingDetail
              group={selectedMeta.group}
              findings={selectedMeta.findings}
              finding={selectedFinding}
              onSelectFinding={(i) => setSelection((s) => ({ ...s, findingIndex: i }))}
            />
          ) : (
            <EmptyDetail hasGroups={all.length > 0} />
          )}
          <AiAssistant
            contractId={contract.id}
            contractTitle={contract.title}
            contractType={contract.contractType}
            finding={selectedFinding}
            excerpt={excerpt}
          />
        </aside>
      </div>
    </div>
  );
}

function HeaderStrip({ contract, source }: { contract: ContractDetail; source: Source }) {
  const t = contract.triage;
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b bg-card/60 px-6 py-3">
      <div className="min-w-0 flex-1 basis-80">
        <div className="flex items-center gap-2">
          <h2 className="truncate text-base font-semibold tracking-tight">{contract.company}</h2>
          <span className="shrink-0 rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground">
            {source === "uploaded" ? "Uploaded · analyzed now" : "CUAD validation"}
          </span>
        </div>
        <p className="truncate text-sm text-muted-foreground">
          {contract.contractType}
          <span className="mx-1.5" aria-hidden>
            ·
          </span>
          <span className="font-mono text-[11px]" title={contract.title}>
            {contract.title}
          </span>
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">Triage</span>
          <RiskBadge level={t.level} score={t.score} />
        </div>
        <div className="flex items-center gap-3 text-xs tabular-nums" aria-label="Evidence groups by level">
          {LEVEL_ORDER.map((l) => {
            const n = l === "High" ? t.highGroups : l === "Medium" ? t.mediumGroups : t.lowGroups;
            return (
              <span key={l} className={cn("inline-flex items-center gap-1.5", n === 0 && "text-muted-foreground")}>
                <span className={cn("size-1.5 rounded-full", LEVEL_STYLES[l].dot, n === 0 && "opacity-40")} />
                {n} {l.toLowerCase()}
              </span>
            );
          })}
        </div>
        <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
          <Target className="size-3.5" />
          <span className="tabular-nums">{contract.findingsInTriage}</span> in triage
        </span>
        {t.needsReview && (
          <Tooltip>
            <TooltipTrigger asChild>
              <span tabIndex={0} className="inline-flex items-center gap-1 rounded-full bg-risk-review-bg px-2 py-0.5 text-xs font-medium text-risk-review">
                <Flag className="size-3" /> Needs human review
              </span>
            </TooltipTrigger>
            <TooltipContent>
              {humanize(t.assessmentStatus)} · <span className="tabular-nums">{contract.findingsNeedingReview}</span> findings flagged
            </TooltipContent>
          </Tooltip>
        )}
      </div>

      <div className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <ShieldAlert className="size-3.5" />
          Provisional heuristic risk, not human-reviewed and not legal advice. Model probability indicates clause presence, not risk.
        </span>
        <span className="ml-auto hidden items-center gap-1.5 xl:inline-flex">
          <Keyboard className="size-3.5" />
          <Kbd>j</Kbd>
          <Kbd>k</Kbd> move between groups · <Kbd>/</Kbd> search
        </span>
      </div>
    </div>
  );
}

function Kbd({ children }: { children: string }) {
  return <kbd className="rounded border bg-muted px-1 font-mono text-[10px] text-foreground/80">{children}</kbd>;
}

function EmptyDetail({ hasGroups }: { hasGroups: boolean }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center">
      <Info className="size-5 text-muted-foreground" />
      <p className="text-sm font-medium">{hasGroups ? "Select an evidence group" : "No evidence groups"}</p>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {hasGroups
          ? "Choose a group in the navigator or click a highlight in the document to see its four-signal breakdown."
          : "No clause evidence was grouped for this contract. Review the full text and the not-detected categories."}
      </p>
    </div>
  );
}

const clip = (s: string, n: number) => {
  const flat = s.replace(/\s+/g, " ").trim();
  return flat.length > n ? `${flat.slice(0, n)}…` : flat;
};

/** Plain-text summary of the open contract for the site-wide assistant (capped server-side at 8,000 chars). */
function describeForAssistant(contract: ContractDetail, source: Source, finding: Finding | null, excerpt: string | null): string {
  const t = contract.triage;
  const groups = [...contract.groups]
    .sort(compareByRisk)
    .slice(0, 20)
    .map((g) => `- ${g.level} ${g.score}/8: ${g.categories.join(", ")} — "${clip(contract.text.slice(g.start, g.end), 160)}"`);
  const lines = [
    `Contract open in the copilot: ${contract.title}`,
    `Company: ${contract.company}; type: ${contract.contractType}; source: ${source === "uploaded" ? "uploaded by the user and analyzed just now" : "CUAD validation set"}; ${contract.text.length.toLocaleString("en-US")} characters.`,
    `Triage: ${t.level}${t.score == null ? "" : ` ${t.score}/8`}; evidence groups high ${t.highGroups}, medium ${t.mediumGroups}, low ${t.lowGroups}; ${t.findingCount} findings.`,
    `Detected categories: ${contract.detectedCategories.join(", ") || "none"}.`,
    `Not detected (listed for review, not a penalty): ${contract.notDetected.map((n) => n.category).join(", ") || "none"}.`,
    `Evidence groups, riskiest first (${contract.groups.length} total, up to 20 shown):`,
    ...groups,
  ];
  if (finding) {
    const signals = (["severity", "scope", "imbalance", "exposure"] as const).map((s) => `${s} ${finding.signals[s]}/2`).join(", ");
    lines.push(
      `Clause the user has selected: ${humanize(finding.category)} — ${finding.level} ${finding.total}/8 (${signals}); needs review: ${finding.needsReview ? "yes" : "no"}.`,
      `Selected clause text: "${clip(excerpt ?? "", 1200)}"`,
    );
  }
  return lines.join("\n");
}
