"use client";

import { memo, useEffect, useMemo, useRef, type KeyboardEvent, type MouseEvent } from "react";
import { cn } from "@/lib/utils";
import { LEVEL_STYLES } from "@/lib/labels";
import type { ClauseLevel, EvidenceGroup } from "@/lib/types";
import { compareByRisk } from "./utils";

interface Segment {
  start: number;
  end: number;
  groupIds: string[]; // highest-risk group first
  level: ClauseLevel | null;
}

// Groups may overlap or touch, so cut the text at every boundary and record which groups cover each piece.
function buildSegments(length: number, groups: EvidenceGroup[]): Segment[] {
  const spans = groups
    .map((g) => ({ g, start: Math.max(0, Math.min(length, g.start)), end: Math.max(0, Math.min(length, g.end)) }))
    .filter((s) => s.end > s.start);
  const points = [...new Set([0, length, ...spans.flatMap((s) => [s.start, s.end])])].sort((a, b) => a - b);
  const segments: Segment[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const start = points[i];
    const end = points[i + 1];
    const covering = spans.filter((s) => s.start <= start && s.end >= end).map((s) => s.g);
    covering.sort(compareByRisk);
    const last = segments[segments.length - 1];
    if (!covering.length && last && !last.groupIds.length) {
      last.end = end;
      continue;
    }
    segments.push({ start, end, groupIds: covering.map((g) => g.id), level: covering[0]?.level ?? null });
  }
  return segments;
}

const DocumentText = memo(function DocumentText({
  text,
  segments,
  labels,
}: {
  text: string;
  segments: Segment[];
  labels: Map<string, string>;
}) {
  return (
    <>
      {segments.map((s) => {
        const chunk = text.slice(s.start, s.end);
        if (!s.level) return chunk;
        const style = LEVEL_STYLES[s.level];
        return (
          <mark
            key={s.start}
            data-groups={s.groupIds.join(" ")}
            role="button"
            tabIndex={0}
            title={`${s.level} · ${labels.get(s.groupIds[0]) ?? ""}`}
            className={cn(
              "cursor-pointer rounded-[3px] border-b-2 text-inherit box-decoration-clone transition-[background-color,box-shadow,border-color] duration-200 hover:brightness-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
              style.bg,
              style.border,
              "data-[dimmed=true]:border-dashed data-[dimmed=true]:border-border data-[dimmed=true]:bg-transparent",
              "data-[selected=true]:border-primary data-[selected=true]:shadow-[0_0_0_2px_var(--primary)] data-[selected=true]:brightness-100",
            )}
          >
            {chunk}
          </mark>
        );
      })}
    </>
  );
});

export interface FocusRequest {
  groupId: string;
  nonce: number;
}

export function DocumentViewer({
  text,
  groups,
  selectedGroupId,
  focusRequest,
  visibleGroupIds,
  onSelectGroup,
}: {
  text: string;
  groups: EvidenceGroup[];
  selectedGroupId: string | null;
  focusRequest: FocusRequest | null;
  visibleGroupIds: Set<string>;
  onSelectGroup: (id: string, scroll: boolean) => void;
}) {
  const docRef = useRef<HTMLDivElement>(null);
  const segments = useMemo(() => buildSegments(text.length, groups), [text.length, groups]);
  const labels = useMemo(() => new Map(groups.map((g) => [g.id, g.categories.join(", ")])), [groups]);
  const sortedByPosition = useMemo(() => [...groups].sort((a, b) => a.start - b.start), [groups]);

  useEffect(() => {
    const root = docRef.current;
    if (!root) return;
    root.querySelectorAll("mark[data-selected]").forEach((el) => el.removeAttribute("data-selected"));
    if (!selectedGroupId) return;
    root
      .querySelectorAll(`mark[data-groups~="${CSS.escape(selectedGroupId)}"]`)
      .forEach((el) => el.setAttribute("data-selected", "true"));
  }, [selectedGroupId, segments]);

  useEffect(() => {
    const root = docRef.current;
    if (!root) return;
    root.querySelectorAll<HTMLElement>("mark[data-groups]").forEach((el) => {
      const ids = el.dataset.groups!.split(" ");
      if (ids.some((id) => visibleGroupIds.has(id))) el.removeAttribute("data-dimmed");
      else el.setAttribute("data-dimmed", "true");
    });
  }, [visibleGroupIds, segments]);

  useEffect(() => {
    if (!focusRequest) return;
    const els = docRef.current?.querySelectorAll<HTMLElement>(
      `mark[data-groups~="${CSS.escape(focusRequest.groupId)}"]`,
    );
    if (!els?.length) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    els[0].scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
    if (reduce) return;
    els.forEach((el) =>
      el.animate(
        [
          { boxShadow: "0 0 0 2px var(--primary)" },
          { boxShadow: "0 0 0 7px color-mix(in oklch, var(--primary) 25%, transparent)" },
          { boxShadow: "0 0 0 2px var(--primary)" },
        ],
        { duration: 900, easing: "cubic-bezier(0.23, 1, 0.32, 1)", delay: 250 },
      ),
    );
  }, [focusRequest]);

  const activate = (target: EventTarget) => {
    const mark = (target as HTMLElement).closest<HTMLElement>("mark[data-groups]");
    const id = mark?.dataset.groups?.split(" ")[0];
    if (id) onSelectGroup(id, false);
  };
  const onClick = (e: MouseEvent) => {
    if (window.getSelection()?.toString()) return;
    activate(e.target);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      if ((e.target as HTMLElement).tagName !== "MARK") return;
      e.preventDefault();
      activate(e.target);
    }
  };

  return (
    <div className="relative flex min-h-0 flex-1">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain max-xl:max-h-[70svh]">
        <article
          ref={docRef}
          onClick={onClick}
          onKeyDown={onKeyDown}
          aria-label="Contract text"
          className="mx-auto max-w-[76ch] whitespace-pre-wrap break-words px-5 py-8 font-serif text-[15px] leading-7 text-foreground/90 2xl:px-10"
        >
          <DocumentText text={text} segments={segments} labels={labels} />
        </article>
      </div>
      {text.length > 0 && groups.length > 0 && (
        <nav
          aria-label="Evidence positions in document"
          className="relative my-3 mr-1.5 w-2.5 shrink-0 rounded-full bg-muted"
        >
          {sortedByPosition.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => onSelectGroup(g.id, true)}
              title={`${g.categories.join(", ")} · ${g.level} ${g.score}/8`}
              aria-label={`Jump to ${g.categories.join(", ")}`}
              data-selected={g.id === selectedGroupId || undefined}
              className={cn(
                "absolute inset-x-0 min-h-1 rounded-full opacity-80 transition-[opacity,transform] hover:opacity-100 data-[selected]:scale-x-150 data-[selected]:opacity-100 data-[selected]:ring-2 data-[selected]:ring-primary",
                LEVEL_STYLES[g.level].dot,
                !visibleGroupIds.has(g.id) && "opacity-25",
              )}
              style={{
                top: `${(g.start / text.length) * 100}%`,
                height: `${((g.end - g.start) / text.length) * 100}%`,
              }}
            />
          ))}
        </nav>
      )}
    </div>
  );
}
