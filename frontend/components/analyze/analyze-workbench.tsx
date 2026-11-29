"use client";

import { useEffect, useMemo, useState } from "react";
import { Download, HardDrive, Play, ShieldCheck, Square, Trash2 } from "lucide-react";
import { ContractWorkspace } from "@/components/copilot/contract-workspace";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { ANALYZE_TIMEOUT_MS, getInferenceUrl } from "@/lib/inference-client";
import { analyzable, unfinished, useAnalyzeBatch } from "./analyze-provider";
import { BatchList, formatDuration } from "./batch-list";
import { DropZone } from "./drop-zone";
import { MAX_FILES } from "./extract-text";
import { compareTriage, ResultsQueue, type DoneItem } from "./results-queue";
import { NotConnected, ServiceStatus } from "./service-status";
import { useModelService } from "./use-model-service";

function hostOf(url: string | null) {
  if (!url) return "";
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function AnalyzeWorkbench() {
  const { state: service, retry } = useModelService();
  const host = hostOf(getInferenceUrl());
  const { items, run, savedLocally, selectedKey, select: setSelectedKey, addFiles, addPaste, removeItem, clearAll, startRun, cancelRun } =
    useAnalyzeBatch();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!run) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [run]);

  const results = useMemo(
    () =>
      items
        .filter((it): it is DoneItem => it.phase === "done" && it.result != null)
        .sort((a, b) => compareTriage(a.result, b.result)),
    [items],
  );
  const selected = results.find((r) => r.key === selectedKey) ?? null;
  const pendingCount = items.filter(analyzable).length;
  const extracting = items.some((it) => it.phase === "extracting");
  const ready = service.kind === "ready";
  const busy = run != null;

  const downloadResults = () => {
    const blob = new Blob([JSON.stringify(results.map((r) => r.result), null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `contract-risk-results-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (service.kind === "unconfigured") {
    return (
      <div className="px-6 py-10">
        <NotConnected />
      </div>
    );
  }

  const current = busy ? items.find((it) => it.phase === "analyzing") : undefined;

  return (
    <div className="flex flex-col">
      <div className="space-y-8 px-6 py-6">
        <ServiceStatus state={service} onRetry={retry} host={host} />

        <section aria-labelledby="upload-heading" className="space-y-3">
          <h2 id="upload-heading" className="sr-only">
            Add contracts
          </h2>
          <DropZone onFiles={addFiles} onPaste={addPaste} remaining={MAX_FILES - unfinished(items)} />
          <p className="flex items-start gap-2 text-xs text-muted-foreground">
            <ShieldCheck className="mt-px size-3.5 shrink-0" aria-hidden />
            <span>
              Files are read in your browser. Extracted text is sent to the model service{host && ` (${host})`} for analysis
              and is not stored by this site. If you use the AI assistant on a finding, that clause excerpt is sent to this
              site&rsquo;s AI endpoint. The batch and its results are saved in this browser only (not on any server) and stay
              until you remove them.
            </span>
          </p>
        </section>

        {items.length > 0 && (
          <section aria-labelledby="batch-heading" className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 id="batch-heading" className="text-sm font-semibold">
                  Batch
                </h2>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {unfinished(items)} of {MAX_FILES} waiting · processed one at a time, usually a few seconds to a minute per
                  contract
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {busy ? (
                  <Button variant="outline" onClick={cancelRun}>
                    <Square /> Cancel
                  </Button>
                ) : (
                  <>
                    <Button variant="ghost" onClick={clearAll}>
                      <Trash2 /> Clear
                    </Button>
                    <Button onClick={startRun} disabled={!ready || pendingCount === 0 || extracting}>
                      <Play />
                      {pendingCount > 0 ? `Analyze ${pendingCount} contract${pendingCount === 1 ? "" : "s"}` : "Analyze"}
                    </Button>
                  </>
                )}
              </div>
            </div>

            {busy && run && (
              <div className="space-y-2 rounded-xl border bg-card px-4 py-3" role="status" aria-live="polite">
                <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
                  <p className="min-w-0 truncate">
                    <span className="font-medium tabular-nums">
                      Analyzing {run.index} of {run.total}
                    </span>
                    {current && <span className="text-muted-foreground"> · {current.name}</span>}
                  </p>
                  {current?.startedAt && (
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {formatDuration(now - current.startedAt)} elapsed · times out at {formatDuration(ANALYZE_TIMEOUT_MS)}
                    </span>
                  )}
                </div>
                <Progress value={((run.index - 1) / run.total) * 100} aria-label="Batch progress" />
                <p className="text-xs text-muted-foreground">
                  You can switch pages while this runs. Closing or reloading the tab stops it; finished and waiting
                  contracts are kept.
                </p>
              </div>
            )}

            {!ready && !busy && pendingCount > 0 && (
              <p className="text-xs text-muted-foreground">Analysis starts once the model service is ready.</p>
            )}

            <BatchList items={items} now={now} busy={busy} saved={savedLocally} onRemove={removeItem} />
          </section>
        )}

        {results.length > 0 && (
          <section aria-labelledby="queue-heading" className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 id="queue-heading" className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                  Triage queue
                  {savedLocally && (
                    <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-normal text-muted-foreground">
                      <HardDrive className="size-3" aria-hidden /> Saved on this device
                    </span>
                  )}
                </h2>
                <p className="text-xs text-muted-foreground">
                  Sorted by triage score; Review Required first. Provisional heuristic, not human-reviewed, not legal advice.
                </p>
              </div>
              <Button variant="outline" onClick={downloadResults}>
                <Download /> Download results JSON
              </Button>
            </div>
            <ResultsQueue items={results} selectedKey={selectedKey} onSelect={setSelectedKey} />
          </section>
        )}
      </div>

      {selected && (
        <section aria-label={`Workspace for ${selected.result.title}`} className="flex flex-col border-t xl:h-svh">
          <ContractWorkspace key={selected.key} contract={selected.result} source="uploaded" />
        </section>
      )}
    </div>
  );
}
