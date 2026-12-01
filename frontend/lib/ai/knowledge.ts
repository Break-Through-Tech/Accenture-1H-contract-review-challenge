import "server-only";
// Bundled into the route (not read from public/ at runtime) so it works in a serverless function.
import contractsJson from "@/public/data/contracts.json";
import metricsJson from "@/public/data/metrics.json";
import { BUCKETS } from "@/lib/labels";
import type { ContractSummary, Metrics } from "@/lib/types";

const contracts = contractsJson as unknown as ContractSummary[];
const metrics = metricsJson as unknown as Metrics;

const pct = (v: number | null | undefined) => (typeof v === "number" ? v.toFixed(3) : "n/a");

function modelBlock(): string {
  const f = metrics.finalModel;
  const ranked = metrics.perCategory.filter((c) => c.finalF1 != null).sort((a, b) => (b.finalF1 ?? 0) - (a.finalF1 ?? 0));
  const fmt = (c: (typeof ranked)[number]) => `${c.category} ${pct(c.finalF1)}`;
  const baselines = metrics.baselines.map((b) => `${b.model}: micro-F1 ${pct(b.testMicroF1)}, macro-F1 ${pct(b.testMacroF1)}`);
  return `Final model: ${f.run} (fine-tuned ${f.baseModel}, focal loss, best epoch ${f.bestEpoch}), 41 CUAD categories, multi-label, threshold 0.5, 512-token chunks.
Test, chunk level: micro-F1 ${pct(f.test.micro_f1)}, macro-F1 ${pct(f.test.macro_f1)}, micro precision ${pct(f.test.micro_precision)}, micro recall ${pct(f.test.micro_recall)}.
Test, contract level (category present anywhere in the contract): micro-F1 ${pct(f.testContract.micro_f1)}, macro-F1 ${pct(f.testContract.macro_f1)}.
Baselines (test): ${baselines.join("; ")}.
Best categories (test F1): ${ranked.slice(0, 5).map(fmt).join(", ")}.
Weakest categories (test F1): ${ranked.slice(-5).map(fmt).join(", ")}.`;
}

function portfolioBlock(): string {
  const r = metrics.riskRun;
  const levels = Object.entries(r.contractLevels).map(([k, v]) => `${k} ${v}`).join(", ");
  const rows = [...contracts]
    .sort((a, b) => (b.triage.score ?? -1) - (a.triage.score ?? -1) || b.triage.mediumGroups - a.triage.mediumGroups)
    .map(
      (c) =>
        `${c.company} | ${c.contractType} | ${c.triage.level}${c.triage.score == null ? "" : ` ${c.triage.score}/8`} | groups high ${c.triage.highGroups}, medium ${c.triage.mediumGroups}, low ${c.triage.lowGroups} | ${c.detectedCategories.length} categories detected`,
    );
  return `Demo portfolio: ${r.contracts} CUAD validation contracts (test contracts are blocked by design), risk pipeline ${r.pipelineVersion}.
Contract levels: ${levels}. Clause findings: ${r.clauseFindings} (${r.findingsInTriage} eligible for primary triage, ${r.findingsNeedingReview} flagged for review).
Contracts (company | type | level score | evidence groups | detected categories), riskiest first:
${rows.join("\n")}`;
}

export const SITE_KNOWLEDGE = `<app>
Contract Risk Review is a student project (Break Through Tech AI × Accenture, challenge 1H): Legal-BERT detects which of 41 CUAD clause categories appear in a contract, then a provisional four-signal rubric triages risk.
Pages: Triage dashboard (/) ranks contracts; Contract copilot (/contracts/<id>) shows the text with highlighted evidence groups, a clause navigator, signal breakdown and a per-clause AI explainer; Analyze (/analyze) lets users upload or paste new contracts, sent to a Hugging Face Space running the model (finished results are saved only in the user's own browser, not on any server, until they remove them); Model performance (/model); Methodology (/methodology).
Risk rubric: each clause finding gets four signals scored 0–2 (severity, scope, imbalance, exposure), summed to 0–8 (${BUCKETS}). Most signal scores are category defaults or deferred for review, not checked against the wording; a few are supported by wording rules. A contract's triage score comes from its findings eligible for primary triage; with none, the contract is marked Review Required. Categories the model did not detect are listed as "Not detected — review", never as a penalty. Nothing has been reviewed by a human.
</app>
<model>
${modelBlock()}
</model>
<portfolio>
${portfolioBlock()}
</portfolio>`;
