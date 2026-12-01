import type { Metadata } from "next";
import { AlertTriangle, FileSearch, GitCommit, Info } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { RiskBadge } from "@/components/risk-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PipelineDiagram, type PipelineStep } from "@/components/methodology/pipeline-diagram";
import { RubricExplorer, type RubricRow } from "@/components/methodology/rubric-explorer";
import { Glossary, Section, type GlossaryTerm } from "@/components/methodology/section";
import { getContract, getContracts, getMetrics, getRubric } from "@/lib/data";
import { BUCKETS, LOCALIZATION_LABELS, SIGNAL_LABELS, SIGNAL_STATUS_LABELS, humanize } from "@/lib/labels";
import { SIGNALS, type ClauseLevel, type ContractLevel } from "@/lib/types";

export const metadata: Metadata = { title: "Methodology" };

// Mirrors INFORMATIONAL plus the Competitive Restriction Exception carve-out in risk_scoring/scoring.py and aggregation.py.
const NON_SUBSTANTIVE = new Set([
  "Agreement Date",
  "Document Name",
  "Effective Date",
  "Expiration Date",
  "Governing Law",
  "Parties",
  "Competitive Restriction Exception",
]);

const LEVEL_ORDER: ClauseLevel[] = ["Low", "Medium", "High"];

const SIGNAL_STATUS_NOTES: Record<string, string> = {
  deferred_for_review:
    "The finding’s numeric score was deferred (unresolved negation, condition, reference, or unusable evidence), or a wording rule for this signal was deferred. The number shown is the retained value, kept for inspection.",
  unverified_default:
    "No wording rule matched. The value is the category’s starting profile — an assumption conditional on the category being correctly detected, not a reading of the clause.",
  wording_rule_supported:
    "A narrow, category-specific phrase rule matched quoted wording and set this signal. Still provisional and not human-reviewed.",
};

const LOCALIZATION_NOTES: Record<string, string> = {
  heuristic_passage:
    "Category-specific cues and sentence/paragraph boundaries picked a candidate passage. Only these can contribute to contract triage.",
  chunk_fallback:
    "No localization cue was found, so the whole 512-token chunk is kept. Excluded from triage; signals keep their defaults.",
  heading_only: "Only a heading was found, without its provision. Kept for review, excluded from triage.",
  incomplete_provision: "A recovered provision was truncated. Kept for review, excluded from numeric triage.",
  table_of_contents: "A table-of-contents entry, not an operative provision. Kept for review, excluded from triage.",
};

const REVIEW_REASON_NOTES: Record<string, string> = {
  numeric_triage_deferred_for_uncertainty:
    "Unresolved wording defers numeric triage. Provisional values stay visible for inspection, not as approved assessments.",
  negation_condition_or_reference_unresolved:
    "A negation, condition, or cross-reference in the sentence defers wording rules rather than being resolved automatically.",
  qualification_or_reference_requires_review:
    "The span contains wording that may be a qualification or cross-reference and needs to be read in context.",
  wording_adjustments_deferred_for_unlocalized_text:
    "The evidence is not a usable localized passage (a fallback, heading, contents entry, or incomplete context), so wording rules were not applied.",
  incomplete_right_context:
    "The span reaches the end of the model’s chunk without a sentence ending, so it is not usable for scoring.",
  incomplete_left_context:
    "The span starts at a chunk edge mid-sentence, so it is not usable for scoring.",
  overlapping_candidate_boundaries_merged:
    "Overlapping candidate spans were merged; the chain may combine distinct nearby provisions.",
  financial_exposure_unverified:
    "In a financial category, no wording rule set Exposure; it remains the category default.",
  no_localization_cue: "No category-specific cue matched inside the chunk (chunk fallback).",
  category_relevant_provision_not_established:
    "The passage lacks operative wording for its category (e.g. a bare heading or boilerplate), so it cannot set a score.",
  heading_without_provision: "A category heading was found without the provision that follows it.",
};

