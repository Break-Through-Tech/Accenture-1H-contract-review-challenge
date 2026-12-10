# Accenture Contract Review Challenge: Clause Detection and Risk Triage on CUAD

A two-stage system that finds the 41 CUAD clause types in commercial contracts with a fine-tuned Legal-BERT classifier, then rates each found clause Low, Medium or High risk with an explainable, rule-based rubric and ranks contracts in a reviewer-facing web app.

---

### 👥 **Team Members**

| Name                | GitHub Handle | Contribution                                                                                      |
| ------------------- | ------------- | ------------------------------------------------------------------------------------------------- |
| Erin Sur            | @erinsur      | Data exploration, visualization, overall project coordination                                     |
| Aarabhi Kuchi       | @AarabhiRK    | Data collection, exploratory data analysis (EDA), dataset documentation                           |
| Jeslyn Chang        | @se1yu        | Data preprocessing, feature engineering, data validation                                          |
| Dzifa Thomas        | @dzifathomas  | Model evaluation, performance analysis, results interpretation                                    |
| Safina Thapa        | @safinathapa  | Data preprocessing, NLP data preparation, rule-based risk scoring, clause validation, and testing |
| Jackie Perales      | @jperal246    | Text-to-numbers features, baseline vs. transformer comparison, results write-up                   |
| Avigya (Avi) Paudel | @avi161       | Model evaluation, training, optimization, exploratory data analysis (EDA)                         |

---

## 🎯 **Project Highlights**

- **Pipeline:** contract text → 512-token chunks (128 overlap) → Legal-BERT clause probabilities → clause-level roll-up → rule-based risk score → ranked review queue with the evidence highlighted.
- **Final clause classifier:** fine-tuned `nlpaueb/legal-bert-base-uncased` with focal loss, class weights and Optuna tuning. Macro F1 is **0.666 per chunk** and **0.802 per contract**, up from a TF-IDF + logistic regression baseline at 0.517 per chunk.
- **Explainable risk scoring:** CUAD labels which clauses appear, not how risky they are, so risk is scored with a transparent rubric (four signals, each 0 to 2) instead of a trained model. Every score quotes the text that triggered it.
- **Reviewer web app:** triage dashboard, contract copilot, model and methodology pages, and batch analysis.
- **Main remaining gap:** rare clause types. Six types are still below 0.5 F1.

---

## 👩🏽‍💻 **Setup and Installation**

### Repository layout

| Folder | What it holds |
| --- | --- |
| `data/` | CUAD source files and the processed, labeled chunks (already committed, no download needed) |
| `notebooks/pipeline/` | The numbered pipeline, 01 to 05, from exploration to the final model |
| `notebooks/experimentation/`, `notebooks/evaluation/` | Baseline, loss and tuning experiments, error analysis |
| `results/` | Committed training, comparison and risk-validation outputs |
| `risk_scoring/` | The rule-based risk scorer (no trained model) |
| `validation/` | Compares risk scores with a hand ranking |
| `frontend/` | Reviewer web app (Next.js) |
| `space/` | Model inference service (Gradio, Hugging Face Space) |

### 1. Clone and install (notebooks and risk scoring)

Tested with Python 3.11 and 3.12.

```bash
git clone https://github.com/Break-Through-Tech/Accenture-1H-contract-review-challenge.git
cd Accenture-1H-contract-review-challenge
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
pip install optuna   # only for notebooks/experimentation/Transformer/Loss_and_Tuning_Experiments.ipynb
```

### 2. Data

No download is needed. The repo includes the CUAD files (`data/CUADv1.json`, `data/train_separate_questions.json`, `data/test.json`) and the processed chunks in `data/processed/` (`train_chunks_labeled.parquet`, `test_chunks_labeled.parquet`, `categories.json`, `val_titles.json`). CUAD is released under CC BY 4.0.

### 3. Run the pipeline

Open the notebooks in `notebooks/pipeline/` and run them in order. Paths are relative, so start Jupyter from that folder.

