import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { AI_MODEL, aiEnabled, getClient } from "./client";
import {
  aiConfig,
  cacheGet,
  cacheKey,
  cacheSet,
  clientIp,
  estimateCostUsd,
  reserveSpend,
  settleSpend,
  takeRateLimit,
  usageCostUsd,
} from "./budget";
import { DISCLAIMER } from "./fallback";
import { AI_REASON_HEADER, AI_SOURCE_HEADER, type AiReason, type AiSource, type ChatTurn } from "./types";

export function textResponse(body: string | ReadableStream<Uint8Array>, source: AiSource, reason: AiReason, status = 200) {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      [AI_SOURCE_HEADER]: source,
      [AI_REASON_HEADER]: reason,
    },
  });
}

export function jsonError(error: string, status = 400) {
  return Response.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

function errorReason(err: unknown): AiReason {
  if (err instanceof Anthropic.RateLimitError) return "upstream_rate_limited";
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return "auth_error";
  if (err instanceof Anthropic.BadRequestError || err instanceof Anthropic.NotFoundError) return "bad_request";
  if (err instanceof Anthropic.APIConnectionError) return "connection_error";
  if (err instanceof Anthropic.InternalServerError) return "upstream_error";
  if (err instanceof Anthropic.APIError) return "upstream_error";
  return "error";
}

function logError(route: string, err: unknown) {
  if (err instanceof Anthropic.APIError) {
    console.warn(`[ai:${route}] ${err.constructor.name} status=${err.status ?? "-"} request_id=${err.requestID ?? "-"}`);
  } else {
    console.warn(`[ai:${route}] ${err instanceof Error ? err.name : "unknown error"}`);
  }
}

interface RunOptions {
  request: Request;
  route: "explain" | "chat" | "assistant";
  /** Identifies the grounding context in the response cache key. */
  cacheScope: unknown[];
  system: string;
  messages: ChatTurn[];
  fallback: (reason: AiReason) => string;
  maxTokens?: number;
}

export async function runAssistant({ request, route, cacheScope, system, messages, fallback, maxTokens: maxTokensOverride }: RunOptions): Promise<Response> {
  const key = cacheKey([route, ...cacheScope, messages]);
  const cached = cacheGet(key);
  if (cached) return textResponse(cached, "claude", "cached");

  if (!aiEnabled()) return textResponse(fallback("not_configured"), "fallback", "not_configured");
  if (!takeRateLimit(clientIp(request))) return textResponse(fallback("rate_limited"), "fallback", "rate_limited", 429);

  const maxTokens = maxTokensOverride ?? aiConfig.maxOutputTokens();
  const inputChars = system.length + messages.reduce((n, m) => n + m.content.length, 0);
  const reservation = reserveSpend(estimateCostUsd(inputChars, maxTokens));
  if (!reservation) return textResponse(fallback("budget_exhausted"), "fallback", "budget_exhausted", 429);

  const stream = getClient().messages.stream(
    { model: AI_MODEL, max_tokens: maxTokens, system, messages, thinking: { type: "disabled" }, output_config: { effort: "low" } },
    { signal: request.signal },
  );
  // Subscribe before awaiting the connection so no early events are dropped.
  const events = stream[Symbol.asyncIterator]();

  try {
    await stream.withResponse();
  } catch (err) {
    settleSpend(reservation, 0);
    const reason = errorReason(err);
    logError(route, err);
    return textResponse(fallback(reason), "fallback", reason);
  }

  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          // The client went away; the stream is already closed.
        }
      };
      let text = "";
      let usageUsd: number | null = null;
      try {
        for (let r = await events.next(); !r.done; r = await events.next()) {
          const event = r.value;
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            text += event.delta.text;
            send(event.delta.text);
          }
        }
        const final = await stream.finalMessage();
        usageUsd = usageCostUsd(final.usage);

        if (!text.trim()) {
          const why = final.stop_reason === "refusal" ? "refusal" : "error";
          send(`The AI returned no answer, so here is the offline explanation instead.\n\n${fallback(why)}`);
          return;
        }
        let suffix = final.stop_reason === "max_tokens" ? "…" : "";
        if (!text.includes(DISCLAIMER)) suffix += `\n\n${DISCLAIMER}`;
        send(suffix);
        if (final.stop_reason === "end_turn") cacheSet(key, text + suffix);
      } catch (err) {
        if (!(err instanceof Anthropic.APIUserAbortError)) {
          logError(route, err);
          send(`\n\n[The AI response was interrupted. Try again.]\n\n${DISCLAIMER}`);
        }
      } finally {
        settleSpend(reservation, usageUsd);
        try {
          controller.close();
        } catch {
          // Already closed or errored by a client disconnect.
        }
      }
    },
    cancel() {
      stream.abort();
    },
  });

  return textResponse(body, "claude", "ok");
}
