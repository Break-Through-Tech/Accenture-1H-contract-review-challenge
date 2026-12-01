---
title: Contract Risk Review API
colorFrom: gray
colorTo: gray
sdk: gradio
sdk_version: 6.17.3
python_version: 3.12.12
app_file: app.py
license: mit
pinned: false
short_description: Legal-BERT clause detection and risk triage API
---

# Contract Risk Review inference API

Gradio app on a ZeroGPU Space, backing the Contract Risk Review frontend: Legal-BERT CUAD clause
detection (41 categories, sigmoid, threshold 0.5) followed by the provisional `risk_scoring`
rubric. Risk output is a provisional heuristic, not human-reviewed, and not legal advice.

Only the Legal-BERT forward pass runs on the GPU (`@spaces.GPU`); chunking and risk scoring run on
CPU. The GPU request is sized to the number of chunks (10 s plus 1 s per 10 chunks, at most 40 s).
ZeroGPU limits each caller (anonymous visitors by IP) to a few GPU runs and about 2 GPU-minutes a
day. When the GPU is refused (quota or run limit, queue timeout), the forward pass runs on a CPU
copy of the model instead, so requests still succeed, only slower. The Space logs
`GPU unavailable (...); running N chunks on CPU` when that happens.

## Endpoints

Both use Gradio's REST protocol: `POST /gradio_api/call/<name>` with `{"data": [...]}` returns
`{"event_id": "..."}`; `GET /gradio_api/call/<name>/<event_id>` streams server-sent events ending in
`event: complete` (`data: [<result>]`) or `event: error` (`data: {"error": "<message>", ...}`).

- `health`, data `[]` → `{"status": "ok", "model": "<run name>", "modelLoaded": true, "riskScoringCommit": "<sha>"}`
- `analyze`, data `[title, text, id]` → a `ContractDetail` object (same shape as
  `frontend/public/data/contracts/<id>.json`, see `frontend/lib/types.ts`). `id` may be `""`, which
  defaults to the exporter's slug of `title`. Errors: empty title/text, text longer than
  `MAX_TEXT_CHARS` (400,000), and characters outside the BMP (emoji etc.; offsets would drift in JS).

The model loads at startup, so once the Space answers, `health` reports `modelLoaded: true`.
Calls are processed one at a time. The Space page also has a small form for trying it by hand.

```sh
curl -s -X POST https://<user>-contract-risk-api.hf.space/gradio_api/call/health \
  -H 'Content-Type: application/json' -d '{"data": []}'
# {"event_id":"<id>"}
curl -sN https://<user>-contract-risk-api.hf.space/gradio_api/call/health/<id>
```

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `MODEL_REPO` | unset | HF model repo id to `snapshot_download` into `MODEL_DIR` at startup if `MODEL_DIR` has no config.json. |
| `MODEL_REVISION` | unset | Optional revision (commit or tag) of `MODEL_REPO`. |
| `HF_TOKEN` | unset | Secret. Needed only if `MODEL_REPO` is private. |
| `MODEL_DIR` | `./model` | Checkpoint folder (config.json, model.safetensors, tokenizer files, training_info.json). |
| `CHUNK_TOKENIZER` | `./chunk_tokenizer` | Chunking tokenizer folder; filled from `roberta-base` at the pinned revision if empty. |
| `MAX_TEXT_CHARS` | `400000` | Request text limit. |
| `BATCH_SIZE` | `32` | Chunks per GPU forward pass (the CPU fallback uses 8). |
| `DEVICE` | `cuda` on ZeroGPU, else `cpu` | Override the model device. |
| `WORK_DIR` | system temp | Parent of the per-request temporary folder for risk_scoring inputs and outputs. |

## Deploy to a Hugging Face Space

The commands use the `hf` CLI (`hf auth login` first). Replace `<user>`.

1. Upload the model to a model repo, **without** `training_args.bin` (a pickle, not needed):

   ```sh
   hf repos create contract-risk-legal-bert
   hf upload <user>/contract-risk-legal-bert path/to/best . --exclude training_args.bin
   ```

2. Create a Space on huggingface.co/new-space: SDK **Gradio**, hardware **ZeroGPU** (free for
   accounts that qualify; Docker and CPU Gradio Spaces need PRO). In its **Settings → Variables**,
   add `MODEL_REPO` = `<user>/contract-risk-legal-bert`.

3. Push this folder (from the repository root). Never put the weights in the Space repo:

   ```sh
   hf upload <user>/contract-risk-api space . --repo-type space \
     --exclude "__pycache__/*" --exclude "*/__pycache__/*" --exclude "model/*" --exclude "chunk_tokenizer/*"
   ```

4. The Space builds, downloads the model (about 440 MB) and starts. Check the **Logs** tab for
   `Model legal-bert-focal-optuna loaded on cuda`, then run the `curl` above.

## Run locally

Off ZeroGPU, `@spaces.GPU` does nothing and the model runs on CPU (one copy, no fallback).

```sh
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -r requirements.txt gradio==6.17.3
MODEL_DIR=/path/to/best .venv/bin/python app.py     # http://127.0.0.1:7860
```

Run from this folder so `risk_scoring` and `data/processed/categories.json` resolve. Gradio only
allows cross-origin browser calls to a localhost server from localhost pages. See
`PROVENANCE.md` for where each piece of code comes from.