| Notebook | Purpose |
| --- | --- |
| `01_data_exploration` | Inspect the train and test data |
| `02_data_tokenization_and_chunking` | 512-token chunks with 128 overlap |
| `03_data_labeling` | 41 yes/no labels per chunk |
| `04_data_preparation` | Validation split by contract |
| `05_model_training` | Train the final Legal-BERT, score the test set, write `test_predictions.parquet` |

Notebook 05 is meant for a GPU (Colab). It runs the full training on a GPU and a small smoke test on CPU. The final model takes about 18 minutes on an A100. With `SKIP_FINISHED = True`, it reuses the saved results in `results/training/` instead of retraining.

**Model weights.** Checkpoints are not stored in the repo (`models/` is git-ignored). To get one, retrain with notebook 05 or ask the team. The final model is served by the deployed Space (see below).

### 4. Risk scoring and validation

Run from the repo root.

```bash
# unit tests
python3 -B -m unittest discover -s tests -p 'test_risk*.py' -v

# compare risk scores with the hand ranking
python3 validation/compare_rankings.py --reference validation/baseline_rankings.csv
```

Usage examples for `risk_scoring` are in [`risk_scoring/README.md`](risk_scoring/README.md). Details on the validation files are in [`validation/README.md`](validation/README.md).

### 5. Web app (Contract Risk Review)

Requires Node 20+.

```bash
cd frontend
npm install
cp .env.example .env.local
npm run dev          # http://localhost:3000
```
---

## 🏗️ **Project Overview**

This project was built in the Break Through Tech AI Program (Fall 2026) with Accenture as the AI Studio host company.

**Problem.** Reviewing a contract for risky terms is slow, expert work, and reviewers need to know where to look first. For example, a clause can say an agreement continues "perpetually" while another section lets one side terminate for convenience on 45 days' notice. A useful tool should surface both and say why it matters.

**Objective.** Build a system that (1) finds which clause types appear in a contract and where, (2) judges how risky each clause is, and (3) ranks contracts so reviewers see the biggest concerns first.

**Milestones.** 1. Process the CUAD dataset and prepare it. 2. Detect the clauses. 3. Rate the risk.

**Scope and limits.** The tool is a triage aid, not legal advice. It supports a reviewer and does not replace one. Risk scores are not yet validated by a lawyer (see Next Steps).

---

## 📊 **Data Exploration**

