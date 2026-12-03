# Provenance

| Path | Source |
| --- | --- |
| `risk_scoring/` | Vendored from `risk_scoring/` at commit `9a9b20a6ceebc759f7ca7a64f4c51315f4fc10a6` (branch `origin/feat/risk-scoring`), via `git archive`. `scoring.py` and `config/category_profiles.json` were then replaced with the rules v0.13 / profiles v0.2 versions from branch `fix/risk-scoring-wording`; the other files are unchanged. |
| `data/processed/categories.json` | `data/processed/categories.json` at the same commit. `risk_scoring/io.py` resolves it relative to the package parent. |
| `inference.py` `chunk_contract` | `sub_tokenizer` in `notebooks/pipeline/02_data_tokenization_and_chunking.ipynb` (roberta-base fast tokenizer, max_length 512, stride 128, overflow chunks, offsets into raw text). |
| `inference.py` `clean_text`, tokenization | `clean_text` / `tokenize_split` in `notebooks/pipeline/05_model_training.ipynb` (`TEXT_CLEANUP["legal-bert"] = True`, max_length 512, truncation, sigmoid, `THRESHOLD = 0.5`). |
| `pipeline.py` `slugify`, `display_parts`, `clean`, `finding_record`, `contract_detail` | Copied from `frontend/scripts/export_data.py` (`contract_detail` is the per-contract body of `export_contracts`). |
| `app.py` `ROBERTA_REVISION` | `roberta-base` revision `e2da8e2f811d1448a5b465c236feacd80ffbac7b` (Hugging Face Hub `main` when this was built). |
| Model | Final run `legal-bert-focal-optuna` (`models/training/15ep/legal-bert-focal-optuna/best`), served from `MODEL_DIR` / `MODEL_REPO`; not stored here. |

## Risk scoring mode

`pipeline.analyze` calls `risk_scoring.run.run_pipeline` unmodified with `data_split='development'`,
the package's explicit-path mode for non-test inputs. The package has no separate label for new
uploads. Its guard (refusing the known final test prediction/chunk paths and any split other than
synthetic/development/validation) is left in place and is not affected: uploads are written to a
fresh per-request temporary folder.

## Verification (local, CPU, Python 3.11, transformers 4.57.6, torch 2.8.0)

Two validation contracts (from `data/processed/val_titles.json`) were checked with the final checkpoint:

- Chunks equal the rows of `data/processed/train_chunks_labeled.parquet` exactly (69/69 and 169/169).
- Probabilities against the saved GPU validation probabilities: max absolute difference 5.7e-3 and
  7.9e-3 (training evaluated with mixed precision). There was one flip at 0.5 in 9,758 values
  (Ip Ownership Assignment, saved 0.49998 vs CPU 0.5027).
- `/analyze` output matches the exported frontend JSON. For the first contract, findings (apart from
  probability rounding), groups, triage, and notDetected are identical. For the second, the flip adds
  one excluded finding; the triage score and level are unchanged.

## Verification of the Gradio app (local, CPU, Python 3.12, Gradio 6.17.3)

The same two contracts sent through the Gradio REST protocol (`health`, then `analyze`) return the
same detected categories, triage level and score, evidence groups, and finding counts as the
exported frontend JSON. The same check against the live ZeroGPU Space (`avi161-contract-risk-api.hf.space`) also matched on all of these, in about 1–2 s per contract.
