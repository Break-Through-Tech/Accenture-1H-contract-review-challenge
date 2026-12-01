import type { ClauseLevel, ContractDetail, EvidenceGroup, Finding } from "@/lib/types";

export const LEVEL_ORDER: ClauseLevel[] = ["High", "Medium", "Low"];
const LEVEL_RANK: Record<ClauseLevel, number> = { High: 3, Medium: 2, Low: 1 };

export function compareByRisk(a: EvidenceGroup, b: EvidenceGroup) {
  return LEVEL_RANK[b.level] - LEVEL_RANK[a.level] || b.score - a.score || a.start - b.start;
}

export interface GroupMeta {
  group: EvidenceGroup;
  findings: Finding[];
  needsReview: boolean;
  inTriage: boolean;
  excerpt: string;
}

export function buildGroupMeta(contract: ContractDetail): Map<string, GroupMeta> {
  const byIndex = new Map(contract.findings.map((f) => [f.index, f]));
  const out = new Map<string, GroupMeta>();
  for (const group of contract.groups) {
    const findings = group.findingIndices
      .map((i) => byIndex.get(i))
      .filter((f): f is Finding => !!f)
      .sort((a, b) => b.total - a.total || a.start - b.start);
    out.set(group.id, {
      group,
      findings,
      needsReview: findings.some((f) => f.needsReview),
      inTriage: findings.some((f) => f.includedInTriage),
      excerpt: snippet(contract.text, group.start, group.end, 140),
    });
  }
  return out;
}

export function snippet(text: string, start: number, end: number, max: number) {
  const s = text.slice(start, Math.min(end, start + max * 2)).replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max).trimEnd()}…` : s;
}

export function primaryFindingIndex(group: EvidenceGroup): number | null {
  return group.highestScoreFindingIndices[0] ?? group.findingIndices[0] ?? null;
}

export function isWordingSupported(status: string) {
  return status.includes("wording") && status.includes("supported");
}

export function isCategoryDefault(status: string) {
  return status.includes("default");
}

export function pct(p: number | null | undefined) {
  return p == null ? "—" : `${(p * 100).toFixed(1)}%`;
}
