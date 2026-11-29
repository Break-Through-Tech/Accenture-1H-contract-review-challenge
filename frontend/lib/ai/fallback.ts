import { BUCKETS, LOCALIZATION_LABELS, SIGNAL_LABELS, humanize } from "@/lib/labels";
import { SIGNALS } from "@/lib/types";
import type { AiReason, FindingInput } from "./types";

export const DISCLAIMER = "Provisional — not legal advice.";

const CATEGORY_MEANING: Record<string, string> = {
  "Document Name": "names the agreement itself",
  Parties: "identifies who is bound by the agreement",
  "Agreement Date": "states the date the agreement was signed or dated",
  "Effective Date": "sets when the agreement takes effect",
  "Expiration Date": "sets when the initial term ends",
  "Renewal Term": "describes whether and how the term renews after it expires",
  "Notice Period To Terminate Renewal": "sets how much notice is needed to stop a renewal",
  "Governing Law": "chooses which jurisdiction's law governs the agreement",
  "Most Favored Nation": "promises one party terms at least as good as those given to others",
  "Non-Compete": "restricts a party from competing in a business, territory, or period",
  Exclusivity: "commits a party to deal exclusively, or limits dealing with others",
  "No-Solicit Of Customers": "restricts soliciting the other party's customers",
  "Competitive Restriction Exception": "carves exceptions out of a non-compete, exclusivity, or no-solicit restriction",
  "No-Solicit Of Employees": "restricts hiring or soliciting the other party's employees",
  "Non-Disparagement": "restricts negative statements about a party",
  "Termination For Convenience": "lets a party end the agreement without cause",
  "Rofr/Rofo/Rofn": "gives a right of first refusal, offer, or negotiation",
  "Change Of Control": "addresses what happens if a party is acquired or its control changes",
  "Anti-Assignment": "limits transferring the agreement or its rights to someone else",
  "Revenue/Profit Sharing": "requires sharing revenue or profit",
  "Price Restrictions": "limits the ability to change prices",
  "Minimum Commitment": "sets a minimum quantity, spend, or volume",
  "Volume Restriction": "caps or conditions usage or volume",
  "Ip Ownership Assignment": "assigns ownership of intellectual property",
  "Joint Ip Ownership": "provides for jointly owned intellectual property",
  "License Grant": "grants a license to use intellectual property",
  "Non-Transferable License": "limits transferring or sublicensing a license",
  "Affiliate License-Licensor": "extends a license grant from a licensor's affiliates",
  "Affiliate License-Licensee": "extends a license grant to a licensee's affiliates",
  "Unlimited/All-You-Can-Eat-License": "grants a license without usage limits",
  "Irrevocable Or Perpetual License": "grants a license that cannot be revoked or does not expire",
  "Source Code Escrow": "requires depositing source code with a third-party escrow agent",
  "Post-Termination Services": "requires services or obligations after the agreement ends",
  "Audit Rights": "lets a party audit the other's books, records, or compliance",
  "Uncapped Liability": "leaves some liability without a cap",
  "Cap On Liability": "limits the amount of liability a party can face",
  "Liquidated Damages": "fixes an agreed damages amount for a breach",
  "Warranty Duration": "sets how long a warranty lasts",
  Insurance: "requires a party to carry insurance",
  "Covenant Not To Sue": "restricts a party from bringing claims",
  "Third Party Beneficiary": "lets someone outside the agreement enforce it",
};

const STATUS_PHRASE: Record<string, string> = {
  deferred_for_review: "deferred for review — not adjusted for the wording",
  unverified_default: "category default, not verified against the wording",
  profile_default_unverified: "category default, not verified against the wording",
  wording_rule_supported: "supported by a matched wording rule",
  wording_supported: "supported by a matched wording rule",
};

