"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { analyzeContract, InferenceAbortedError, InferenceError } from "@/lib/inference-client";
import { deleteSavedItem, listSavedItems, saveItem, type SavedItem } from "@/lib/saved-analyses";
import type { BatchItem } from "./batch-list";
import { extractFile, fileKind, MAX_FILE_BYTES, MAX_FILES, MIN_ANALYZABLE_CHARS, normalizeText, titleFromFilename } from "./extract-text";

let seq = 0;
const newKey = () => `item-${Date.now().toString(36)}-${(seq++).toString(36)}`;

export function analyzable(item: BatchItem) {
  return item.phase === "ready" || item.phase === "error";
}

// Finished contracts don't count toward the batch limit.
export const unfinished = (list: BatchItem[]) => list.filter((it) => it.phase !== "done").length;

function toSaved(item: BatchItem, savedAt: number): SavedItem | null {
  if (item.phase === "extracting") return null;
  // A reload interrupts any request in flight, so queued and analyzing items come back as waiting.
  const phase = item.phase === "queued" || item.phase === "analyzing" ? "ready" : item.phase;
  const { key, name, title, kind, size, pages, text, warning, error, durationMs, result } = item;
  return { key, name, title, kind, phase, size, pages, text, warning, error, durationMs, result, savedAt };
}

function fromSaved(rec: SavedItem): BatchItem {
  const { key, name, title, kind, size, pages, warning, error, durationMs, result } = rec;
  return { key, name, title, kind, size, pages, warning, error, durationMs, result, text: rec.text ?? result?.text, phase: rec.phase ?? "done" };
}

interface AnalyzeBatch {
  items: BatchItem[];
  run: { index: number; total: number } | null;
  /** False once a write to IndexedDB has failed (private mode, storage full). */
  savedLocally: boolean;
  selectedKey: string | null;
  select: (key: string | null) => void;
  addFiles: (files: File[]) => void;
  addPaste: (title: string, raw: string) => void;
  removeItem: (key: string) => void;
  clearAll: () => void;
  startRun: () => void;
  cancelRun: () => void;
}

const AnalyzeContext = createContext<AnalyzeBatch | null>(null);

export function useAnalyzeBatch() {
  const ctx = useContext(AnalyzeContext);
  if (!ctx) throw new Error("useAnalyzeBatch must be used inside AnalyzeProvider");
  return ctx;
}

/**
 * Holds the /analyze batch above the page, so a running analysis keeps going while the user
 * visits other pages, and mirrors it to IndexedDB so it survives reloads.
 */
export function AnalyzeProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const pathRef = useRef(pathname);
  useEffect(() => {
    pathRef.current = pathname;
  }, [pathname]);

  const [items, setItems] = useState<BatchItem[]>([]);
  const [run, setRun] = useState<{ index: number; total: number } | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  // What is in IndexedDB: item object last written per key, plus first-save time for ordering.
  const written = useRef(new Map<string, { item: BatchItem; savedAt: number }>());
  const [savedLocally, setSavedLocally] = useState(true);
  const saveFailed = useRef(false);

  useEffect(() => {
    let live = true;
    listSavedItems()
      .then((saved) => {
        if (!live || !saved.length) return;
        const restored = saved.map((rec) => ({ rec, item: fromSaved(rec) }));
        for (const { rec, item } of restored) written.current.set(rec.key, { item, savedAt: rec.savedAt });
        setItems((prev) => [...restored.map((r) => r.item).filter((it) => !prev.some((p) => p.key === it.key)), ...prev]);
        const lastDone = restored.filter((r) => r.item.phase === "done").at(-1);
        if (lastDone) setSelectedKey((k) => k ?? lastDone.item.key);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    const seen = new Set<string>();
    for (const item of items) {
      seen.add(item.key);
      const prev = written.current.get(item.key);
      if (prev?.item === item) continue;
      const savedAt = prev?.savedAt ?? Date.now();
      const rec = toSaved(item, savedAt);
      if (!rec) continue;
      written.current.set(item.key, { item, savedAt });
      saveItem(rec).catch(() => {
        if (saveFailed.current) return;
        saveFailed.current = true;
        setSavedLocally(false);
        toast.error("Could not save the batch in this browser", { description: "It stays available until you close or reload this tab." });
      });
    }
    for (const key of [...written.current.keys()]) {
      if (seen.has(key)) continue;
      written.current.delete(key);
      deleteSavedItem(key).catch(() => {});
    }
  }, [items]);

  useEffect(() => {
    if (!run) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [run]);

  useEffect(() => () => controllerRef.current?.abort(), []);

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
  }, []);

  const clearAll = useCallback(() => {
    const saved = itemsRef.current.filter((it) => it.phase === "done").length;
    if (saved && !window.confirm(`Remove all items, including ${saved} saved result${saved === 1 ? "" : "s"}, from this browser?`)) return;
    setItems([]);
    setSelectedKey(null);
  }, []);

  const startRun = useCallback(async () => {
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
      patch(item.key, { phase: "analyzing", startedAt });
      try {
        const raw = await analyzeContract({ id: item.key, title: item.title, text: item.text ?? "" }, controller.signal);
        // The workspace resets on contract.id, so ids must be unique within the batch even if the service reuses one.
        const taken = itemsRef.current.some((it) => it.key !== item.key && it.result?.id === raw.id);
        const result = taken ? { ...raw, id: item.key } : raw;
        patch(item.key, { phase: "done", result, durationMs: Date.now() - startedAt });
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
    const view = {
      description: saveFailed.current ? undefined : "Results are saved on this device.",
      ...(pathRef.current.startsWith("/analyze") ? {} : { action: { label: "View", onClick: () => router.push("/analyze") } }),
    };
    if (cancelled) toast(`Batch cancelled · ${summary}`);
    else if (failed) toast.error(`Batch finished · ${summary}`, view);
    else if (done) toast.success(`Batch finished · ${summary}`, view);
  }, [patch, router]);

  const cancelRun = useCallback(() => controllerRef.current?.abort(), []);

  return (
    <AnalyzeContext.Provider
      value={{ items, run, savedLocally, selectedKey, select: setSelectedKey, addFiles, addPaste, removeItem, clearAll, startRun, cancelRun }}
    >
      {children}
    </AnalyzeContext.Provider>
  );
}
