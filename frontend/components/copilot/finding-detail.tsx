"use client";

import type { ReactNode } from "react";
import { BadgeCheck, CircleDashed, Flag, Info, MapPin, Target } from "lucide-react";
import { cn } from "@/lib/utils";
import { LEVEL_STYLES, LOCALIZATION_LABELS, SIGNAL_LABELS, SIGNAL_STATUS_LABELS, humanize } from "@/lib/labels";
import { SIGNALS, type EvidenceGroup, type Finding, type RuleMatch, type Signal } from "@/lib/types";
import { RiskBadge } from "@/components/risk-badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { isCategoryDefault, isWordingSupported, pct } from "./utils";

export function FindingDetail({
  group,
  findings,
  finding,
  onSelectFinding,
}: {
  group: EvidenceGroup;
  findings: Finding[];
  finding: Finding | null;
  onSelectFinding: (index: number) => void;
}) {
  return (
    <div className="space-y-5">
      <section aria-labelledby="group-heading" className="space-y-2">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="font-medium tracking-wide uppercase">Evidence group</span>
          <span className="tabular-nums">
            · chars {group.start.toLocaleString("en-US")}–{group.end.toLocaleString("en-US")}
          </span>
        </div>
        <h2 id="group-heading" className="text-base leading-snug font-semibold">
          {group.categories.join(" · ")}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <RiskBadge level={group.level} score={group.score} />
          {!group.substantive && <Chip>Non-substantive</Chip>}
          <Chip>
            {findings.length} finding{findings.length === 1 ? "" : "s"}
          </Chip>
        </div>
      </section>

      {findings.length > 1 && (
        <div role="tablist" aria-label="Findings in group" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
          {findings.map((f) => {
            const active = f.index === finding?.index;
            return (
              <button
                key={f.index}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => onSelectFinding(f.index)}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors",
                  active ? "border-primary/40 bg-primary/5 font-medium text-foreground" : "text-muted-foreground hover:bg-muted",
                )}
              >
                <span className={cn("size-1.5 rounded-full", LEVEL_STYLES[f.level].dot)} />
                {f.category}
                <span className="tabular-nums opacity-70">{f.total}/8</span>
              </button>
            );
          })}
        </div>
      )}

      {finding ? <FindingBody finding={finding} /> : <p className="text-sm text-muted-foreground">No findings in this group.</p>}
    </div>
  );
}

function FindingBody({ finding: f }: { finding: Finding }) {
  return (
    <div className="space-y-5" role="tabpanel">
      <section className="rounded-xl border bg-card p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">Finding</p>
            <p className="font-medium">{f.category}</p>
          </div>
          <div className="text-right">
            <p className={cn("text-2xl leading-none font-semibold tabular-nums", LEVEL_STYLES[f.level].text)}>
              {f.total}
              <span className="text-sm font-normal text-muted-foreground">/8</span>
            </p>
            <p className={cn("mt-1 text-xs font-medium", LEVEL_STYLES[f.level].text)}>{f.level}</p>
          </div>
        </div>

        <div className="mt-4 space-y-3">
          {SIGNALS.map((s) => (
            <SignalRow key={s} signal={s} value={f.signals[s]} start={f.startingScores[s]} status={f.signalStatus[s]} />
          ))}
        </div>
        <SignalLegend />
      </section>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        <Field
          label="Model probability"
          hint="Legal-BERT confidence that this category is present. It is not a risk score."
          value={<span className="tabular-nums">{pct(f.probability)}</span>}
        />
        <Field
          label="Localization"
          hint="How precisely the clause passage was located in the text."
          value={
            <span className="inline-flex items-center gap-1">
              <MapPin className="size-3.5 text-muted-foreground" />
              {LOCALIZATION_LABELS[f.localization] ?? humanize(f.localization)}
            </span>
          }
        />
        <Field
          label="Primary triage"
          value={
            f.includedInTriage ? (
              <span className="inline-flex items-center gap-1 text-primary">
                <Target className="size-3.5" /> Included
              </span>
            ) : (
              <span className="text-muted-foreground">Not included</span>
            )
          }
        />
        <Field
          label="Review status"
          value={
            f.needsReview ? (
              <span className="inline-flex items-center gap-1 text-risk-review">
                <Flag className="size-3.5" /> Needs review
              </span>
            ) : (
              <span className="text-muted-foreground">No flag raised</span>
            )
          }
        />
      </dl>

      {f.reviewReasons.length > 0 && (
        <TagList title="Why review is needed" items={f.reviewReasons} tone="review" />
      )}

      <RuleMatches matches={f.ruleMatches} />

      {f.limitations.length > 0 && <TagList title="Limitations" items={f.limitations} tone="muted" />}
    </div>
  );
}

