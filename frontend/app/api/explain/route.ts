import { buildFallbackExplanation } from "@/lib/ai/fallback";
import { EXPLAIN_USER_MESSAGE, buildExplainSystem } from "@/lib/ai/prompts";
import { jsonError, readJson, runAssistant } from "@/lib/ai/run";
import { parseContext } from "@/lib/ai/validate";

export async function POST(request: Request) {
  const parsed = parseContext(await readJson(request));
  if (!parsed.ok) return jsonError(parsed.error);
  const ctx = parsed.value;

  return runAssistant({
    request,
    route: "explain",
    cacheScope: [ctx.contractId, ctx.finding.evidenceId, ctx.finding.index],
    system: buildExplainSystem(ctx),
    messages: [{ role: "user", content: EXPLAIN_USER_MESSAGE }],
    fallback: () => buildFallbackExplanation(ctx.finding, ctx.contractType),
  });
}
