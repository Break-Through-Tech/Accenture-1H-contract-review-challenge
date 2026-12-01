import "server-only";
import Anthropic from "@anthropic-ai/sdk";

export const AI_MODEL = "claude-haiku-5-5";

let client: Anthropic | null = null;

export function aiEnabled(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

export function getClient(): Anthropic {
  if (!client) {
    client = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY,
      // One retry keeps worst-case spend per click bounded; the UI falls back on failure.
      maxRetries: 1,
      timeout: 30_000,
    });
  }
  return client;
}
