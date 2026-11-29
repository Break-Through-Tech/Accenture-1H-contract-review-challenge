"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, Play, ShieldCheck, Square, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ContractWorkspace } from "@/components/copilot/contract-workspace";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { ANALYZE_TIMEOUT_MS, analyzeContract, getInferenceUrl, InferenceAbortedError, InferenceError } from "@/lib/inference-client";
import { clearSavedAnalyses, deleteSavedAnalysis, listSavedAnalyses, saveAnalysis, type SavedAnalysis } from "@/lib/saved-analyses";
import { BatchList, formatDuration, type BatchItem } from "./batch-list";
import { DropZone } from "./drop-zone";
import { extractFile, fileKind, MAX_FILE_BYTES, MAX_FILES, MIN_ANALYZABLE_CHARS, normalizeText, titleFromFilename } from "./extract-text";
import { compareTriage, ResultsQueue, type DoneItem } from "./results-queue";
import { NotConnected, ServiceStatus } from "./service-status";
import { useModelService } from "./use-model-service";

let seq = 0;
const newKey = () => `item-${Date.now().toString(36)}-${(seq++).toString(36)}`;

function hostOf(url: string | null) {
  if (!url) return "";
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function analyzable(item: BatchItem) {
  return item.phase === "ready" || item.phase === "error";
}

// Finished (saved) contracts don't count toward the batch limit.
const unfinished = (list: BatchItem[]) => list.filter((it) => it.phase !== "done").length;

function fromSaved(rec: SavedAnalysis): BatchItem {
  const { key, name, title, kind, size, pages, durationMs, result } = rec;
  return { key, name, title, kind, size, pages, durationMs, result, text: result.text, phase: "done" };
}

function persist(item: BatchItem, result: NonNullable<BatchItem["result"]>, durationMs: number) {
  const { key, name, title, kind, size, pages } = item;
  saveAnalysis({ key, name, title, kind, size, pages, durationMs, savedAt: Date.now(), result }).catch(() =>
    toast.error(`Could not save “${title}” in this browser`, { description: "It stays visible until you leave this page." }),
  );
}

export function AnalyzeWorkbench() {
  const { state: service, retry } = useModelService();
  const host = hostOf(getInferenceUrl());

  const [items, setItems] = useState<BatchItem[]>([]);
  const [run, setRun] = useState<{ index: number; total: number } | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const controllerRef = useRef<AbortController | null>(null);
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => () => controllerRef.current?.abort(), []);

  useEffect(() => {
    let live = true;
    listSavedAnalyses()
      .then((saved) => {
        if (!live || !saved.length) return;
        setItems((prev) => [...saved.filter((r) => !prev.some((p) => p.key === r.key)).map(fromSaved), ...prev]);
        setSelectedKey((k) => k ?? saved.at(-1)!.key);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!run) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [run]);

  const patch = useCallback((key: string, p: Partial<BatchItem>) => {
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...p } : it)));
  }, []);

  const addFiles = useCallback(
    (files: File[]) => {
      const rejected: string[] = [];
      const room = MAX_FILES - unfinished(itemsRef.current);
      const accepted: { file: File; item: BatchItem }[] = [];
      for (const file of files) {
        const kind = fileKind(file);
        if (!kind) {
          rejected.push(`${file.name}: only .pdf and .txt are supported`);
        } else if (file.size > MAX_FILE_BYTES) {
          rejected.push(`${file.name}: larger than ${MAX_FILE_BYTES / 1024 / 1024} MB`);
        } else if (accepted.length >= room) {
          rejected.push(`${file.name}: batch limit is ${MAX_FILES} files`);
        } else {
          accepted.push({
            file,
            item: { key: newKey(), name: file.name, title: titleFromFilename(file.name), kind, size: file.size, phase: "extracting" },
          });
        }
      }
      if (rejected.length) {
        toast.error(`${rejected.length} file${rejected.length === 1 ? "" : "s"} not added`, {
          description: rejected.slice(0, 4).join("; ") + (rejected.length > 4 ? `; +${rejected.length - 4} more` : ""),
        });
      }
      if (!accepted.length) return;
      setItems((prev) => [...prev, ...accepted.map((a) => a.item)]);

      for (const { file, item } of accepted) {
        extractFile(file)
          .then(({ text, pages, warning }) => {
            const tooShort = text.length < MIN_ANALYZABLE_CHARS;
            patch(item.key, {
              text,
              pages,
              phase: tooShort ? "blocked" : "ready",
              warning: tooShort ? undefined : warning,
              error: tooShort
                ? (warning ?? `Only ${text.length} characters of text; at least ${MIN_ANALYZABLE_CHARS} are needed.`)
                : undefined,
            });
          })
          .catch((err: unknown) => {
            const msg = err instanceof Error && err.name === "PasswordException" ? "PDF is password-protected." : "Could not read this file.";
            patch(item.key, { phase: "blocked", error: msg });
          });
      }
    },
    [patch],
  );

  const addPaste = useCallback((title: string, raw: string) => {
    if (unfinished(itemsRef.current) >= MAX_FILES) {
      toast.error(`Batch limit is ${MAX_FILES} items`);
      return;
    }
    const text = normalizeText(raw);
    setItems((prev) => [...prev, { key: newKey(), name: title, title, kind: "paste", phase: "ready", text }]);
  }, []);

  const removeItem = useCallback((key: string) => {
    setItems((prev) => prev.filter((it) => it.key !== key));
    setSelectedKey((k) => (k === key ? null : k));
    deleteSavedAnalysis(key).catch(() => {});
  }, []);

  const clearAll = () => {
    const saved = itemsRef.current.filter((it) => it.phase === "done").length;
    if (saved && !window.confirm(`Remove all items, including ${saved} saved result${saved === 1 ? "" : "s"}, from this browser?`)) return;
    setItems([]);
    setSelectedKey(null);
    clearSavedAnalyses().catch(() => {});
  };

  const startRun = async () => {
    const queue = itemsRef.current.filter(analyzable);
    if (!queue.length || controllerRef.current) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    const keys = new Set(queue.map((q) => q.key));
    setItems((prev) => prev.map((it) => (keys.has(it.key) ? { ...it, phase: "queued", error: undefined } : it)));

    let done = 0;
    let failed = 0;
    let cancelled = false;
    for (let i = 0; i < queue.length; i++) {
      const item = queue[i];
      if (!itemsRef.current.some((it) => it.key === item.key)) continue;
      setRun({ index: i + 1, total: queue.length });
      const startedAt = Date.now();
      setNow(startedAt);
      patch(item.key, { phase: "analyzing", startedAt });
      try {
        const raw = await analyzeContract({ id: item.key, title: item.title, text: item.text ?? "" }, controller.signal);
        // The workspace resets on contract.id, so ids must be unique within the batch even if the service reuses one.
        const taken = itemsRef.current.some((it) => it.key !== item.key && it.result?.id === raw.id);
        const result = taken ? { ...raw, id: item.key } : raw;
        const durationMs = Date.now() - startedAt;
        patch(item.key, { phase: "done", result, durationMs });
        persist(item, result, durationMs);
        done++;
        setSelectedKey((k) => k ?? item.key);
      } catch (err) {
        if (err instanceof InferenceAbortedError) {
          cancelled = true;
          patch(item.key, { phase: "ready", startedAt: undefined });
          break;
        }
        failed++;
        patch(item.key, {
          phase: "error",
          error: err instanceof InferenceError ? err.message : "Unexpected error during analysis.",
        });
      }
    }

    setItems((prev) => prev.map((it) => (it.phase === "queued" ? { ...it, phase: "ready" } : it)));
    controllerRef.current = null;
    setRun(null);

    const summary = `${done} analyzed${failed ? `, ${failed} failed` : ""}`;
    if (cancelled) toast(`Batch cancelled · ${summary}`);
    else if (failed) toast.error(`Batch finished · ${summary}`);
    else if (done) toast.success(`Batch finished · ${summary}`);
  };

  const cancelRun = () => controllerRef.current?.abort();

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
              site&rsquo;s AI endpoint. Finished results are saved in this browser only (not on any server) and stay until you
              remove them.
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
                  Stay on this page until the batch finishes; each finished contract is saved as soon as it is done.
                </p>
              </div>
            )}

            {!ready && !busy && pendingCount > 0 && (
              <p className="text-xs text-muted-foreground">Analysis starts once the model service is ready.</p>
            )}

            <BatchList items={items} now={now} busy={busy} onRemove={removeItem} />
          </section>
        )}

        {results.length > 0 && (
          <section aria-labelledby="queue-heading" className="space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 id="queue-heading" className="text-sm font-semibold">
                  Triage queue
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
