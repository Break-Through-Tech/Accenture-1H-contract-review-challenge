"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type PointerEvent } from "react";
import { usePathname } from "next/navigation";
import { Loader2Icon, RotateCcwIcon, SendHorizontalIcon, SparklesIcon, SquareIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RichText } from "@/components/copilot/ai-assistant";
import { AI_SOURCE_HEADER, type ChatTurn, type PageContext } from "@/lib/ai/types";
import { cn } from "@/lib/utils";

const MAX_HISTORY = 6;

// Where the user dragged the launcher, as offsets from the bottom-right corner, kept in localStorage.
type Offset = { x: number; y: number };
const POS_KEY = "ask-ai-position";
const DEFAULT_OFFSET: Offset = { x: 16, y: 16 };
const posListeners = new Set<() => void>();

function subscribePos(cb: () => void) {
  posListeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    posListeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}

function readPos(): string | null {
  try {
    return localStorage.getItem(POS_KEY);
  } catch {
    return null;
  }
}

function writePos(pos: Offset) {
  try {
    localStorage.setItem(POS_KEY, JSON.stringify(pos));
  } catch {}
  posListeners.forEach((cb) => cb());
}

function parsePos(raw: string | null): Offset {
  try {
    const v = raw ? (JSON.parse(raw) as Partial<Offset>) : null;
    if (v && Number.isFinite(v.x) && Number.isFinite(v.y)) return { x: v.x!, y: v.y! };
  } catch {}
  return DEFAULT_OFFSET;
}

function pageLabel(path: string): string {
  if (path === "/") return "Triage dashboard";
  if (path.startsWith("/contracts")) return "Contract copilot";
  if (path.startsWith("/analyze")) return "Analyze contracts";
  if (path.startsWith("/model")) return "Model performance";
  if (path.startsWith("/methodology")) return "Methodology";
  return "Contract Risk Review";
}

function suggestions(path: string, hasContract: boolean): string[] {
  if (hasContract) return ["Summarize the main risks in this contract", "Which clauses should I review first?", "Explain the selected clause"];
  if (path.startsWith("/model")) return ["How accurate is the model?", "Which categories does it struggle with?", "How does it compare to the baselines?"];
  if (path.startsWith("/methodology")) return ["How is the triage score computed?", "What does Review Required mean?", "What are the main limitations?"];
  if (path.startsWith("/analyze")) return ["How do I analyze my own contract?", "What happens to the text I upload?", "Why can analysis take a minute?"];
  return ["Which contracts look riskiest?", "How is the risk score calculated?", "What is a non-compete clause?"];
}