**Dataset.** [CUAD](https://www.atticusprojectai.org/cuad), the Contract Understanding Atticus Dataset: 510 commercial contracts from public SEC filings, with lawyer-highlighted spans for 41 clause types. A typical contract contains about 13 of the 41 types.

**Splits.** Split by contract, never by chunk, so no contract appears in two sets.

| Split      | Contracts | Use                      |
| ---------- | --------- | ------------------------ |
| Training   | 347       | Fitting the model        |
| Validation | 61        | Tuning                   |
| Test       | 102       | Scored once, at the end  |

**Preprocessing.** Each contract is cut into 512-token chunks that overlap by 128 tokens. Each chunk gets 41 yes/no labels derived from the lawyer highlights.

**Key challenge: class imbalance.** The rarest clause types appear in only about 3% of contracts, and their wording overlaps with more common clauses. Price Restrictions has no positive test chunks, so 40 categories are measurable on the chunk-level test set.

---

## 🧠 **Model Development**

### Clause classifier

| Setting        | Choice                                           |
| -------------- | ------------------------------------------------ |
| Task           | Multi-label classification, 41 clause types      |
| Base model     | `nlpaueb/legal-bert-base-uncased`                |
| Loss           | Focal loss + class weights                       |
| Tuning         | Optuna                                           |
| Decision rule  | Probability ≥ 0.5                                |
| Roll-up        | A clause is present in a contract if any of its chunks scores ≥ 0.5 |

A second random seed gave nearly the same validation chunk F1 (0.654 vs 0.662), so the gain was not luck.

### Risk scorer (rules, no risk labels)

Each located clause is scored on four signals, each from 0 to 2:

| Signal    | Question it answers                                                          |
| --------- | ---------------------------------------------------------------------------- |
| Severity  | What happens if the clause applies? Limited, material or major.              |
| Scope     | How much does it cover: conduct, assets, territory, time?                    |
| Imbalance | Does it favor one party in rights, duties or discretion?                     |
| Exposure  | How large or unbounded is the financial or operational commitment?           |

Totals map to **Low (0-2)**, **Medium (3-5)** and **High (6-8)**. Each clause type starts from a default profile, and wording rules adjust it and quote the matched text. Scoring is neutral by design: swapping the parties' names never changes a score, and model confidence never changes risk.

**Contract-level triage.** Locate the passage inside the flagged chunk (keeping exact character positions) → score it → merge overlapping passages so one provision counts once → the contract takes its highest group score and joins the ranked queue.

- **No usable evidence:** the contract is marked *Review Required* instead of getting a score it has not earned.
- **Missing clauses:** listed as *Not detected, review*, and not yet counted as a penalty, because "not found" can mean the model missed it.

**Example.** A real CUAD contract (Cardlytics maintenance agreement with Bank of America, SEC filing 2018, CC BY 4.0) says the agreement continues "perpetually," yet Section 5.1 lets Bank of America terminate for convenience on 45 days' notice. The tool flags *Termination For Convenience* as **High, 6/8** (Severity 2, Scope 1, Imbalance 2, Exposure 1).

---

## 📈 **Results & Key Findings**

*Sources: [`notebooks/Baseline_vs_Transformer_Comparison.ipynb`](notebooks/Baseline_vs_Transformer_Comparison.ipynb) and [`results/comparison/`](results/comparison).*

### From baseline to final model

| Model                                   | Per-chunk macro F1 | Per-contract macro F1 |
| --------------------------------------- | ------------------ | --------------------- |
| TF-IDF + logistic regression (baseline) | 0.517              | not reported          |
| RoBERTa (`roberta-base`)                | 0.524              | 0.645                 |
| Legal-BERT                              | 0.569              | 0.694                 |
| Legal-BERT + class weights              | 0.658              | 0.788                 |
| **Legal-BERT + focal loss + Optuna (final)** | **0.666**     | **0.802**             |

<!-- TODO (team): state whether each row is validation or test. The test set should be scored once, for the final model only. -->

The original three-model comparison at a fixed 0.5 threshold (2,898 test chunks from 102 held-out contracts) was:

| Model                                   | Precision (micro) | Recall (micro) | Micro F1  | Macro F1  |
| --------------------------------------- | ----------------- | -------------- | --------- | --------- |
| TF-IDF + logistic regression (baseline) | 0.519             | 0.686          | 0.591     | 0.517     |
| RoBERTa, 15 epochs                      | 0.756             | 0.638          | 0.692     | 0.524     |
| Legal-BERT, 15 epochs                   | 0.774             | 0.643          | **0.703** | **0.569** |

The full per-category table (Legal-BERT vs. the baseline in all 40 measurable categories) is in [`results/comparison/`](results/comparison) and the notebook above.

### Key findings

1. **Transformers help most where meaning depends on context.** The largest gains over the baseline are Non-Disparagement (0.22 → 0.57), Joint IP Ownership (0.56 → 0.80), Non-Transferable License (0.44 → 0.68) and Non-Compete (0.57 → 0.77).
2. **Core clauses became reliable.** In the first Legal-BERT run, Governing Law reached F1 0.90, Parties 0.88, Expiration Date 0.84, Anti-Assignment 0.83, Renewal Term 0.83, Cap On Liability 0.83 and Audit Rights 0.82. The baseline had no category at 0.80 or above.
3. **Class weights and focal loss gave the biggest later gains.** The first Legal-BERT model was far more precise than the baseline but under-predicted rare clauses. Adding class weights lifted per-chunk macro F1 from 0.569 to 0.658, and focal loss with Optuna tuning brought it to 0.666.
4. **Rare clauses remain the hardest.** Of 91 rare clauses in the test contracts, the model found 61 (67%), versus 83% overall. About 1 in 3 rare-clause flags is a false alarm (61 of 94 flags were correct). Six clause types, including Most Favored Nation and Third Party Beneficiary, are still below 0.5 F1, each with 33 or fewer test examples.

---

## 💬 **Discussion and Reflection**

### What worked

**Fine-tuning a legal-domain transformer.** Legal-BERT beat the TF-IDF baseline by a wide margin, and the gains were largest where meaning depends on context. Non-Disparagement rose from 0.22 to 0.57 F1 and Joint IP Ownership from 0.56 to 0.80. A bag of words sees "license" and "transfer" in both a License Grant and a Non-Transferable License, while the transformer reads the sentence. Legal-BERT also beat RoBERTa in 23 of 40 categories, but RoBERTa was better on Exclusivity (0.66 vs 0.51) and Minimum Commitment (0.61 vs 0.49), so the two models have different strengths.

**Fixing the recall problem with class weights.** The first Legal-BERT was far more precise than the baseline but flagged only 2,017 chunk-category pairs against the baseline's 3,208, because rare-clause probabilities rarely crossed 0.5. Adding class weights was the biggest single improvement: test macro F1 rose from 0.569 to 0.658 per chunk and from 0.694 to 0.788 per contract. Focal loss and Optuna tuning added a smaller gain (0.666 and 0.802), and a second seed gave nearly the same validation score (0.654 vs 0.662).

**Splitting by contract.** No contract appears in two splits, so chunks from one agreement cannot leak into validation or test.

**An explainable risk rubric.** CUAD says which clauses appear, not how risky they are, so we scored risk with four transparent signals instead of a trained model. Every score quotes the text that triggered it, swapping party names never changes a score, and a contract with no usable evidence is marked Review Required instead of getting a score it has not earned.

### What didn't work, and why

**Rare clauses are still the weak spot.** Of 91 rare clauses in the test contracts the model found 61 (67%), compared with 83% overall, and only 61 of its 94 rare-clause flags were correct. Six clause types remain below 0.5 F1. The causes are few training examples and wording that overlaps with common clauses, and the rarest types appear in only about 3% of contracts. Loss functions and tuning could not manufacture signal that the data does not contain, which is why more labeled examples is our top recommendation.

**Hard common clauses stayed hard.** Post-Termination Services, IP Ownership Assignment, Change Of Control, Minimum Commitment, Exclusivity, Effective Date and Volume Restriction improved but stayed between 0.40 and 0.55 F1. They share vocabulary such as "termination," "exclusive" and "date" with other clauses.

**The risk scores agree only moderately with our reference.** Exact Low/Medium/High agreement with an AI stand-in rater rose from 32% to 46% (weighted kappa from 0.06 to 0.22) after we revised the rules. However, rank correlation did not improve (Spearman 0.42 before, 0.34 after), and the pipeline rated only 1 of the 7 clauses the stand-in rated High as High. The scores take just five distinct values, which limits how finely they can order clauses. In 13 of the 50 sampled clauses, the passage was not really the labeled category but was scored anyway, so detection mistakes flow straight into risk. The reference is an AI stand-in, not a lawyer, which is why expert validation is our next step.

**"High" is not yet reader-specific.** A termination-for-convenience right is a risk for one party and a benefit for the other, but the score does not know which side the reviewer is on.

### Limitations of our evaluation

- Early model comparisons used one run and one seed per model, so differences under about 0.02 F1 are within noise.
- The TF-IDF baseline trained on 408 contracts and the transformers on 347, which slightly favors the baseline.
- We chose the loss, class weights and final model on the validation set. We also scored the test set for several runs to build the comparison, so the test numbers describe a progression and should not be read as a single untouched evaluation.
- Chunk-level and contract-level scores measure different things and should only be compared within the same column.

### What we would do differently

We would write the class-weighting step into the first training run, since the precision-over-recall imbalance was predictable from the class distribution. We would also get an expert rating of the risk rubric earlier, and decide up front how missing clauses should affect a contract's score.

--

## 🔭 **Next Steps**

1. **Validate the risk scores.** Our advisor rates the same 50 clauses, so agreement is measured against a human expert.
2. **Make "High" mean high for the reader.** Credit notice and waiting periods, and let a reviewer pick which side they are on.
3. **Agree on missing clauses.** Decide with our advisor which missing clauses should raise a contract's risk.
4. **More examples of rare clause types.** More labeled examples would help most.

---

## 🙏 **Acknowledgements**

Thank you to our Challenge Advisor, Krol Mathias, and our Coach, Harshini Donepudi, who supported our project, and to Accenture for hosting the challenge.
