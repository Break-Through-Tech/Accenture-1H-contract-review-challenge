"use client";

import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Loader2Icon, SendHorizontalIcon, SparklesIcon, SquareIcon } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { AI_REASON_HEADER, AI_SOURCE_HEADER, type AiReason, type AiSource, type ChatTurn } from "@/lib/ai/types";
import type { Finding } from "@/lib/types";

interface AiAssistantProps {
  contractId: string;
  contractTitle: string;
  contractType: string;
  finding: Finding | null;
  excerpt: string | null;
}

interface Origin {
  source: AiSource;
  reason: AiReason;
}

const FALLBACK_TOASTS: Partial<Record<AiReason, string>> = {
  rate_limited: "Too many AI requests — showing the offline explanation.",
  budget_exhausted: "AI budget reached — showing the offline explanation.",
};

export function AiAssistant(props: AiAssistantProps) {
  const key = props.finding ? `${props.contractId}:${props.finding.evidenceId}:${props.finding.index}` : "none";
  return <AssistantCard key={key} {...props} />;
}

function AssistantCard({ contractId, contractTitle, contractType, finding, excerpt }: AiAssistantProps) {
  const [explanation, setExplanation] = useState("");
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState<"explain" | "chat" | null>(null);
  const [origin, setOrigin] = useState<Origin | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => () => abortRef.current?.abort(), []);

  const disabled = finding === null;

  async function run(route: "explain" | "chat", extra: object, onText: (text: string) => void) {
    if (!finding) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(route);
    try {
      const res = await fetch(`/api/${route}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contractId, contractTitle, contractType, finding, excerpt, ...extra }),
        signal: controller.signal,
      });
      const source = res.headers.get(AI_SOURCE_HEADER) as AiSource | null;
      if (!source || !res.body) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error ?? `Request failed (${res.status})`);
      }
      const reason = (res.headers.get(AI_REASON_HEADER) ?? "ok") as AiReason;
      setOrigin({ source, reason });
      if (source === "fallback" && reason !== "not_configured") {
        toast.warning(FALLBACK_TOASTS[reason] ?? "AI is unavailable — showing the offline explanation.");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let text = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
        onText(text);
      }
      text += decoder.decode();
      onText(text);
    } catch (err) {
      if (!controller.signal.aborted) {
        toast.error(err instanceof Error ? err.message : "Something went wrong.");
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setBusy(null);
    }
  }

  function explain() {
    setExplanation("");
    void run("explain", {}, setExplanation);
  }

  function ask(e: FormEvent) {
    e.preventDefault();
    const content = question.trim().slice(0, 1000);
    if (!content || busy) return;
    const history: ChatTurn[] = [...turns, { role: "user", content }];
    setTurns([...history, { role: "assistant", content: "" }]);
    setQuestion("");
    void run("chat", { messages: history.slice(-6) }, (text) =>
      setTurns((prev) => [...prev.slice(0, -1), { role: "assistant", content: text }]),
    ).then(() => setTurns((prev) => (prev.at(-1)?.content === "" ? prev.slice(0, -1) : prev)));
  }

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5">
          <SparklesIcon className="size-4 text-primary" aria-hidden />
          AI explanation
        </CardTitle>
        <CardDescription>Grounded in this excerpt and its rubric scores. Runs only when you ask.</CardDescription>
        {origin && (
          <CardAction>
            <Badge variant={origin.source === "claude" ? "secondary" : "outline"}>
              {origin.source === "claude"
                ? "Powered by Claude Haiku 5.5"
                : origin.reason === "not_configured"
                  ? "Offline explanation (AI not configured)"
                  : "Offline explanation"}
            </Badge>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {disabled ? (
          <p className="text-muted-foreground">Select a clause to explain it.</p>
        ) : explanation ? (
          <div aria-live="polite" aria-busy={busy === "explain"}>
            <RichText text={explanation} />
          </div>
        ) : busy === "explain" ? (
          <p className="flex items-center gap-2 text-muted-foreground" aria-live="polite">
            <Loader2Icon className="size-4 animate-spin" aria-hidden />
            Reading the clause…
          </p>
        ) : (
          <Button onClick={explain} disabled={busy !== null} className="self-start">
            <SparklesIcon data-icon="inline-start" aria-hidden />
            Explain this clause
          </Button>
        )}

        {turns.length > 0 && (
          <div className="flex flex-col gap-2 border-t pt-3" aria-live="polite">
            {turns.map((t, i) =>
              t.role === "user" ? (
                <p key={i} className="self-end rounded-lg bg-muted px-2.5 py-1.5 text-sm">
                  {t.content}
                </p>
              ) : t.content ? (
                <RichText key={i} text={t.content} />
              ) : (
                <Loader2Icon key={i} className="size-4 animate-spin text-muted-foreground" aria-label="Answering" />
              ),
            )}
          </div>
        )}

        {!disabled && (
          <form onSubmit={ask} className="flex items-center gap-2">
            <Input
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask about this clause…"
              aria-label="Ask a follow-up question about this clause"
              maxLength={1000}
              disabled={busy !== null}
            />
            {busy ? (
              <Button type="button" size="icon" variant="outline" onClick={() => abortRef.current?.abort()} aria-label="Stop">
                <SquareIcon aria-hidden />
              </Button>
            ) : (
              <Button type="submit" size="icon" disabled={!question.trim()} aria-label="Send question">
                <SendHorizontalIcon aria-hidden />
              </Button>
            )}
          </form>
        )}
      </CardContent>
    </Card>
  );
}

function inline(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      <strong key={i} className="font-medium">
        {part.slice(2, -2)}
      </strong>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

function RichText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (!bullets.length) return;
    blocks.push(
      <ul key={blocks.length} className="ml-4 list-disc space-y-0.5">
        {bullets.map((b, i) => (
          <li key={i}>{inline(b)}</li>
        ))}
      </ul>,
    );
    bullets = [];
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (/^[-•*]\s+/.test(line)) {
      bullets.push(line.replace(/^[-•*]\s+/, ""));
      continue;
    }
    flush();
    if (!line) continue;
    const heading = /^\*\*[^*]+\*\*:?$/.test(line);
    const muted = line.startsWith("Provisional — not legal advice");
    blocks.push(
      <p key={blocks.length} className={heading ? "pt-1 font-medium" : muted ? "text-xs text-muted-foreground" : undefined}>
        {heading ? line.replace(/\*\*/g, "").replace(/:$/, "") : inline(line)}
      </p>,
    );
  }
  flush();
  return <div className="space-y-1.5 text-sm leading-relaxed">{blocks}</div>;
}
