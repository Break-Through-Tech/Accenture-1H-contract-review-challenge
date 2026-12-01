import { buildFallbackAnswer } from "@/lib/ai/fallback";
import { buildChatSystem } from "@/lib/ai/prompts";
import { jsonError, readJson, runAssistant } from "@/lib/ai/run";
import { parseContext, parseMessages } from "@/lib/ai/validate";

export async function POST(request: Request) {
  const body = await readJson(request);
  const parsed = parseContext(body);
  if (!parsed.ok) return jsonError(parsed.error);
  const messages = parseMessages((body as { messages?: unknown }).messages);
  if (!messages.ok) return jsonError(messages.error);
  const ctx = parsed.value;

  return runAssistant({
    request,
    route: "chat",
    cacheScope: [ctx.contractId, ctx.finding.evidenceId, ctx.finding.index],
    system: buildChatSystem(ctx),
    messages: messages.value,
    fallback: (reason) => buildFallbackAnswer(ctx.finding, ctx.contractType, reason),
  });
}