function SignalRow({ signal, value, start, status }: { signal: Signal; value: number; start: number; status: string }) {
  const meta = SIGNAL_LABELS[signal];
  const supported = isWordingSupported(status);
  const isDefault = !supported && isCategoryDefault(status);
  const fill = supported ? "bg-primary" : isDefault ? "bg-muted-foreground/45" : "bg-risk-review/70";
  const label = SIGNAL_STATUS_LABELS[status] ?? (supported ? "Supported by wording" : humanize(status));
  const shortLabel = supported ? "Wording" : isDefault ? "Default" : status === "deferred_for_review" ? "Deferred" : label;
  return (
    <div className="grid grid-cols-[6rem_auto_minmax(0,1fr)] items-center gap-2.5">
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" className="inline-flex items-center gap-1 text-left text-sm decoration-dotted underline-offset-4 hover:underline">
            {meta.label}
            <Info className="size-3 text-muted-foreground" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="left">{meta.hint}</TooltipContent>
      </Tooltip>
      <div className="flex items-center gap-1.5" role="meter" aria-valuemin={0} aria-valuemax={2} aria-valuenow={value} aria-label={`${meta.label} ${value} of 2`}>
        {[0, 1].map((i) => (
          <span
            key={i}
            className={cn(
              "h-2 w-7 rounded-[3px]",
              i < value ? fill : isDefault ? "border border-dashed border-muted-foreground/40" : "bg-muted",
            )}
          />
        ))}
        <span className="ml-1 w-7 text-xs tabular-nums text-muted-foreground">{value}/2</span>
      </div>
      <span
        className={cn(
          "inline-flex w-fit items-center gap-1 justify-self-end rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
          supported && "bg-primary/10 text-primary",
          isDefault && "border border-dashed text-muted-foreground",
          !supported && !isDefault && "bg-risk-review-bg text-risk-review",
        )}
        title={start !== value ? `${label} · category starting score ${start}/2` : label}
        aria-label={label}
      >
        {supported ? <BadgeCheck className="size-3" /> : isDefault ? <CircleDashed className="size-3" /> : <Flag className="size-3" />}
        {shortLabel}
      </span>
    </div>
  );
}

function SignalLegend() {
  return (
    <p className="mt-4 border-t pt-3 text-[11px] leading-relaxed text-muted-foreground">
      <span className="font-medium text-foreground">Category default</span> scores come from the category profile and have not
      been checked against this wording. <span className="font-medium text-primary">Supported by wording</span> means a wording
      rule matched this passage. All scores are a provisional heuristic, not human-reviewed and not legal advice.
    </p>
  );
}

function RuleMatches({ matches }: { matches: RuleMatch[] }) {
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
        Wording rules <span className="tabular-nums">({matches.length})</span>
      </h3>
      {matches.length === 0 ? (
        <p className="text-sm text-muted-foreground">No wording rule matched this passage.</p>
      ) : (
        <ul className="space-y-2">
          {matches.map((r, i) => (
            <li key={`${r.rule_id}-${i}`} className="space-y-2 rounded-lg border p-3 text-sm">
              <div className="flex flex-wrap items-center gap-1.5">
                <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] break-all">{r.rule_id}</code>
                <Chip>{SIGNAL_LABELS[r.signal]?.label ?? humanize(r.signal)}</Chip>
                <Chip className={r.status === "applied" ? "border-primary/30 text-primary" : undefined}>{humanize(r.status)}</Chip>
                <span className="ml-auto text-xs tabular-nums text-muted-foreground">
                  {r.starting_score} → {r.final_score}
                  {r.proposed_score !== r.final_score && ` (proposed ${r.proposed_score})`}
                </span>
              </div>
              {r.quote && (
                <blockquote className="border-l-2 pl-3 font-serif text-[13px] leading-relaxed text-foreground/80">“{r.quote}”</blockquote>
              )}
              {r.explanation && <p className="text-xs leading-relaxed text-muted-foreground">{r.explanation}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function TagList({ title, items, tone }: { title: string; items: string[]; tone: "review" | "muted" }) {
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h3>
      <ul className="flex flex-wrap gap-1.5">
        {items.map((r) => (
          <li
            key={r}
            className={cn(
              "rounded-md px-2 py-1 text-xs",
              tone === "review" ? "bg-risk-review-bg text-risk-review" : "bg-muted text-muted-foreground",
            )}
          >
            {humanize(r)}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Field({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1 text-xs text-muted-foreground">
        {label}
        {hint && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" aria-label={`About ${label}`}>
                <Info className="size-3" />
              </button>
            </TooltipTrigger>
            <TooltipContent>{hint}</TooltipContent>
          </Tooltip>
        )}
      </dt>
      <dd className="mt-0.5">{value}</dd>
    </div>
  );
}

function Chip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] text-muted-foreground", className)}>
      {children}
    </span>
  );
}
