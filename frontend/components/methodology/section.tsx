import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Section({ id, eyebrow, title, intro, children, className }: {
  id: string;
  eyebrow?: string;
  title: string;
  intro?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className={cn("scroll-mt-6", className)}>
      {eyebrow && <p className="text-xs font-semibold uppercase tracking-wider text-primary">{eyebrow}</p>}
      <h2 id={`${id}-title`} className="mt-1 text-xl font-semibold tracking-tight">
        {title}
      </h2>
      {intro && <div className="mt-3 max-w-prose space-y-3 text-[15px] leading-7 text-muted-foreground">{intro}</div>}
      <div className="mt-6">{children}</div>
    </section>
  );
}

export interface GlossaryTerm {
  key: string;
  term: string;
  description: string;
  count?: number;
}

export function Glossary({ terms, countLabel }: { terms: GlossaryTerm[]; countLabel?: string }) {
  return (
    <dl className="divide-y rounded-lg border bg-card">
      {terms.map((t) => (
        <div key={t.key} className="grid gap-1 px-4 py-3 sm:grid-cols-[minmax(0,14rem)_1fr_auto] sm:gap-4">
          <dt className="text-sm font-medium">
            {t.term}
            <code className="mt-0.5 block truncate font-mono text-[11px] font-normal text-muted-foreground">{t.key}</code>
          </dt>
          <dd className="text-sm leading-relaxed text-muted-foreground">{t.description}</dd>
          {t.count != null && (
            <dd className="text-sm tabular-nums text-muted-foreground sm:text-right">
              {t.count.toLocaleString("en-US")}
              {countLabel && <span className="sr-only"> {countLabel}</span>}
            </dd>
          )}
        </div>
      ))}
    </dl>
  );
}
