# Risk-score validation

`compare_rankings.py` compares the pipeline's clause risk scores with a hand ranking:
Spearman correlation (same order?), Low/Medium/High agreement with a weighted kappa,
and how many clauses and contracts change level when the Medium/High lines move.

```sh
python3 validation/compare_rankings.py --reference validation/baseline_rankings.csv
```

- `baseline_rankings.csv`: 50 passages that count toward contract scores, spread over
  29 clause types, ranked 1 (riskiest) to 50 with Low/Medium/High and a reason. Written
  by Claude as an **AI stand-in for the advisor**, from the clause text only, before the
  v0.13 rules were written. It was not used to tune the rules.
- `advisor_rankings_blank.csv`: the same 50 passages with the rating columns empty, for
  the advisor or an independent evaluator. Use it as `--reference` once filled in.

Rows are matched to the pipeline by `contract_id` + `finding_index` and checked against
the stored character offsets, so re-export the data before comparing if extraction
changes. Results for v0.12 and v0.13 are in `results/risk_validation/`.
