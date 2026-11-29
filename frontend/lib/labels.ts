import type { ContractLevel } from "./types";

export const LEVEL_STYLES: Record<ContractLevel, { text: string; bg: string; dot: string; border: string }> = {
  Low: { text: "text-risk-low", bg: "bg-risk-low-bg", dot: "bg-risk-low", border: "border-risk-low" },
  Medium: { text: "text-risk-medium", bg: "bg-risk-medium-bg", dot: "bg-risk-medium", border: "border-risk-medium" },
  High: { text: "text-risk-high", bg: "bg-risk-high-bg", dot: "bg-risk-high", border: "border-risk-high" },
  "Review Required": { text: "text-risk-review", bg: "bg-risk-review-bg", dot: "bg-risk-review", border: "border-risk-review" },
};

export const SIGNAL_LABELS = {
  severity: { label: "Severity", hint: "How serious the consequences could be" },
  scope: { label: "Scope", hint: "How broad the rights or obligations are" },
  imbalance: { label: "Imbalance", hint: "Whether the clause favors one party" },
  exposure: { label: "Exposure", hint: "Potential financial or legal exposure" },
} as const;

export const SIGNAL_STATUS_LABELS: Record<string, string> = {
  unverified_default: "Category default",
  deferred_for_review: "Deferred for review",
  wording_supported: "Supported by wording",
  wording_rule_supported: "Supported by wording",
  profile_default_unverified: "Category default",
};

export const LOCALIZATION_LABELS: Record<string, string> = {
  heuristic_passage: "Located passage",
  chunk_fallback: "Whole chunk (not located)",
  heading_only: "Heading only",
  incomplete_provision: "Incomplete provision",
  table_of_contents: "Table of contents",
};

export function humanize(code: string): string {
  const s = code.replace(/[_:]+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export const BUCKETS = "0–2 Low · 3–5 Medium · 6–8 High";
