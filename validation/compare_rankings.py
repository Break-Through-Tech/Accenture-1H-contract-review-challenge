"""Compare the pipeline's clause risk scores with a reference ranking.

The reference is a CSV of hand-ranked clauses (the advisor's, or the
placeholder baseline in validation/baseline_rankings.csv). Columns used:
    contract_id, finding_index, start, end   -> which clause it is
    reference_rank    1 = riskiest
    reference_bucket  Low / Medium / High

Pipeline scores are read from the exported risk-scoring results in
frontend/public/data/contracts/*.json (one file per contract).

It reports:
  1. Spearman correlation: do we and the reference order clauses the same way?
  2. Bucket agreement: how often we give the same Low/Medium/High.
  3. Cutoff sensitivity: how many clauses and contracts change bucket when
     the Medium/High lines move.

Run from the repository root:
    python3 validation/compare_rankings.py --reference validation/baseline_rankings.csv
"""

import argparse
import glob
import json
import os

import numpy as np
import pandas as pd
from scipy.stats import spearmanr
from sklearn.metrics import cohen_kappa_score

LEVELS = ["Low", "Medium", "High"]
DEFAULT_MEDIUM_MIN = 3  # pipeline rubric: Low 0-2, Medium 3-5, High 6-8
DEFAULT_HIGH_MIN = 6


def bucket(total, medium_min=DEFAULT_MEDIUM_MIN, high_min=DEFAULT_HIGH_MIN):
    if total >= high_min:
        return "High"
    if total >= medium_min:
        return "Medium"
    return "Low"


def load_pipeline(data_dir):
    """One row per clause finding, plus one row per contract."""
    clauses, contracts = [], []
    for path in sorted(glob.glob(os.path.join(data_dir, "contracts", "*.json"))):
        d = json.load(open(path))
        for f in d["findings"]:
            clauses.append({
                "contract_id": d["id"],
                "finding_index": f["index"],
                "start": f["start"],
                "end": f["end"],
                "category": f["category"],
                "pipeline_total": f["total"],
                "pipeline_bucket": f["level"],
                "eligible_for_triage": f["eligibleForPrimaryTriage"],
            })
        contracts.append({
            "contract_id": d["id"],
            "contract_score": d["triage"]["score"],
            "contract_level": d["triage"]["level"],
        })
    if not clauses:
        raise SystemExit(f"No contract files found under {data_dir}/contracts")
    return pd.DataFrame(clauses), pd.DataFrame(contracts)


def load_reference(path):
    ref = pd.read_csv(path)
    ref = ref.dropna(subset=["reference_rank", "reference_bucket"])
    ref = ref[ref["reference_bucket"].astype(str).str.strip() != ""]
    if ref.empty:
        raise SystemExit(f"{path} has no filled-in rankings yet.")
    ref["reference_bucket"] = ref["reference_bucket"].str.strip().str.title()
    bad = set(ref["reference_bucket"]) - set(LEVELS)
    if bad:
        raise SystemExit(f"Unknown bucket values in {path}: {bad}")
    ref["reference_rank"] = ref["reference_rank"].astype(float)
    return ref


def match(ref, clauses):
    keys = ["contract_id", "finding_index"]
    m = ref.merge(clauses, on=keys, how="left", suffixes=("", "_pipeline"), validate="one_to_one")
    missing = m["pipeline_total"].isna()
    if missing.any():
        raise SystemExit(f"{missing.sum()} reference clauses not found in pipeline output: "
                         f"{m.loc[missing, 'clause_id'].tolist()}")
    moved = (m["start"] != m["start_pipeline"]) | (m["end"] != m["end_pipeline"])
    if moved.any():
        raise SystemExit("Clause positions changed since the reference was made "
                         f"(re-export or re-rank): {m.loc[moved, 'clause_id'].tolist()}")
    return m


