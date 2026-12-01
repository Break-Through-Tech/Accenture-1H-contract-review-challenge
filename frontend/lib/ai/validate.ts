import "server-only";
import { SIGNALS, type ClauseLevel, type Signal } from "@/lib/types";
import type { AssistantContext, ChatTurn, FindingInput, FindingRuleMatch, PageContext } from "./types";

export const MAX_EXCERPT_CHARS = 6000;
export const MAX_CHAT_TURNS = 6;
export const MAX_TURN_CHARS = 1000;

const LEVELS: ClauseLevel[] = ["Low", "Medium", "High"];

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function str(v: unknown, max: number): string | null {
  return typeof v === "string" ? v.slice(0, max) : null;
}

function num(v: unknown, min: number, max: number): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : null;
}

function strList(v: unknown, maxItems: number, maxLen: number): string[] | null {
  if (!Array.isArray(v)) return null;
  return v.filter((x): x is string => typeof x === "string").slice(0, maxItems).map((x) => x.slice(0, maxLen));
}

function parseFinding(v: unknown): Result<FindingInput> {
  if (!isObject(v)) return { ok: false, error: "finding must be an object" };
  const category = str(v.category, 120);
  const total = num(v.total, 0, 8);
  const level = LEVELS.find((l) => l === v.level);
  const index = num(v.index, 0, 1e6);
  const evidenceId = str(v.evidenceId, 100);
  if (!category || total === null || !level || index === null || evidenceId === null) {
    return { ok: false, error: "finding is missing category, total, level, index, or evidenceId" };
  }
  if (!isObject(v.signals) || !isObject(v.signalStatus)) {
    return { ok: false, error: "finding.signals and finding.signalStatus must be objects" };
  }
  const signals = {} as Record<Signal, number>;
  const signalStatus = {} as Record<Signal, string>;
  for (const s of SIGNALS) {
    const value = num(v.signals[s], 0, 2);
    if (value === null) return { ok: false, error: `finding.signals.${s} must be 0–2` };
    signals[s] = value;
    signalStatus[s] = str(v.signalStatus[s], 60) ?? "unknown";
  }
  const ruleMatches: FindingRuleMatch[] = Array.isArray(v.ruleMatches)
    ? v.ruleMatches.filter(isObject).slice(0, 5).map((r) => ({
        rule_id: str(r.rule_id, 80) ?? "",
        signal: SIGNALS.find((s) => s === r.signal) ?? "severity",
        status: str(r.status, 60) ?? "",
        quote: str(r.quote, 400) ?? "",
        explanation: str(r.explanation, 400) ?? "",
        final_score: num(r.final_score, 0, 2) ?? 0,
      }))
    : [];
  return {
    ok: true,
    value: {
      index,
      evidenceId,
      category,
      signals,
      signalStatus,
      total,
      level,
      localization: str(v.localization, 60) ?? "unknown",
      needsReview: v.needsReview === true,
      reviewReasons: strList(v.reviewReasons, 12, 100) ?? [],
      limitations: strList(v.limitations, 12, 100) ?? [],
      ruleMatches,
    },
  };
}

export function parseContext(body: unknown): Result<AssistantContext> {
  if (!isObject(body)) return { ok: false, error: "body must be a JSON object" };
  const contractId = str(body.contractId, 200);
  if (!contractId) return { ok: false, error: "contractId is required" };
  const finding = parseFinding(body.finding);
  if (!finding.ok) return finding;
  if (body.excerpt !== null && body.excerpt !== undefined && typeof body.excerpt !== "string") {
    return { ok: false, error: "excerpt must be a string" };
  }
  const rawExcerpt = typeof body.excerpt === "string" ? body.excerpt.trim() : "";
  return {
    ok: true,
    value: {
      contractId,
      contractTitle: str(body.contractTitle, 300) ?? "",
      contractType: str(body.contractType, 200) ?? "",
      finding: finding.value,
      excerpt: rawExcerpt.slice(0, MAX_EXCERPT_CHARS),
      excerptTruncated: rawExcerpt.length > MAX_EXCERPT_CHARS,
    },
  };
}

export function parseMessages(v: unknown): Result<ChatTurn[]> {
  if (!Array.isArray(v) || v.length === 0) return { ok: false, error: "messages must be a non-empty array" };
  const turns: ChatTurn[] = [];
  for (const m of v.slice(-MAX_CHAT_TURNS)) {
    if (!isObject(m) || (m.role !== "user" && m.role !== "assistant") || typeof m.content !== "string") {
      return { ok: false, error: "each message needs role user|assistant and string content" };
    }
    const content = m.content.trim().slice(0, MAX_TURN_CHARS);
    if (content) turns.push({ role: m.role, content });
  }
  while (turns.length && turns[0].role !== "user") turns.shift();
  if (!turns.length || turns[turns.length - 1].role !== "user") {
    return { ok: false, error: "the last message must be a non-empty user question" };
  }
  return { ok: true, value: turns };
}

export const MAX_PAGE_DETAILS_CHARS = 8000;

export function parsePageContext(v: unknown): Result<PageContext> {
  if (!isObject(v)) return { ok: false, error: "page must be an object" };
  const path = str(v.path, 200);
  if (!path) return { ok: false, error: "page.path is required" };
  return { ok: true, value: { path, label: str(v.label, 200) ?? "", details: str(v.details, MAX_PAGE_DETAILS_CHARS) ?? "" } };
}
