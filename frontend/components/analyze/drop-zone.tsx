"use client";

import { useId, useRef, useState } from "react";
import { ClipboardPaste, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { MAX_FILE_BYTES, MAX_FILES, MIN_ANALYZABLE_CHARS } from "./extract-text";

export function DropZone({
  onFiles,
  onPaste,
  remaining,
}: {
  onFiles: (files: File[]) => void;
  onPaste: (title: string, text: string) => void;
  remaining: number;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const full = remaining <= 0;

  return (
    <div
      onDragEnter={(e) => {
        e.preventDefault();
        depth.current += 1;
        setDragging(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = full ? "none" : "copy";
      }}
      onDragLeave={() => {
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        depth.current = 0;
        setDragging(false);
        if (!full) onFiles(Array.from(e.dataTransfer.files));
      }}
      className={cn(
        "relative flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors",
        dragging && !full ? "border-primary bg-primary/5" : "border-border bg-muted/30",
        full && "opacity-60",
      )}
    >
      <div
        className={cn(
          "flex size-12 items-center justify-center rounded-full bg-background shadow-sm ring-1 ring-border transition-transform",
          dragging && !full && "scale-110",
        )}
      >
        <Upload className="size-5 text-primary" aria-hidden />
      </div>
      <div className="space-y-1">
        <p className="text-sm font-medium">{full ? `Batch is full (${MAX_FILES} files)` : "Drop contracts here"}</p>
        <p className="text-xs text-muted-foreground">
          PDF or plain text · up to {MAX_FILE_BYTES / 1024 / 1024} MB each · up to {MAX_FILES} per batch
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button type="button" variant="outline" disabled={full} onClick={() => inputRef.current?.click()}>
          <Upload /> Choose files
        </Button>
        <PasteDialog onPaste={onPaste} disabled={full} />
      </div>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".pdf,.txt,application/pdf,text/plain"
        className="sr-only"
        tabIndex={-1}
        aria-label="Choose contract files"
        onChange={(e) => {
          onFiles(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
    </div>
  );
}

function PasteDialog({ onPaste, disabled }: { onPaste: (title: string, text: string) => void; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const titleId = useId();
  const textId = useId();
  const chars = text.trim().length;
  const tooShort = chars > 0 && chars < MIN_ANALYZABLE_CHARS;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) {
          setTitle("");
          setText("");
        }
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" variant="ghost" disabled={disabled}>
          <ClipboardPaste /> Paste text
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Paste contract text</DialogTitle>
          <DialogDescription>Plain text works best. Paste the full agreement so clause offsets line up.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (chars < MIN_ANALYZABLE_CHARS) return;
            onPaste(title.trim() || "Pasted contract", text);
            setOpen(false);
            setTitle("");
            setText("");
          }}
        >
          <div className="space-y-1.5">
            <label htmlFor={titleId} className="text-sm font-medium">
              Title
            </label>
            <Input id={titleId} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Supplier agreement 2024" />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={textId} className="text-sm font-medium">
              Contract text
            </label>
            <Textarea
              id={textId}
              value={text}
              onChange={(e) => setText(e.target.value)}
              className="h-64 resize-y font-mono text-xs"
              aria-describedby={`${textId}-count`}
            />
            <p id={`${textId}-count`} className="text-xs text-muted-foreground tabular-nums">
              {chars.toLocaleString()} characters
              {tooShort && ` · at least ${MIN_ANALYZABLE_CHARS} needed`}
            </p>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={chars < MIN_ANALYZABLE_CHARS}>
              Add to batch
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