const REVIEW_CHECKS: Record<string, string> = {
  numeric_triage_deferred_for_uncertainty: "Treat the numeric score as tentative; it was not used with confidence.",
  negation_condition_or_reference_unresolved: "Look for negations, conditions, or cross-references that change the meaning.",
  qualification_or_reference_requires_review: "Read the referenced sections and qualifications this text depends on.",
  wording_adjustments_deferred_for_unlocalized_text: "Find the exact operative sentence; the passage was not precisely located.",
  incomplete_right_context: "Read past the end of the excerpt — the provision may continue.",
  incomplete_left_context: "Read the text before the excerpt — the provision may start earlier.",
  overlapping_candidate_boundaries_merged: "Overlapping candidate passages were merged; confirm which part is relevant.",
  financial_exposure_unverified: "Confirm any amounts, caps, or payment obligations.",
  no_localization_cue: "Confirm where the provision actually sits in the document.",
  category_relevant_provision_not_established: "Confirm the text is actually a provision of this category.",
  heading_without_provision: "Only a heading was found; locate the provision text itself.",
  substantive_insurance_obligation_not_established: "Confirm there is an actual obligation to carry insurance.",
  wording_adjustment_requires_context: "Check the surrounding context before relying on the wording adjustment.",
  unlimited_liability_not_established: "Confirm whether liability is actually unlimited.",
  incomplete_recovered_provision: "The recovered provision is incomplete; read the full clause.",
  license_grant_denied_not_established: "Confirm whether a license is granted or withheld.",
  may_duplicate_localized_evidence_do_not_count_separately: "This may duplicate other evidence; don't count it twice.",
  context_does_not_establish_signal: "The context does not establish the signal; verify by reading.",
  table_of_contents_entry: "This looks like a table-of-contents entry, not the provision.",
  license_definition_without_grant: "This defines a license term but may not grant one.",
};

const LOCALIZATION_PHRASE: Record<string, string> = {
  heuristic_passage: "The passage was located heuristically",
  chunk_fallback: "The exact passage was not located, so the excerpt is the whole model chunk",
  heading_only: "Only a heading was found",
  incomplete_provision: "The provision appears incomplete",
  table_of_contents: "This looks like a table-of-contents entry",
};

const FALLBACK_NOTE: Partial<Record<AiReason, string>> = {
  not_configured: "AI is not configured, so this is an offline explanation built from the rubric fields.",
  rate_limited: "Too many AI requests right now, so this is an offline explanation built from the rubric fields.",
  budget_exhausted: "The AI budget for this demo has been reached, so this is an offline explanation built from the rubric fields.",
};

function categoryMeaning(category: string): string {
  return CATEGORY_MEANING[category] ?? `is detected as a "${category}" provision`;
}

function statusPhrase(status: string | undefined): string {
  if (!status) return "status unknown";
  return STATUS_PHRASE[status] ?? humanize(status).toLowerCase();
}

export function buildFallbackExplanation(finding: FindingInput, contractType: string): string {
  const where = LOCALIZATION_PHRASE[finding.localization] ?? `Evidence: ${(LOCALIZATION_LABELS[finding.localization] ?? humanize(finding.localization || "unknown")).toLowerCase()}`;
  const lead = contractType ? `In this ${contractType}, the` : "The";

  const what = [
    "**What this clause does**",
    `${lead} ${finding.category} clause ${categoryMeaning(finding.category)}. ${where}. ` +
      "This is a category summary, not a reading of the wording.",
  ];

  const scores = SIGNALS.map((s) => `${SIGNAL_LABELS[s].label} ${finding.signals[s] ?? 0}`).join(" · ");
  const byStatus = new Map<string, string[]>();
  for (const s of SIGNALS) {
    const phrase = statusPhrase(finding.signalStatus[s]);
    byStatus.set(phrase, [...(byStatus.get(phrase) ?? []), SIGNAL_LABELS[s].label]);
  }
  const statusLines = [...byStatus].map(([phrase, labels]) =>
    labels.length === SIGNALS.length ? `- All four signals: ${phrase}.` : `- ${labels.join(", ")}: ${phrase}.`,
  );
  const rules = finding.ruleMatches
    .slice(0, 2)
    .map((r) => `- Rule ${r.rule_id} (${r.signal}): ${r.explanation || "matched wording"}`);
  const why = [
    `**Why it scored ${finding.total}/8**`,
    `Provisional ${finding.level} on the heuristic rubric (${BUCKETS}).`,
    `- ${scores} (each out of 2).`,
    ...statusLines,
    ...(rules.length ? rules : ["- No wording rule matched, so the scores come from category defaults."]),
  ];

  const checks = finding.reviewReasons
    .map((r) => REVIEW_CHECKS[r] ?? `${humanize(r)}.`)
    .slice(0, 3)
    .map((c) => `- ${c}`);
  if (checks.length === 0) checks.push("- Read the full provision and confirm it matches the detected category.");
  checks.push("- Nothing here is human-reviewed; confirm by reading the clause in context.");

  return [...what, "", ...why, "", "**What to check**", ...checks, "", DISCLAIMER].join("\n");
}

export function buildFallbackAnswer(finding: FindingInput, contractType: string, reason: AiReason): string {
  const note = FALLBACK_NOTE[reason] ?? "The AI answer is unavailable right now, so this is an offline explanation built from the rubric fields.";
  return `${note} It can't answer free-form questions.\n\n${buildFallbackExplanation(finding, contractType)}`;
}
