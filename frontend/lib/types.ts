// Mirrors the JSON written by scripts/export_data.py (and the HF Space /analyze response).

export type Signal = "severity" | "scope" | "imbalance" | "exposure";
export const SIGNALS: Signal[] = ["severity", "scope", "imbalance", "exposure"];

export type ClauseLevel = "Low" | "Medium" | "High";
export type ContractLevel = ClauseLevel | "Review Required";

export interface Triage {
  score: number | null; // null => Review Required
  level: ContractLevel;
  highGroups: number;
  mediumGroups: number;
  lowGroups: number;
  groupCount: number;
  findingCount: number;
  excludedFindingCount: number;
  needsReview: boolean;
  riskStatus: string;
  assessmentStatus: string;
}

export interface ContractSummary {
  id: string;
  title: string;
  company: string;
  contractType: string;
  characters: number;
  triage: Triage;
  detectedCategories: string[];
  notDetectedCount: number;
  findingsNeedingReview: number;
  findingsInTriage: number;
  wordingSupportedSignals: number;
}

export interface RuleMatch {
  rule_id: string;
  signal: Signal;
  status: string;
  quote: string;
  explanation: string;
  starting_score: number;
  proposed_score: number;
  final_score: number;
  char_start: number;
  char_end: number;
}

export interface Finding {
  index: number;
  evidenceId: string;
  groupId: string | null;
  category: string;
  start: number; // half-open UTF-16-safe offsets into ContractDetail.text
  end: number;
  signals: Record<Signal, number>; // each 0-2
  signalStatus: Record<Signal, string>; // e.g. unverified_default | deferred_for_review | wording_supported
  signalSources: Record<Signal, string>;
  startingScores: Record<Signal, number>;
  total: number; // 0-8
  level: ClauseLevel;
  probability: number; // model category-presence probability, NOT risk
  localization: string; // heuristic_passage | chunk_fallback | heading_only | incomplete_provision | table_of_contents
  needsReview: boolean;
  reviewReasons: string[];
  limitations: string[];
  ruleMatches: RuleMatch[];
  substantive: boolean;
  usableForScoring: boolean;
  includedInTriage: boolean;
  eligibleForPrimaryTriage: boolean;
  assessmentStatus: string;
}

export interface EvidenceGroup {
  id: string;
  start: number;
  end: number;
  categories: string[];
  level: ClauseLevel;
  score: number;
  substantive: boolean;
  findingIndices: number[]; // indices into ContractDetail.findings (match Finding.index)
  highestScoreFindingIndices: number[];
}

export interface NotDetected {
  category: string;
  maxProbability: number | null;
  mayRequireReview: boolean;
  reviewContext: string | null;
}

export interface ContractDetail extends ContractSummary {
  text: string;
  groups: EvidenceGroup[];
  findings: Finding[];
  notDetected: NotDetected[];
}

export interface PerCategoryMetric {
  category: string;
  testSupport: number;
  trainSupport: number;
  tfidfF1: number | null;
  robertaF1: number | null;
  legalBertF1: number | null; // unweighted 15-epoch Legal-BERT (Oct comparison)
  finalF1: number | null; // final model: legal-bert-focal-optuna, test set, threshold 0.5
  finalPrecision: number | null;
  finalRecall: number | null;
  fewTestExamples: boolean;
}

export interface Experiment {
  run: string;
  model: string | null;
  bestEpoch: number | null;
  loss: string | null;
  valMacroAp: number | null;
  valMacroF1: number | null;
  valMicroF1: number | null;
  valContractMacroF1: number | null;
  trainMinutes: number | null;
  final: boolean;
}

export interface Metrics {
  finalModel: {
    run: string;
    baseModel: string;
    loss: Record<string, number | string>;
    config: Record<string, number | string | null>;
    bestEpoch: number;
    trainChunks: number;
    trainMinutes: number;
    device: string;
    validation: Record<string, number>;
    validationContract: Record<string, number>;
    test: Record<string, number>; // chunk-level, e.g. macro_f1 0.666
    testContract: Record<string, number>; // contract-level, e.g. macro_f1 0.802
  };
  baselines: { model: string; testMicroF1: number; testMacroF1: number; source: string }[];
  perCategory: PerCategoryMetric[];
  experiments: Experiment[];
  epochHistory: Record<string, number>[];
  riskRun: {
    split: string;
    pipelineVersion: string;
    contracts: number;
    clauseFindings: number;
    contractLevels: Record<string, number>;
    clauseLevels: Record<string, number>;
    clauseTotals: Record<string, number>;
    localization: Record<string, number>;
    findingsInTriage: number;
    findingsNeedingReview: number;
    probabilitySource: string;
    riskScoringBranch: string;
    riskScoringCommit: string | null;
    threshold: number;
  };
}

export interface CategoryProfile {
  initial_scores: Record<Signal, number>;
  starting_score_explanation: string;
  wording_or_context_for_review: { could_increase_risk: string[]; could_decrease_risk: string[] };
  exceptions_and_qualifications: string[];
  missing_category_review: {
    may_require_review_depending_on_context: boolean;
    context: string;
    absence_alone_increases_risk: boolean;
  };
}

export interface Rubric {
  profile_version: string;
  status: string;
  advisor_review_status: string;
  purpose: unknown;
  principles: unknown;
  signal_definitions: unknown;
  default_interpretation: unknown;
  proposed_total_score_buckets: unknown;
  profiles: Record<string, CategoryProfile>;
}
