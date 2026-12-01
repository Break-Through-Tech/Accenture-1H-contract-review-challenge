import { buildAssistantSystem } from "@/lib/ai/prompts";
import { aiConfig } from "@/lib/ai/budget";
import { jsonError, readJson, runAssistant } from "@/lib/ai/run";
import type { AiReason } from "@/lib/ai/types";
import { parseMessages, parsePageContext } from "@/lib/ai/validate";

const UNAVAILABLE: Partial<Record<AiReason, string>> = {
  not_configured: "AI chat is not configured on this deployment (no API key is set).",
  rate_limited: "Too many AI requests in the last minute. Wait a moment and try again.",
  budget_exhausted: "The AI budget for this demo has been used up.",
};

export async function POST(request: Request) {
  const body = (await readJson(request)) as { messages?: unknown; page?: unknown } | undefined;
  const messages = parseMessages(body?.messages);
  if (!messages.ok) return jsonError(messages.error);
  const page = parsePageContext(body?.page);
  if (!page.ok) return jsonError(page.error);

  return runAssistant({
    request,
    route: "assistant",
    cacheScope: [page.value.path, page.value.details],
    system: buildAssistantSystem(page.value),
    messages: messages.value,
    // Open-ended questions need more room than the per-clause explainer.
    maxTokens: Math.max(aiConfig.maxOutputTokens(), 800),
    fallback: (reason) =>
      `${UNAVAILABLE[reason] ?? "The AI service had a problem answering. Try again in a moment."} The dashboard, contract pages and methodology still show every score and explanation.`,
  });
}
