import type { ClauseLevel, RuleMatch, Signal } from "@/lib/types";

export type AiSource = "claude" | "fallback";

export type AiReason =
  | "ok"
  | "cached"
  | "not_configured"
  | "rate_limited"
  | "budget_exhausted"
  | "upstream_rate_limited"
  | "upstream_error"
  | "auth_error"
  | "connection_error"
  | "bad_request"
  | "refusal"
  | "error";

export const AI_SOURCE_HEADER = "X-AI-Source";
export const AI_REASON_HEADER = "X-AI-Reason";

export type FindingRuleMatch = Pick<RuleMatch, "rule_id" | "signal" | "status" | "quote" | "explanation" | "final_score">;

export interface FindingInput {
  index: number;
  evidenceId: string;
  category: string;
  signals: Record<Signal, number>;
  signalStatus: Record<Signal, string>;
  total: number;
  level: ClauseLevel;
  localization: string;
  needsReview: boolean;
  reviewReasons: string[];
  limitations: string[];
  ruleMatches: FindingRuleMatch[];
}

export interface AssistantContext {
  contractId: string;
  contractTitle: string;
  contractType: string;
  finding: FindingInput;
  excerpt: string;
  excerptTruncated: boolean;
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

/** What the site-wide assistant knows about the page the user is on. `details` is plain text built in the browser. */
export interface PageContext {
  path: string;
  label: string;
  details: string;
}