const LIMITATION_NOTES: Record<string, string> = {
  heuristic_localization_not_verified: "Passage boundaries come from heuristics and are candidate spans, not verified clause boundaries.",
  provisional_rubric_and_wording_rules: "The category profiles and wording rules are provisional and not frozen.",
  no_wording_rule_matched: "No wording rule matched; signals keep the category defaults.",
  business_consequence_unverified: "No wording rule set Severity for this substantive clause; it remains the category default.",
  party_balance_unknown_not_confirmed:
    "No wording rule set Imbalance. A zero imbalance means no asymmetry assumed, not balance verified.",
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function readBuckets(raw: unknown): Record<ClauseLevel, { min: number; max: number }> | null {
  if (!isRecord(raw)) return null;
  const out = {} as Record<ClauseLevel, { min: number; max: number }>;
  for (const level of LEVEL_ORDER) {
    const b = raw[level];
    if (!isRecord(b) || typeof b.min !== "number" || typeof b.max !== "number") return null;
    out[level] = { min: b.min, max: b.max };
  }
  return out;
}

function tally(counter: Map<string, number>, key: string) {
  counter.set(key, (counter.get(key) ?? 0) + 1);
}

function sorted(counter: Map<string, number>) {
  return [...counter.entries()].sort((a, b) => b[1] - a[1]);
}

// Export emits wording_rule_supported; labels.ts only knows wording_supported.
const statusLabel = (key: string) =>
  SIGNAL_STATUS_LABELS[key] ?? (key === "wording_rule_supported" ? SIGNAL_STATUS_LABELS.wording_supported : humanize(key));

const fmt = (n: number) => n.toLocaleString("en-US");

export default async function Page() {
  const [rubric, metrics, contracts] = await Promise.all([getRubric(), getMetrics(), getContracts()]);
  const details = await Promise.all(contracts.map((c) => getContract(c.id)));
  const run = metrics.riskRun;
  const model = metrics.finalModel;

  const buckets = readBuckets(rubric.proposed_total_score_buckets);
  const levelFor = (total: number): ClauseLevel | null =>
    buckets ? (LEVEL_ORDER.find((l) => total >= buckets[l].min && total <= buckets[l].max) ?? null) : null;
  const signalDefinitions = isRecord(rubric.signal_definitions) ? rubric.signal_definitions : {};
  const principles = Array.isArray(rubric.principles)
    ? rubric.principles.filter((p): p is string => typeof p === "string")
    : [];
  const purpose = typeof rubric.purpose === "string" ? rubric.purpose : null;
  const defaultInterpretation = typeof rubric.default_interpretation === "string" ? rubric.default_interpretation : null;

  const rows: RubricRow[] = Object.entries(rubric.profiles)
    .map(([category, p]) => {
      const total = SIGNALS.reduce((sum, s) => sum + p.initial_scores[s], 0);
      return {
        category,
        scores: p.initial_scores,
        total,
        level: levelFor(total),
        canSetContractScore: !NON_SUBSTANTIVE.has(category),
        explanation: p.starting_score_explanation,
        couldIncrease: p.wording_or_context_for_review.could_increase_risk,
        couldDecrease: p.wording_or_context_for_review.could_decrease_risk,
        exceptions: p.exceptions_and_qualifications,
        missingContext: p.missing_category_review.context,
        missingMayRequireReview: p.missing_category_review.may_require_review_depending_on_context,
        absenceAloneIncreasesRisk: p.missing_category_review.absence_alone_increases_risk,
      };
    })
    .sort((a, b) => a.category.localeCompare(b.category));

  const reasons = new Map<string, number>();
  const limitations = new Map<string, number>();
  const statuses = new Map<string, number>();
  let notDetected = 0;
  let notDetectedMayRequireReview = 0;
  let findings = 0;
  let deferredInTriage = 0;
  for (const d of details) {
    for (const f of d.findings) {
      findings++;
      f.reviewReasons.forEach((r) => tally(reasons, r));
      f.limitations.forEach((l) => tally(limitations, l));
      SIGNALS.forEach((s) => tally(statuses, f.signalStatus[s]));
      if (f.includedInTriage && SIGNALS.some((s) => f.signalStatus[s] === "deferred_for_review")) deferredInTriage++;
    }
    notDetected += d.notDetected.length;
    notDetectedMayRequireReview += d.notDetected.filter((n) => n.mayRequireReview).length;
  }
  const totalSignals = [...statuses.values()].reduce((a, b) => a + b, 0);
  const wordingSupported = statuses.get("wording_rule_supported") ?? 0;
  const humanReviewRequired = contracts.filter((c) => c.triage.assessmentStatus === "human_review_required").length;

  const contractHigh = run.contractLevels.High ?? 0;
  const clauseHigh = run.clauseLevels.High ?? 0;
  const categoryCount = rows.length;
  const maxLength = model.config.max_length ?? 512;
  const valContract = model.validationContract;

  const detectionSteps: PipelineStep[] = [
    { title: "Contract text", detail: "Full source text. It is never normalized, so every offset points back into the original." },
    {
      title: `Data checks & ${maxLength}-token chunking`,
      detail: `Quality checks on the CUAD data, then overlapping windows of up to ${maxLength} tokens (128-token overlap).`,
    },
    {
      title: "Legal-BERT clause detection",
      detail: `${model.baseModel} scores ${categoryCount} CUAD categories per chunk; a category is detected at probability ≥ ${run.threshold}.`,
    },
    {
      title: "Evidence localization",
      detail: "Category cues pick a candidate passage inside the chunk; otherwise the whole chunk is kept as a fallback.",
    },
  ];
  const triageSteps: PipelineStep[] = [
    {
      title: "Four-signal rubric",
      detail: "Severity, scope, imbalance, exposure (0–2 each) start from the category profile; narrow wording rules may adjust them.",
    },
    {
      title: "Evidence groups",
      detail: "Overlapping localized passages merge into one group across categories; each group takes its highest clause score.",
    },
    {
      title: "Contract triage score",
      detail: "The highest score among substantive groups, bucketed Low / Medium / High. No usable evidence → Review Required.",
    },
    {
      title: "Reviewer queue",
      detail: `Contracts are ordered for a person to read, with evidence, flags and non-detections. ${humanReviewRequired} of ${contracts.length} currently require human review.`,
    },
  ];

  const statusTerms: GlossaryTerm[] = sorted(statuses).map(([key, count]) => ({
    key,
    term: statusLabel(key),
    description:
      (SIGNAL_STATUS_NOTES[key] ?? "Status recorded by the risk pipeline.") +
      (key === "deferred_for_review" && deferredInTriage === 0 ? " In this run, no finding with a deferred signal sets a contract score." : ""),
    count,
  }));
  const localizationTerms: GlossaryTerm[] = Object.entries(run.localization)
    .sort((a, b) => b[1] - a[1])
    .map(([key, count]) => ({
      key,
      term: LOCALIZATION_LABELS[key] ?? humanize(key),
      description: LOCALIZATION_NOTES[key] ?? "Localization type recorded by the risk pipeline.",
      count,
    }));
  const reasonTerms: GlossaryTerm[] = sorted(reasons)
    .slice(0, 12)
    .map(([key, count]) => ({
      key,
      term: humanize(key),
      description: REVIEW_REASON_NOTES[key] ?? "Review flag raised by the risk pipeline. Flags never change a numeric score.",
      count,
    }));
  const limitationTerms: GlossaryTerm[] = sorted(limitations).map(([key, count]) => ({
    key,
    term: humanize(key),
    description: LIMITATION_NOTES[key] ?? "Limitation recorded by the risk pipeline.",
    count,
  }));

  const clauseTotals = Object.entries(run.clauseTotals)
    .map(([total, count]) => ({ total: Number(total), count }))
    .sort((a, b) => a.total - b.total);
  const maxTotalCount = Math.max(1, ...clauseTotals.map((t) => t.count));

  const contractLevelEntries = (["Low", "Medium", "High", "Review Required"] as ContractLevel[]).map((level) => ({
    level,
    count: run.contractLevels[level] ?? 0,
  }));

  const commit = run.riskScoringCommit;
  const provenance: { label: string; value: string; mono?: boolean; title?: string }[] = [
    { label: "Data split", value: humanize(run.split) },
    { label: "Pipeline version", value: run.pipelineVersion, mono: true },
    { label: "Rubric profile version", value: rubric.profile_version, mono: true },
    { label: "Rubric status", value: humanize(rubric.status) },
    { label: "Advisor review", value: humanize(rubric.advisor_review_status) },
    { label: "Risk scoring branch", value: run.riskScoringBranch, mono: true },
    { label: "Risk scoring commit", value: commit ? commit.slice(0, 10) : "Not recorded", mono: !!commit, title: commit ?? undefined },
    { label: "Detection model", value: model.run, mono: true },
    { label: "Base model", value: model.baseModel, mono: true },
    { label: "Best epoch", value: String(model.bestEpoch) },
    { label: "Detection threshold", value: `${run.threshold} (provisional, all categories)` },
    { label: "Probability source", value: run.probabilitySource, mono: true },
    { label: "Contracts / findings", value: `${fmt(run.contracts)} / ${fmt(run.clauseFindings)}` },
    { label: "Run date", value: "Not included in the exported data" },
  ];

  return (
    <>
      <PageHeader
        title="Methodology"
        description="How Contract Risk Review detects clauses and builds a provisional review queue — and what it cannot tell you."
      />
      <div className="mx-auto w-full max-w-5xl space-y-16 px-6 py-10">
        <div className="max-w-prose space-y-4">
          <p className="text-lg leading-8 text-foreground">
            Contract Risk Review reads a contract, finds which of the {categoryCount} CUAD clause categories appear, locates candidate
            passages, and scores them with a transparent four-signal rubric. The result is an ordering of contracts for a
            human reviewer — not a judgement about them.
          </p>
          <div className="flex gap-3 rounded-lg border border-risk-review/30 bg-risk-review-bg/60 p-4 text-sm leading-relaxed">
            <Info className="mt-0.5 size-4 shrink-0 text-risk-review" aria-hidden />
            <p>
              Every risk score here is a <strong>provisional heuristic, not human-reviewed, and not legal advice</strong>.
              Detection probability describes whether a category is present, never how risky it is.
            </p>
          </div>
        </div>

        <Section
          id="pipeline"
          eyebrow="Pipeline"
          title="From contract text to reviewer queue"
          intro={
            <p>
              Two stages run in sequence. A fine-tuned Legal-BERT model detects clause categories; a separate rule-based
              package, which involves no training, turns those detections into reviewable evidence and a triage score.
              Errors in the first stage flow into the second.
            </p>
          }
        >
          <PipelineDiagram detection={detectionSteps} triage={triageSteps} />
        </Section>

        <Section
          id="rubric"
          eyebrow="Rubric"
          title="Four signals, one total"
          intro={
            <>
              {purpose && <p>{purpose}</p>}
              <p>
                Each detected passage is scored on four signals from 0 to 2. Their sum (0–8) maps to a level: {BUCKETS}.
                Detection probabilities never affect these scores.
              </p>
            </>
          }
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {SIGNALS.map((s) => (
              <div key={s} className="rounded-lg border bg-card p-4">
                <p className="text-sm font-medium">{SIGNAL_LABELS[s].label}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{SIGNAL_LABELS[s].hint}</p>
                {typeof signalDefinitions[s] === "string" && (
                  <p className="mt-3 text-sm leading-relaxed">{signalDefinitions[s] as string}</p>
                )}
              </div>
            ))}
          </div>

          {buckets && (
            <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border bg-muted/30 px-4 py-3 text-sm">
              <span className="font-medium">Total score buckets</span>
              {LEVEL_ORDER.map((l) => (
                <span key={l} className="inline-flex items-center gap-2">
                  <RiskBadge level={l} />
                  <span className="tabular-nums text-muted-foreground">
                    {buckets[l].min}–{buckets[l].max}
                  </span>
                </span>
              ))}
            </div>
          )}

          <div className="mt-10 grid gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div className="max-w-prose">
              <h3 className="text-base font-semibold">How the contract triage score is derived</h3>
              <ol className="mt-3 list-decimal space-y-2 pl-5 text-[15px] leading-7 text-muted-foreground">
                <li>Each clause starts from its category profile; narrow phrase rules may set individual signals.</li>
                <li>
                  Only localized passages are usable. Chunk fallbacks, headings, contents entries, and malformed or deferred
                  findings are excluded from triage but kept for review.
                </li>
                <li>Overlapping usable passages form one evidence group, across categories. Each group takes its highest clause score.</li>
                <li>
                  The contract takes the highest score among <em>substantive</em> groups. Informational categories (dates,
                  parties, document name, governing law) and Competitive Restriction Exception cannot set it.
                </li>
                <li>
                  If no usable substantive evidence remains, the score is empty and the contract is <RiskBadge level="Review Required" />.
                </li>
              </ol>
              <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
                The score measures the highest detected concern, not cumulative exposure or confirmed safety. Group counts
                describe provisional evidence groups, not verified legal clauses.
              </p>
            </div>
            {principles.length > 0 && (
              <div>
                <h3 className="text-base font-semibold">Principles stated in the rubric</h3>
                <ul className="mt-3 space-y-2 text-sm leading-relaxed text-muted-foreground">
                  {principles.map((p) => (
                    <li key={p} className="border-l-2 pl-3">
                      {p}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </Section>

        <Section
          id="profiles"
          eyebrow="Rubric explorer"
          title="Category starting profiles"
          intro={
            <>
              <p>
                Every category has a default signal vector. On a clause page these appear as{" "}
                <strong className="font-medium text-foreground">{SIGNAL_STATUS_LABELS.unverified_default} (unverified)</strong>{" "}
                — an assumption that holds only if the category was correctly detected, not a reading of the clause. A
                signal is <strong className="font-medium text-foreground">Supported by wording</strong> only when a narrow
                rule matched quoted text in the passage. In this run most signals are instead{" "}
                <strong className="font-medium text-foreground">Deferred for review</strong> — see the glossary below.
              </p>
              {defaultInterpretation && <p>{defaultInterpretation}</p>}
            </>
          }
        >
          <RubricExplorer rows={rows} />
          <p className="mt-3 text-xs text-muted-foreground">
            “Default level” is the bucket of the default total, shown for orientation. It is not a finding about any contract.
          </p>
        </Section>

        <Section
          id="glossary"
          eyebrow="Glossary"
          title="Signal status and review flags"
          intro={<p>Counts are across all {fmt(findings)} clause findings in the current {run.split} run.</p>}
        >
          <div className="space-y-10">
            <div>
              <h3 className="mb-3 text-base font-semibold">
                Signal status <span className="font-normal text-muted-foreground">· per signal, {fmt(totalSignals)} total</span>
              </h3>
              <Glossary terms={statusTerms} countLabel="signals" />
            </div>
            <div>
              <h3 className="mb-3 text-base font-semibold">Evidence localization</h3>
              <Glossary terms={localizationTerms} countLabel="findings" />
            </div>
            <div>
              <h3 className="mb-3 text-base font-semibold">Most common review reasons</h3>
              <Glossary terms={reasonTerms} countLabel="findings" />
              <p className="mt-2 text-xs text-muted-foreground">
                A finding can carry several reasons. Review flags never change a numeric score, and the absence of a flag
                never means human approval.
              </p>
            </div>
            <div>
              <h3 className="mb-3 text-base font-semibold">Limitations attached to findings</h3>
              <Glossary terms={limitationTerms} countLabel="findings" />
            </div>
            <div className="flex gap-3 rounded-lg border bg-card p-4">
              <FileSearch className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden />
              <div className="text-sm leading-relaxed">
                <p className="font-medium">Not detected — review</p>
                <p className="mt-1 text-muted-foreground">
                  When a category stays below the {run.threshold} threshold, it is listed as not detected. That is not proof
                  the clause is absent, and it carries no risk penalty — applicability is unknown and the model can miss
                  clauses. The rubric gives each category context for when a missing clause may matter. In this run there are{" "}
                  <span className="tabular-nums">{fmt(notDetected)}</span> category non-detections across {contracts.length}{" "}
                  contracts, <span className="tabular-nums">{fmt(notDetectedMayRequireReview)}</span> of which may require
                  review depending on context.
                </p>
              </div>
            </div>
          </div>
        </Section>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card id="limitations" className="scroll-mt-6">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <AlertTriangle className="size-4 text-risk-medium" aria-hidden />
                Limitations
              </CardTitle>
              <CardDescription>Read these before trusting any score.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5 text-sm leading-relaxed">
              <ul className="list-disc space-y-2 pl-4">
                <li>
                  The rubric is a provisional heuristic ({humanize(rubric.status).toLowerCase()}; advisor review{" "}
                  {rubric.advisor_review_status}). Nothing here has been reviewed by a person, and nothing is legal advice.
                </li>
                <li>
                  Only <span className="tabular-nums">{fmt(wordingSupported)}</span> of{" "}
                  <span className="tabular-nums">{fmt(totalSignals)}</span> signals are supported by wording. Almost every
                  score reflects category defaults, not wording-based risk discrimination.
                </li>
                <li>
                  {contractHigh === 0 && clauseHigh === 0
                    ? "The current run produced no High contracts and no High clauses. The High bucket exists in the rubric, but nothing reached it."
                    : `The current run produced ${contractHigh} High contracts and ${clauseHigh} High clauses.`}
                </li>
                <li>
                  Scores come from the {run.split} split only ({run.contracts} contracts). The risk pipeline intentionally
                  blocks the final test inputs, and these validation contracts also informed rule development, so this is
                  not an independent quality estimate.
                </li>
                <li>
                  Model errors propagate. A missed clause produces no evidence and no score; a wrong category brings that
                  category’s defaults.
                  {typeof valContract.macro_f1 === "number" && (
                    <>
                      {" "}
                      On these {valContract.contracts ?? run.contracts} contracts the detector’s contract-level macro F1 is{" "}
                      <span className="tabular-nums">{valContract.macro_f1.toFixed(3)}</span>.
                    </>
                  )}
                </li>
                <li>The {run.threshold} detection threshold is provisional: no separately verified threshold exists and no tuning was performed.</li>
              </ul>

              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Contract levels in this run</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {contractLevelEntries.map(({ level, count }) => (
                    <span key={level} className="inline-flex items-center gap-1.5 text-sm">
                      <RiskBadge level={level} />
                      <span className="tabular-nums text-muted-foreground">{count}</span>
                    </span>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Clause totals (all findings)</p>
                <ul className="mt-2 space-y-1">
                  {clauseTotals.map(({ total, count }) => (
                    <li key={total} className="grid grid-cols-[2rem_1fr_3.5rem] items-center gap-2 text-xs">
                      <span className="tabular-nums text-muted-foreground">{total}/8</span>
                      <span className="h-2 rounded-sm bg-muted" aria-hidden>
                        <span
                          className="block h-full rounded-sm bg-chart-5"
                          style={{ width: `${(count / maxTotalCount) * 100}%` }}
                        />
                      </span>
                      <span className="text-right tabular-nums">{fmt(count)}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted-foreground">
                  Includes excluded and deferred findings, so this is not a histogram of usable risk evidence.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card id="provenance" className="scroll-mt-6">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <GitCommit className="size-4 text-muted-foreground" aria-hidden />
                Provenance
              </CardTitle>
              <CardDescription>Where the numbers on this site come from.</CardDescription>
            </CardHeader>
            <CardContent>
              <dl className="divide-y text-sm">
                {provenance.map((p) => (
                  <div key={p.label} className="grid grid-cols-[minmax(0,10rem)_1fr] gap-3 py-2">
                    <dt className="text-muted-foreground">{p.label}</dt>
                    <dd className={p.mono ? "break-all font-mono text-xs leading-5" : ""} title={p.title}>
                      {p.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </CardContent>
          </Card>
        </div>
      </div>
    </>
  );
}
