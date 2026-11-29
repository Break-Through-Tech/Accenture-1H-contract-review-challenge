---
title: Contract Risk Review API
colorFrom: indigo
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
---

# Contract Risk Review inference API

FastAPI backend for the Contract Risk Review frontend: Legal-BERT CUAD clause detection (41 categories,
sigmoid, threshold 0.5) followed by the provisional `risk_scoring` rubric. Risk output is a
provisional heuristic, not human-reviewed, and not legal advice.

## Endpoints

- `GET /health` → `{"status": "ok", "model": "<run name>|null", "modelLoaded": bool, "riskScoringCommit": "<sha>"}`
- `POST /analyze` with `{"id"?: str, "title": str, "text": str}` → a `ContractDetail` object
  (same shape as `frontend/public/data/contracts/<id>.json`, see `frontend/lib/types.ts`).
  `id` defaults to the exporter's slug of `title`.
  - 413: text longer than `MAX_TEXT_CHARS` (400,000).
  - 422: empty title/text, or characters outside the BMP (emoji etc.; offsets would drift in JS).
  - 503: model still loading or unavailable (the detail says which).

Requests are processed one at a time. Measured on an Apple M4 (10 cores): 117k characters
(69 chunks) in about 7 s, 290k characters (169 chunks) in about 17 s. A free CPU Space has
2 vCPUs, so expect it to be several times slower; this has not been measured.

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `MODEL_DIR` | `./model` | Checkpoint folder (config.json, model.safetensors, tokenizer files, training_info.json). |
| `MODEL_REPO` | unset | HF model repo id to `snapshot_download` into `MODEL_DIR` at startup if `MODEL_DIR` has no config.json. |
| `MODEL_REVISION` | unset | Optional revision (commit or tag) of `MODEL_REPO`. |
| `HF_TOKEN` | unset | Secret. Needed only if `MODEL_REPO` is private. |
| `ALLOWED_ORIGINS` | `*` | Comma-separated CORS origins, e.g. `https://contract-risk-review.vercel.app,http://localhost:3000`. |
| `MAX_TEXT_CHARS` | `400000` | Request text limit. |
| `BATCH_SIZE` | `8` | Chunks per forward pass. |
| `CHUNK_TOKENIZER` | `roberta-base` (image: baked copy) | Tokenizer used for chunking, as in notebook 02. |
| `WORK_DIR` | system temp | Parent of the per-request temporary folder for risk_scoring inputs and outputs. |

## Deploy to a Hugging Face Space

The commands use the `hf` CLI, run without installing it as `uvx --from huggingface_hub hf ...`
(shortened to `hf` below). Log in yourself first: `hf auth login`. Replace `<user>` below. The
repo names are examples; `MODEL_REPO` can point at any repo.

1. Upload the model to a model repo. Upload the checkpoint folder (`best/`) **without**
   `training_args.bin`, which is a pickle and not needed:

   ```sh
   hf repos create contract-risk-legal-bert            # add --private if wanted
   hf upload <user>/contract-risk-legal-bert path/to/best . --exclude training_args.bin
   ```

2. Create the Space (Docker SDK, free CPU hardware) and push this folder (run from the repository root):

   ```sh
   hf repos create contract-risk-api --type space --sdk docker \
     -e MODEL_REPO=<user>/contract-risk-legal-bert -e ALLOWED_ORIGINS=<your frontend origin(s)>
   hf upload <user>/contract-risk-api space . --repo-type space --exclude "__pycache__/*" "*/__pycache__/*" "model/*"
   ```

   Never put the weights in the Space repo itself.

3. In the Space settings, check that the **Variables** `MODEL_REPO` and `ALLOWED_ORIGINS` are set
   (or add them there instead of using `-e`). If the model repo is private, add a **Secret** `HF_TOKEN`
   holding a read token (or pass `--secrets HF_TOKEN` to `hf repos create` with the token in your
   environment). The Space rebuilds and downloads the model on every start (about 440 MB).
   `/health` reports `modelLoaded: false` until the download and load finish.

4. Check: `curl https://<user>-contract-risk-api.hf.space/health`.

Fallback with the older CLI (`huggingface_hub` < 1.0): `huggingface-cli login`, then
`huggingface-cli repo create contract-risk-api --type space --space_sdk docker` and
`huggingface-cli upload ...` with the same upload arguments as above. Set the variables in the Space settings.

## Run locally

```sh
uv venv --python 3.11 .venv
uv pip install --python .venv/bin/python --index-url https://download.pytorch.org/whl/cpu torch==2.8.0
uv pip install --python .venv/bin/python -r requirements.txt
MODEL_DIR=/path/to/best ALLOWED_ORIGINS=http://localhost:3000 .venv/bin/uvicorn app:app --port 7860
```

Run from this folder so `risk_scoring` and `data/processed/categories.json` resolve. See
`PROVENANCE.md` for where each piece of code comes from.