def spearman_with_ci(x, y, n_boot=2000, seed=0):
    rho, p = spearmanr(x, y)
    rng = np.random.default_rng(seed)
    x, y = np.asarray(x), np.asarray(y)
    boots = []
    for _ in range(n_boot):
        i = rng.integers(0, len(x), len(x))
        if len(set(x[i])) > 1 and len(set(y[i])) > 1:
            boots.append(spearmanr(x[i], y[i])[0])
    lo, hi = np.percentile(boots, [2.5, 97.5]) if boots else (np.nan, np.nan)
    return rho, p, lo, hi


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--reference", required=True, help="CSV of hand-ranked clauses")
    ap.add_argument("--data-dir", default="frontend/public/data", help="exported risk-scoring results")
    ap.add_argument("--out-dir", default="results/risk_validation", help="where to save tables")
    args = ap.parse_args()

    clauses, contracts = load_pipeline(args.data_dir)
    ref = load_reference(args.reference)
    m = match(ref, clauses)
    n = len(m)
    os.makedirs(args.out_dir, exist_ok=True)
    out = []

    def say(line=""):
        print(line)
        out.append(line)

    say(f"Reference: {args.reference}  ({n} clauses)")
    say(f"Pipeline:  {args.data_dir}  ({len(clauses)} clauses, {len(contracts)} contracts)")
    say()

    # 1. Spearman. Reference rank 1 = riskiest, so flip it: higher = riskier on both sides.
    ref_risk = -m["reference_rank"]
    rho, p, lo, hi = spearman_with_ci(m["pipeline_total"], ref_risk)
    distinct = m["pipeline_total"].nunique()
    say("1. SPEARMAN (same order, riskiest to safest?)")
    say(f"   rho = {rho:.3f}   95% bootstrap CI [{lo:.3f}, {hi:.3f}]   p = {p:.3g}")
    say(f"   Pipeline scores in this sample take only {distinct} distinct value(s): "
        f"{sorted(m['pipeline_total'].unique().tolist())}")
    if distinct <= 3:
        say("   Warning: with this many ties, the pipeline cannot order the clauses finely, "
            "so rho stays low no matter how good the reference is.")
    say()

    # 2. Bucket agreement
    agree = (m["pipeline_bucket"] == m["reference_bucket"]).mean()
    kappa = cohen_kappa_score(m["reference_bucket"], m["pipeline_bucket"], labels=LEVELS, weights="linear")
    conf = pd.crosstab(m["reference_bucket"], m["pipeline_bucket"],
                       rownames=["reference"], colnames=["pipeline"]).reindex(index=LEVELS, columns=LEVELS, fill_value=0)
    say("2. BUCKET AGREEMENT (same Low/Medium/High?)")
    say(f"   exact agreement = {agree:.1%}   weighted kappa = {kappa:.3f}  (0 = chance level, 1 = perfect)")
    say("   rows = reference, columns = pipeline")
    for line in conf.to_string().splitlines():
        say("   " + line)
    conf.to_csv(os.path.join(args.out_dir, "bucket_confusion.csv"))
    say()

    # 3. Cutoff sensitivity
    say("3. CUTOFF SENSITIVITY (does moving the lines change much?)")
    rows = []
    for medium_min in (2, 3, 4):
        for high_min in (5, 6, 7):
            if high_min <= medium_min:
                continue
            sample_b = m["pipeline_total"].apply(bucket, args=(medium_min, high_min))
            all_b = clauses["pipeline_total"].apply(bucket, args=(medium_min, high_min))
            default_all = clauses["pipeline_total"].apply(bucket)
            contract_b = contracts["contract_score"].apply(
                lambda s: "Review Required" if pd.isna(s) else bucket(s, medium_min, high_min))
            default_c = contracts["contract_score"].apply(
                lambda s: "Review Required" if pd.isna(s) else bucket(s))
            rows.append({
                "medium_starts_at": medium_min,
                "high_starts_at": high_min,
                "is_default": (medium_min, high_min) == (DEFAULT_MEDIUM_MIN, DEFAULT_HIGH_MIN),
                "sample_agreement": round((sample_b == m["reference_bucket"]).mean(), 3),
                "all_clauses_changed": int((all_b != default_all).sum()),
                "contracts_changed": int((contract_b != default_c).sum()),
                "clauses_high": int((all_b == "High").sum()),
                "contracts_high": int((contract_b == "High").sum()),
            })
    sens = pd.DataFrame(rows)
    for line in sens.to_string(index=False).splitlines():
        say("   " + line)
    sens.to_csv(os.path.join(args.out_dir, "cutoff_sensitivity.csv"), index=False)
    hm = sens[sens["medium_starts_at"] == DEFAULT_MEDIUM_MIN]
    say(f"   High/Medium line moved 5 -> 7: contracts changing level = "
        f"{hm['contracts_changed'].tolist()}, clauses changing = {hm['all_clauses_changed'].tolist()}")
    say()

    # Extra: where the evidence text did not match its category (if the reference marked it)
    if "evidence_matches_category" in m.columns and m["evidence_matches_category"].notna().any():
        wrong = m[m["evidence_matches_category"].astype(str).str.lower() == "no"]
        say(f"Extra: {len(wrong)} of {n} sampled clauses are not really the labeled category, "
            f"but the pipeline scored them {sorted(wrong['pipeline_total'].unique().tolist())} anyway.")

    m.to_csv(os.path.join(args.out_dir, "matched_clauses.csv"), index=False)
    with open(os.path.join(args.out_dir, "summary.txt"), "w") as fh:
        fh.write("\n".join(out) + "\n")
    print(f"\nSaved tables to {args.out_dir}/")


if __name__ == "__main__":
    main()
