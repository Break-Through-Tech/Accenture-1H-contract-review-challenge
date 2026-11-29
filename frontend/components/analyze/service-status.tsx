"use client";

import Link from "next/link";
import { CircleCheck, CircleAlert, ExternalLink, Loader2, PlugZap, RotateCw, FileSearch } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { WAKE_BUDGET_MS, type ServiceState } from "./use-model-service";

export const README_URL =
  "https://github.com/Break-Through-Tech/Accenture-1H-contract-review-challenge/blob/main/frontend/README.md#model-inference-service";

export function NotConnected() {
  return (
    <Card className="mx-auto max-w-2xl">
      <CardHeader>
        <div className="mb-2 flex size-10 items-center justify-center rounded-full bg-muted">
          <PlugZap className="size-5 text-muted-foreground" aria-hidden />
        </div>
        <CardTitle>Model service not connected</CardTitle>
        <CardDescription className="leading-relaxed">
          Analyzing new contracts needs the Legal-BERT inference service, and this deployment has no{" "}
          <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">NEXT_PUBLIC_INFERENCE_URL</code> configured.
          Nothing is simulated here: without the model there are no results to show.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          You can still explore the full pipeline output on the 61 bundled validation contracts, which were scored by the
          same model and risk rubric.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link href="/contracts">
              <FileSearch /> Open a validation example
            </Link>
          </Button>
          <Button asChild variant="outline">
            <a href={README_URL} target="_blank" rel="noreferrer">
              Setup instructions <ExternalLink />
            </a>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export function ServiceStatus({ state, onRetry, host }: { state: ServiceState; onRetry: () => void; host: string }) {
  if (state.kind === "unconfigured") return null;

  const tone =
    state.kind === "ready"
      ? "border-border bg-card"
      : state.kind === "unreachable"
        ? "border-destructive/30 bg-destructive/5"
        : "border-primary/20 bg-primary/5";

  return (
    <div role="status" aria-live="polite" className={cn("flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3", tone)}>
      {state.kind === "ready" ? (
        <CircleCheck className="size-5 shrink-0 text-primary" aria-hidden />
      ) : state.kind === "unreachable" ? (
        <CircleAlert className="size-5 shrink-0 text-destructive" aria-hidden />
      ) : (
        <Loader2 className="size-5 shrink-0 animate-spin text-primary" aria-hidden />
      )}

      <div className="min-w-0 flex-1 text-sm">
        {state.kind === "checking" && (
          <>
            <p className="font-medium">Connecting to the model service…</p>
            <p className="text-muted-foreground">{host}</p>
          </>
        )}
        {state.kind === "waking" && (
          <>
            <p className="font-medium">Waking up the model (can take about a minute)</p>
            <p className="text-muted-foreground">
              The free Hugging Face Space sleeps when idle. Attempt {state.attempt}, {Math.round(state.elapsedMs / 1000)}s
              elapsed. You can add files while you wait.
            </p>
            <Progress
              value={Math.min(100, (state.elapsedMs / WAKE_BUDGET_MS) * 100)}
              className="mt-2 max-w-sm"
              aria-label="Wake-up wait"
            />
          </>
        )}
        {state.kind === "ready" && (
          <>
            <p className="font-medium">Model service ready</p>
            <p className="truncate text-muted-foreground">
              <span className="font-mono text-xs">{state.health.model}</span>
              {state.health.riskScoringCommit && (
                <>
                  {" · "}risk scoring <span className="font-mono text-xs">{state.health.riskScoringCommit.slice(0, 7)}</span>
                </>
              )}
              {" · "}
              {host}
            </p>
          </>
        )}
        {state.kind === "unreachable" && (
          <>
            <p className="font-medium">Model service unreachable</p>
            <p className="text-muted-foreground">
              No healthy response from {host} after {Math.round(WAKE_BUDGET_MS / 1000)}s. {state.reason}
            </p>
          </>
        )}
      </div>

      {state.kind === "unreachable" && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RotateCw /> Retry
        </Button>
      )}
    </div>
  );
}
