import { ArrowDown, ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";

export interface PipelineStep {
  title: string;
  detail: string;
}

function StageRow({ label, caption, steps, offset, tone }: {
  label: string;
  caption: string;
  steps: PipelineStep[];
  offset: number;
  tone: "model" | "rubric";
}) {
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span
          className={cn(
            "text-xs font-semibold uppercase tracking-wider",
            tone === "model" ? "text-primary" : "text-muted-foreground",
          )}
        >
          {label}
        </span>
        <span className="text-xs text-muted-foreground">{caption}</span>
      </div>
      <ol className="flex flex-col items-stretch gap-1 md:flex-row md:gap-0" start={offset + 1}>
        {steps.map((step, i) => (
          <li key={step.title} className="flex flex-col items-stretch md:flex-1 md:flex-row md:items-center">
            {i > 0 && (
              <div className="flex justify-center py-1 text-muted-foreground/60 md:px-1.5 md:py-0" aria-hidden>
                <ArrowDown className="size-4 md:hidden" />
                <ArrowRight className="hidden size-4 md:block" />
              </div>
            )}
            <div
              className={cn(
                "flex h-full flex-1 flex-col rounded-lg border bg-card p-4",
                tone === "model" && "border-primary/25",
              )}
            >
              <span
                className={cn(
                  "mb-2 inline-flex size-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
                  tone === "model" ? "bg-primary/10 text-primary" : "bg-muted text-foreground",
                )}
                aria-hidden
              >
                {offset + i + 1}
              </span>
              <span className="text-sm font-medium leading-snug">{step.title}</span>
              <span className="mt-1 text-xs leading-relaxed text-muted-foreground">{step.detail}</span>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function PipelineDiagram({ detection, triage }: { detection: PipelineStep[]; triage: PipelineStep[] }) {
  return (
    <figure className="space-y-6" aria-label="Contract Risk Review pipeline, from contract text to reviewer queue">
      <StageRow
        label="Clause detection"
        caption="Trained model"
        steps={detection}
        offset={0}
        tone="model"
      />
      <div className="flex justify-center text-muted-foreground/60" aria-hidden>
        <ArrowDown className="size-4" />
      </div>
      <StageRow
        label="Risk triage"
        caption="Rule-based heuristics, no training"
        steps={triage}
        offset={detection.length}
        tone="rubric"
      />
    </figure>
  );
}
