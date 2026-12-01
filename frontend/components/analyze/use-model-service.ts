"use client";

import { useCallback, useEffect, useState } from "react";
import { checkHealth, getInferenceUrl, InferenceError, type InferenceHealth } from "@/lib/inference-client";

export const WAKE_BUDGET_MS = 90_000;

export type ServiceState =
  | { kind: "unconfigured" }
  | { kind: "checking" }
  | { kind: "waking"; attempt: number; elapsedMs: number; reason: string }
  | { kind: "ready"; health: InferenceHealth }
  | { kind: "unreachable"; reason: string };

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      resolve();
    }, { once: true });
  });
}

function describe(err: unknown): string {
  return err instanceof InferenceError ? err.message : "Unknown error while contacting the model service.";
}

export function useModelService() {
  const [state, setState] = useState<ServiceState>(() =>
    getInferenceUrl() ? { kind: "checking" } : { kind: "unconfigured" },
  );
  const [run, setRun] = useState(0);

  useEffect(() => {
    if (!getInferenceUrl()) return;
    const controller = new AbortController();
    const { signal } = controller;

    (async () => {
      const startedAt = Date.now();
      let delay = 2_000;
      for (let attempt = 1; ; attempt++) {
        let reason: string;
        try {
          const health = await checkHealth({ signal });
          if (signal.aborted) return;
          if (health.modelLoaded) {
            setState({ kind: "ready", health });
            return;
          }
          reason = `Service is up; ${health.model} is still loading.`;
        } catch (err) {
          if (signal.aborted) return;
          // A sleeping Space answers with HTML, a 503, or a response without CORS headers; all mean "keep waiting".
          reason = describe(err);
        }
        const elapsedMs = Date.now() - startedAt;
        if (elapsedMs >= WAKE_BUDGET_MS) {
          setState({ kind: "unreachable", reason });
          return;
        }
        setState({ kind: "waking", attempt, elapsedMs, reason });
        await sleep(Math.min(delay, WAKE_BUDGET_MS - elapsedMs), signal);
        if (signal.aborted) return;
        delay = Math.min(delay * 1.6, 15_000);
      }
    })();

    return () => controller.abort();
  }, [run]);

  const retry = useCallback(() => {
    setState({ kind: "checking" });
    setRun((n) => n + 1);
  }, []);

  return { state, retry };
}
