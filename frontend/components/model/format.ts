export const fmtScore = (v: number | null | undefined, digits = 3) =>
  v == null || Number.isNaN(v) ? "—" : v.toFixed(digits);

export const fmtDelta = (v: number | null | undefined, digits = 3) =>
  v == null || Number.isNaN(v) ? "—" : `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(digits)}`;

export const mean = (values: (number | null)[]) => {
  const xs = values.filter((v): v is number => v != null);
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
};

export type ModelKey = "tfidf" | "roberta" | "legalBert" | "final";

export const MODEL_META: Record<ModelKey, { label: string; short: string; color: string }> = {
  tfidf: { label: "TF-IDF + logistic regression", short: "TF-IDF", color: "var(--chart-5)" },
  roberta: { label: "RoBERTa (base)", short: "RoBERTa", color: "var(--chart-2)" },
  legalBert: { label: "Legal-BERT (unweighted)", short: "Legal-BERT", color: "var(--chart-3)" },
  final: { label: "Final: Legal-BERT + focal loss (Optuna)", short: "Final", color: "var(--primary)" },
};