export function AssistantWidget({ published }: { published: PageContext | null }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [offline, setOffline] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const savedPos = useSyncExternalStore(subscribePos, readPos, () => null);
  const [dragPos, setDragPos] = useState<Offset | null>(null);
  const pos = useMemo(() => dragPos ?? parsePos(savedPos), [dragPos, savedPos]);
  const dragRef = useRef<{ px: number; py: number; x: number; y: number; w: number; h: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);

  function dragTo(e: PointerEvent<HTMLButtonElement>): Offset | null {
    const d = dragRef.current;
    if (!d) return null;
    const dx = e.clientX - d.px;
    const dy = e.clientY - d.py;
    if (!d.moved && Math.hypot(dx, dy) < 5) return null;
    d.moved = true;
    const clamp = (v: number, max: number) => Math.min(Math.max(v, 8), Math.max(8, max));
    return { x: clamp(d.x - dx, window.innerWidth - d.w - 8), y: clamp(d.y - dy, window.innerHeight - d.h - 8) };
  }

  const page: PageContext = published?.path === pathname ? published : { path: pathname, label: pageLabel(pathname), details: "" };
  const hasContract = page.details !== "";

  useEffect(() => () => abortRef.current?.abort(), []);
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [turns]);

  async function send(raw: string) {
    const content = raw.trim().slice(0, 1000);
    if (!content || busy) return;
    const history: ChatTurn[] = [...turns, { role: "user", content }];
    setTurns([...history, { role: "assistant", content: "" }]);
    setQuestion("");
    setBusy(true);
    const controller = new AbortController();
    abortRef.current = controller;
    const setAnswer = (text: string) => setTurns((prev) => [...prev.slice(0, -1), { role: "assistant", content: text }]);
    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: history.slice(-MAX_HISTORY), page }),
        signal: controller.signal,
      });
      const source = res.headers.get(AI_SOURCE_HEADER);
      if (!source || !res.body) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? `Request failed (${res.status})`);
      }
      setOffline(source === "fallback");
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let text = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
        setAnswer(text);
      }
      setAnswer(text + decoder.decode());
    } catch (err) {
      if (!controller.signal.aborted) setAnswer(err instanceof Error ? `Something went wrong: ${err.message}` : "Something went wrong.");
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setBusy(false);
      setTurns((prev) => (prev.at(-1)?.content === "" ? prev.slice(0, -1) : prev));
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send(question);
  }

  function reset() {
    abortRef.current?.abort();
    setTurns([]);
    setOffline(false);
    inputRef.current?.focus();
  }

  if (!open) {
    return (
      <Button
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const r = e.currentTarget.getBoundingClientRect();
          dragRef.current = { px: e.clientX, py: e.clientY, x: pos.x, y: pos.y, w: r.width, h: r.height, moved: false };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const next = dragTo(e);
          if (next) setDragPos(next);
        }}
        onPointerUp={(e) => {
          const next = dragTo(e);
          const moved = dragRef.current?.moved;
          dragRef.current = null;
          if (!moved) return;
          suppressClick.current = true;
          writePos(next ?? pos);
          setDragPos(null);
        }}
        onPointerCancel={() => {
          dragRef.current = null;
          setDragPos(null);
        }}
        onClick={() => {
          if (suppressClick.current) {
            suppressClick.current = false;
            return;
          }
          setOpen(true);
        }}
        style={{
          right: `clamp(0.5rem, ${pos.x}px, calc(100vw - 7.5rem))`,
          bottom: `clamp(0.5rem, ${pos.y}px, calc(100svh - 3.5rem))`,
        }}
        className={cn(
          "fixed z-50 h-11 touch-none rounded-full px-4 shadow-lg select-none",
          dragPos ? "cursor-grabbing" : "cursor-grab",
        )}
        title="Ask AI · drag to move"
        aria-label="Ask AI about this page or anything else"
      >
        <SparklesIcon data-icon="inline-start" aria-hidden />
        Ask AI
      </Button>
    );
  }

  return (
    <section
      role="dialog"
      aria-label="Ask AI"
      onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
      style={{
        right: `clamp(0.5rem, ${pos.x}px, calc(100vw - min(25rem, 100vw - 2rem) - 0.5rem))`,
        bottom: `clamp(0.5rem, ${pos.y}px, calc(100svh - min(36rem, 100svh - 2rem) - 0.5rem))`,
      }}
      className="fixed z-50 flex h-[min(36rem,calc(100svh-2rem))] w-[min(25rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-2xl"
    >
      <header className="flex items-start gap-2 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-1.5 text-sm font-semibold">
            <SparklesIcon className="size-4 text-primary" aria-hidden />
            Ask AI
          </h2>
          <p className="truncate text-xs text-muted-foreground">
            On: <span className="text-foreground">{page.label}</span>
          </p>
        </div>
        {turns.length > 0 && (
          <Button variant="ghost" size="icon" onClick={reset} aria-label="Start a new chat">
            <RotateCcwIcon aria-hidden />
          </Button>
        )}
        <Button variant="ghost" size="icon" onClick={() => setOpen(false)} aria-label="Close chat">
          <XIcon aria-hidden />
        </Button>
      </header>

      <div ref={scrollRef} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-3" aria-live="polite">
        {turns.length === 0 ? (
          <div className="flex flex-col gap-2 text-sm">
            <p className="text-muted-foreground">Ask anything: about this page, a contract, the risk scores, the model, or contract terms in general.</p>
            {suggestions(pathname, hasContract).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => void send(s)}
                className="rounded-lg border px-3 py-2 text-left text-sm transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                {s}
              </button>
            ))}
          </div>
        ) : (
          turns.map((t, i) =>
            t.role === "user" ? (
              <p key={i} className="max-w-[85%] self-end rounded-lg bg-primary px-3 py-2 text-sm text-primary-foreground">
                {t.content}
              </p>
            ) : t.content ? (
              <div key={i} className="max-w-[95%]">
                <RichText text={t.content} />
              </div>
            ) : (
              <p key={i} className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2Icon className="size-4 animate-spin" aria-hidden />
                Thinking…
              </p>
            ),
          )
        )}
      </div>

      <form onSubmit={onSubmit} className="flex items-center gap-2 border-t px-3 py-3">
        <Input
          ref={inputRef}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask anything…"
          aria-label="Message the AI assistant"
          maxLength={1000}
          disabled={busy}
        />
        {busy ? (
          <Button type="button" size="icon" variant="outline" onClick={() => abortRef.current?.abort()} aria-label="Stop">
            <SquareIcon aria-hidden />
          </Button>
        ) : (
          <Button type="submit" size="icon" disabled={!question.trim()} aria-label="Send">
            <SendHorizontalIcon aria-hidden />
          </Button>
        )}
      </form>
      <p className={cn("px-4 pb-2 text-[11px] text-muted-foreground", offline && "text-amber-700 dark:text-amber-400")}>
        {offline ? "AI unavailable right now — showing a notice instead." : "Claude Haiku 5.5 · provisional, not legal advice"}
      </p>
    </section>
  );
}
