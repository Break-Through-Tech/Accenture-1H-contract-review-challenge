"use client";

import { CircleAlert, CircleCheck, Clock, FileText, HardDrive, Loader2, TriangleAlert, X } from "lucide-react";
import type { ContractDetail } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import type { SourceKind } from "./extract-text";

export type BatchPhase = "extracting" | "blocked" | "ready" | "queued" | "analyzing" | "done" | "error";

export interface BatchItem {
  key: string;
  name: string;
  title: string;
  kind: SourceKind;
  size?: number;
  phase: BatchPhase;
  text?: string;
  pages?: number;
  warning?: string;
  error?: string;
  startedAt?: number;
  durationMs?: number;
  result?: ContractDetail;
}

export function formatDuration(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function formatBytes(n: number) {
  return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function sourceLabel(item: BatchItem) {
  if (item.kind === "paste") return "Pasted text";
  const parts = [item.kind === "pdf" ? "PDF" : "Text"];
  if (item.pages) parts.push(`${item.pages} ${item.pages === 1 ? "page" : "pages"}`);
  if (item.size) parts.push(formatBytes(item.size));
  return parts.join(" · ");
}

function Status({ item, now, saved }: { item: BatchItem; now: number; saved: boolean }) {
  switch (item.phase) {
    case "extracting":
      return (
        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" aria-hidden /> Reading file…
        </span>
      );
    case "blocked":
      return (
        <span className="inline-flex items-center gap-1.5 text-destructive">
          <CircleAlert className="size-3.5" aria-hidden /> Can’t analyze
        </span>
      );
    case "ready":
      return <span className="text-muted-foreground">Ready</span>;
    case "queued":
      return (
        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
          <Clock className="size-3.5" aria-hidden /> Queued
        </span>
      );
    case "analyzing":
      return (
        <span className="inline-flex items-center gap-1.5 font-medium text-primary">
          <Loader2 className="size-3.5 animate-spin" aria-hidden /> Analyzing
          <span className="tabular-nums">{formatDuration(now - (item.startedAt ?? now))}</span>
        </span>
      );
    case "done":
      return (
        <span className="flex flex-col gap-0.5">
          <span className="inline-flex items-center gap-1.5 text-foreground">
            <CircleCheck className="size-3.5 text-primary" aria-hidden /> Done
            {item.durationMs != null && <span className="tabular-nums text-muted-foreground">{formatDuration(item.durationMs)}</span>}
          </span>
          {saved && (
            <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <HardDrive className="size-3" aria-hidden /> Saved on this device
            </span>
          )}
        </span>
      );
    case "error":
      return (
        <span className="inline-flex items-center gap-1.5 text-destructive">
          <CircleAlert className="size-3.5" aria-hidden /> Failed
        </span>
      );
  }
}

export function BatchList({
  items,
  now,
  busy,
  saved,
  onRemove,
}: {
  items: BatchItem[];
  now: number;
  busy: boolean;
  saved: boolean;
  onRemove: (key: string) => void;
}) {
  return (
    <div className="overflow-hidden rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow className="bg-muted/40 hover:bg-muted/40">
            <TableHead className="pl-4">File</TableHead>
            <TableHead className="hidden md:table-cell">Source</TableHead>
            <TableHead className="text-right">Characters</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="w-10 pr-4">
              <span className="sr-only">Remove</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => {
            const note = item.error ?? item.warning;
            const removable = !(busy && (item.phase === "queued" || item.phase === "analyzing"));
            return (
              <TableRow key={item.key} className={cn(item.phase === "analyzing" && "bg-primary/5")}>
                <TableCell className="w-full max-w-0 pl-4 whitespace-normal">
                  <div className="flex items-start gap-2.5">
                    <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <div className="min-w-0">
                      <p className="truncate font-medium" title={item.name}>
                        {item.name}
                      </p>
                      {note && (
                        <p
                          className={cn(
                            "mt-0.5 flex items-start gap-1 text-xs",
                            item.error ? "text-destructive" : "text-muted-foreground",
                          )}
                        >
                          {!item.error && <TriangleAlert className="mt-px size-3 shrink-0" aria-hidden />}
                          <span>{note}</span>
                        </p>
                      )}
                    </div>
                  </div>
                </TableCell>
                <TableCell className="hidden text-muted-foreground md:table-cell">{sourceLabel(item)}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {item.text != null ? item.text.length.toLocaleString() : "—"}
                </TableCell>
                <TableCell className="text-sm">
                  <Status item={item} now={now} saved={saved} />
                </TableCell>
                <TableCell className="pr-4">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={!removable}
                    onClick={() => onRemove(item.key)}
                    aria-label={`Remove ${item.name}`}
                  >
                    <X />
                  </Button>
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
