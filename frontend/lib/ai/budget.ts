import "server-only";
import { createHash } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";

// Haiku 5.5 rates for prompts <= 100K tokens; inputs here are capped far below that.
const INPUT_USD_PER_TOKEN = 0.1 / 1_000_000;
const OUTPUT_USD_PER_TOKEN = 0.5 / 1_000_000;

function envNumber(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export const aiConfig = {
  spendCapUsd: () => envNumber("AI_SPEND_CAP_USD", 5),
  ratePerMin: () => Math.floor(envNumber("AI_RATE_LIMIT_PER_MIN", 10)),
  maxOutputTokens: () => Math.floor(envNumber("AI_MAX_OUTPUT_TOKENS", 400)),
};

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  return forwarded?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
}

const WINDOW_MS = 60_000;
const MAX_TRACKED_IPS = 5000;
const hits = new Map<string, number[]>();

export function takeRateLimit(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= aiConfig.ratePerMin()) {
    hits.set(ip, recent);
    return false;
  }
  recent.push(now);
  hits.delete(ip);
  hits.set(ip, recent);
  if (hits.size > MAX_TRACKED_IPS) {
    const oldest = hits.keys().next().value;
    if (oldest !== undefined) hits.delete(oldest);
  }
  return true;
}

// In-memory and per server instance: it resets on restart and is not shared across
// serverless instances. The Anthropic Console workspace spend limit is the real hard cap;
// this meter only keeps a single instance from burning through it.
let spentUsd = 0;
let reservedUsd = 0;

export interface Reservation {
  estimateUsd: number;
  settled: boolean;
}

export function estimateCostUsd(inputChars: number, maxOutputTokens: number): number {
  // ~3 chars/token over-estimates tokens for English legal text, which keeps the reservation conservative.
  return Math.ceil(inputChars / 3) * INPUT_USD_PER_TOKEN + maxOutputTokens * OUTPUT_USD_PER_TOKEN;
}

export function usageCostUsd(usage: Anthropic.Usage): number {
  const input =
    usage.input_tokens + (usage.cache_creation_input_tokens ?? 0) * 1.25 + (usage.cache_read_input_tokens ?? 0) * 0.1;
  return input * INPUT_USD_PER_TOKEN + usage.output_tokens * OUTPUT_USD_PER_TOKEN;
}

export function reserveSpend(estimateUsd: number): Reservation | null {
  if (spentUsd + reservedUsd + estimateUsd > aiConfig.spendCapUsd()) return null;
  reservedUsd += estimateUsd;
  return { estimateUsd, settled: false };
}

/** Pass `null` usage when the outcome is unknown (e.g. aborted mid-stream) to charge the full estimate. */
export function settleSpend(reservation: Reservation, actualUsd: number | null): void {
  if (reservation.settled) return;
  reservation.settled = true;
  reservedUsd = Math.max(0, reservedUsd - reservation.estimateUsd);
  spentUsd += actualUsd ?? reservation.estimateUsd;
}

const CACHE_MAX = 300;
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const cache = new Map<string, { text: string; at: number }>();

export function cacheKey(parts: unknown[]): string {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

export function cacheGet(key: string): string | null {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.at > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  cache.delete(key);
  cache.set(key, entry);
  return entry.text;
}

export function cacheSet(key: string, text: string): void {
  cache.delete(key);
  cache.set(key, { text, at: Date.now() });
  while (cache.size > CACHE_MAX) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}
