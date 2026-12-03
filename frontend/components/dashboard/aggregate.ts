import { SIGNALS, type ContractDetail, type ContractLevel, type ContractSummary, type Signal } from "@/lib/types";
import { SIGNAL_LABELS, SIGNAL_STATUS_LABELS } from "@/lib/labels";

export const CONTRACT_LEVELS: ContractLevel[] = ["Low", "Medium", "High", "Review Required"];

export interface QueueRow {
  id: string;
  title: string;
  company: string;
  contractType: string;
  score: number | null;
  level: ContractLevel;
  mediumGroups: number;
  lowGroups: number;
  highGroups: number;
  groupCount: number;
  findingCount: number;
  findingsInTriage: number;
  findingsNeedingReview: number;
  detectedCount: number;
  notDetectedCount: number;
  rank: number | null;
  order: number;
}

export interface Kpis {
  contracts: number;
  levels: Record<ContractLevel, number>;
  findings: number;
  findingsNeedingReview: number;
  groups: number;
  groupsNeedingReview: number;
  signals: number;
  wordingSupportedSignals: number;
}

export type StatusBucket = "default" | "deferred" | "wording" | "other";

export interface SignalStatusRow {
  signal: Signal;
  label: string;
  default: number;
  deferred: number;
  wording: number;
  other: number;
}

export interface TypeRow {
  type: string;
  count: number;
  avgMedium: number;
}

export interface DashboardData {
  rows: QueueRow[];
  kpis: Kpis;
  levelDistribution: { level: ContractLevel; count: number }[];
  totalDistribution: { total: number; count: number; bucket: "Low" | "Medium" | "High" }[];
  signalStatus: SignalStatusRow[];
  statusLabels: Record<StatusBucket, string>;
  contractTypes: TypeRow[];
  otherTypes: { types: number; contracts: number };
}

export const STATUS_LABELS: Record<StatusBucket, string> = {
  default: SIGNAL_STATUS_LABELS.unverified_default,
  deferred: SIGNAL_STATUS_LABELS.deferred_for_review,
  wording: SIGNAL_STATUS_LABELS.wording_rule_supported,
  other: "Other status",
};

function statusBucket(status: string): StatusBucket {
  const label = SIGNAL_STATUS_LABELS[status];
  const match = (Object.keys(STATUS_LABELS) as StatusBucket[]).find((b) => b !== "other" && STATUS_LABELS[b] === label);
  return match ?? "other";
}

function bucketFor(total: number): "Low" | "Medium" | "High" {
  return total <= 2 ? "Low" : total <= 5 ? "Medium" : "High";
}

function compareDefault(a: ContractSummary, b: ContractSummary) {
  const as = a.triage.score;
  const bs = b.triage.score;
  if (as == null && bs != null) return 1;
  if (bs == null && as != null) return -1;
  return (
    (bs ?? 0) - (as ?? 0) ||
    b.triage.highGroups - a.triage.highGroups ||
    b.triage.mediumGroups - a.triage.mediumGroups ||
    b.findingsNeedingReview - a.findingsNeedingReview ||
    a.title.localeCompare(b.title)
  );
}

export function buildDashboard(contracts: ContractSummary[], details: ContractDetail[], topTypes = 8): DashboardData {
  const ordered = [...contracts].sort(compareDefault);
  let rank = 0;
  const rows: QueueRow[] = ordered.map((c, order) => ({
    id: c.id,
    title: c.title,
    company: c.company,
    contractType: c.contractType,
    score: c.triage.score,
    level: c.triage.level,
    mediumGroups: c.triage.mediumGroups,
    lowGroups: c.triage.lowGroups,
    highGroups: c.triage.highGroups,
    groupCount: c.triage.groupCount,
    findingCount: c.triage.findingCount,
    findingsInTriage: c.findingsInTriage,
    findingsNeedingReview: c.findingsNeedingReview,
    detectedCount: c.detectedCategories.length,
    notDetectedCount: c.notDetectedCount,
    rank: c.triage.score == null ? null : ++rank,
    order,
  }));

  const levels = Object.fromEntries(CONTRACT_LEVELS.map((l) => [l, 0])) as Record<ContractLevel, number>;
  for (const c of contracts) levels[c.triage.level] = (levels[c.triage.level] ?? 0) + 1;

  const totals = new Array<number>(9).fill(0);
  const status = Object.fromEntries(
    SIGNALS.map((s) => [s, { signal: s, label: SIGNAL_LABELS[s].label, default: 0, deferred: 0, wording: 0, other: 0 }]),
  ) as Record<Signal, SignalStatusRow>;
  let findings = 0;
  let findingsNeedingReview = 0;
  let groups = 0;
  let groupsNeedingReview = 0;
  let signals = 0;

  for (const d of details) {
    const byIndex = new Map(d.findings.map((f) => [f.index, f]));
    for (const f of d.findings) {
      findings++;
      if (f.needsReview) findingsNeedingReview++;
      if (f.total >= 0 && f.total <= 8) totals[Math.round(f.total)]++;
      for (const s of SIGNALS) {
        const st = f.signalStatus[s];
        if (st == null) continue;
        signals++;
        status[s][statusBucket(st)]++;
      }
    }
    for (const g of d.groups) {
      groups++;
      if (g.findingIndices.some((i) => byIndex.get(i)?.needsReview)) groupsNeedingReview++;
    }
  }

  const typeMap = new Map<string, { count: number; medium: number }>();
  for (const c of contracts) {
    const t = typeMap.get(c.contractType) ?? { count: 0, medium: 0 };
    t.count++;
    t.medium += c.triage.mediumGroups;
    typeMap.set(c.contractType, t);
  }
  const allTypes = [...typeMap.entries()]
    .map(([type, t]) => ({ type, count: t.count, avgMedium: t.medium / t.count }))
    .sort((a, b) => b.count - a.count || b.avgMedium - a.avgMedium || a.type.localeCompare(b.type));
  const top = allTypes.slice(0, topTypes);
  const rest = allTypes.slice(topTypes);

  return {
    rows,
    kpis: {
      contracts: contracts.length,
      levels,
      findings,
      findingsNeedingReview,
      groups,
      groupsNeedingReview,
      signals,
      wordingSupportedSignals: SIGNALS.reduce((n, s) => n + status[s].wording, 0),
    },
    levelDistribution: CONTRACT_LEVELS.map((level) => ({ level, count: levels[level] })),
    totalDistribution: totals.map((count, total) => ({ total, count, bucket: bucketFor(total) })),
    signalStatus: SIGNALS.map((s) => status[s]),
    statusLabels: STATUS_LABELS,
    contractTypes: top,
    otherTypes: { types: rest.length, contracts: rest.reduce((n, t) => n + t.count, 0) },
  };
}
