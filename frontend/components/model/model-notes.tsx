import type { ReactNode } from "react";

export interface ModelNotesProps {
  threshold: number;
  maxLength: number | null;
  testContracts: number | null;
  demoContracts: number;
  demoSplit: string;
  categoriesScored: number | null;
  totalCategories: number;
  fewCount: number;
}

function Note({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-sm font-medium">{title}</dt>
      <dd className="text-sm leading-relaxed text-muted-foreground">{children}</dd>
    </div>
  );
}

export function ModelNotes(p: ModelNotesProps) {
  return (
    <dl className="grid gap-x-10 gap-y-5 md:grid-cols-2">
      <Note title="Chunk level vs contract level">
        Contracts are split into chunks{p.maxLength != null ? ` of up to ${p.maxLength} tokens` : ""} and the model predicts
        which of the {p.totalCategories} clause categories each chunk contains. Chunk-level scores grade every chunk.
        Contract-level scores aggregate chunk predictions to ask only whether a category appears anywhere in the contract,
        which is easier and closer to how a reviewer uses the output.
      </Note>
      <Note title="Macro vs micro F1">
        Macro F1 averages the per-category F1 scores, so rare clauses count as much as common ones. Micro F1 pools every
        decision, so frequent categories dominate it. Macro is the stricter headline here
        {p.categoriesScored != null ? `; it covers the ${p.categoriesScored} categories with test examples` : ""}.
      </Note>
      <Note title={`Decision threshold ${p.threshold}`}>
        A category counts as detected when its predicted probability is at least {p.threshold}. The same threshold applies
        to every category. The probability means a clause of that type is present; it says nothing about risk.
      </Note>
      <Note title="Limitations">
        Model scores come from the held-out test split
        {p.testContracts != null ? ` (${p.testContracts} contracts)` : ""}. The triage demo elsewhere in Contract Risk Review runs on
        the {p.demoContracts} {p.demoSplit} contracts, never the test set. {p.fewCount > 0 && `${p.fewCount} categories have few test examples, so their F1 is noisy. `}
        These metrics measure clause detection only. They do not validate the risk rubric, which is a provisional heuristic,
        has not been reviewed by a person, and is not legal advice.
      </Note>
    </dl>
  );
}
