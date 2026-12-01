# Contract Risk Review — web app

A reviewer-facing frontend for the Accenture 1H project: Legal-BERT clause detection on CUAD plus the provisional four-signal risk triage. Scores are heuristic, not human-reviewed, and not legal advice.

| Page | What it shows |
| --- | --- |
| `/` Triage dashboard | KPIs, the ranked review queue (search, filter, sort), distributions of clause scores and signal status |
| `/contracts/[id]` Contract copilot | Full contract text with evidence groups highlighted, clause navigator, four-signal breakdown, rule matches, review flags, "Not detected — review" list, AI explanation |
| `/analyze` Analyze contracts | Batch upload (.txt / .pdf / paste) sent to the model service; results open in the same copilot view and are saved in the browser (IndexedDB, `lib/saved-analyses.ts`) until removed |
| `/model` Model performance | Final model metrics, baselines, per-category F1, experiments, training curve |
| `/methodology` Methodology | Pipeline, rubric explorer, glossary, limitations, provenance |

The demo data is the **61 validation contracts** scored by the risk pipeline. Test contracts are blocked by the pipeline by design.

## Run locally

Requires Node 20+.

```bash
cd frontend
npm install
cp .env.example .env.local   # then fill in values (optional, see below)
npm run dev                   # http://localhost:3000
```

Production check: `npm run build && npm run start`.

## Environment variables

All optional. The site works without any of them.

| Variable | Default | Purpose |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | unset | Enables AI clause explanations (Claude Haiku 5.5). Server-only. Without it, the panel shows an offline explanation built from the rubric fields. |
| `AI_SPEND_CAP_USD` | `5` | App-side spend cap, metered from token usage. In-memory per server instance, so also set a spend limit in the Anthropic Console (that is the real hard cap). |
| `AI_RATE_LIMIT_PER_MIN` | `10` | AI requests per client IP per minute. |
| `AI_MAX_OUTPUT_TOKENS` | `400` | Max tokens per AI answer. |
| `NEXT_PUBLIC_INFERENCE_URL` | unset | Base URL of the model service (e.g. `https://<user>-contract-risk-api.hf.space`). Enables `/analyze`. |

Never commit `.env.local`. Never prefix the Anthropic key with `NEXT_PUBLIC_`.

### AI cost

Haiku 5.5 costs $0.10 / $0.50 per million input / output tokens. One explanation is about 1.5K input and 400 output tokens, roughly $0.0004. Explanations run only when a reviewer clicks "Explain this clause"; repeated requests are cached. Budget guard rails: Console workspace spend limit plus prepaid credits with auto-reload off.

## Regenerate the data

The pages are statically generated from `public/data/*.json`, produced by `scripts/export_data.py` from a risk-scoring run.

```bash
# from the repo root, with pandas + pyarrow installed
python frontend/scripts/export_data.py \
  --repo <checkout of feat/risk-scoring> \
  --run <repo>/results/risk_scoring/<run-name> \
  --out frontend/public/data \
  --commit <risk-scoring commit sha>
```

The exporter checks that every highlight offset matches the contract text and that per-category F1 recomputed from `test_predictions.parquet` matches the reported macro F1. Current bundle: risk-scoring commit `9a9b20a`, run `frontend-demo`.

## Model inference service

`/analyze` calls a Gradio app in [`../space`](../space), hosted on a free ZeroGPU Hugging Face Space, that runs the Legal-BERT checkpoint and the risk-scoring package and returns the same JSON shape as `public/data/contracts/<id>.json`. The browser calls its `health` and `analyze` endpoints directly (`lib/inference-client.ts`); see `space/README.md` for deployment. ZeroGPU limits each anonymous visitor to a few GPU runs a day; past that the Space runs the model on CPU instead, so analysis still works, only slower. Idle Spaces sleep, so the first request can take a minute or two while it wakes.

## Deploy (Vercel)

1. Import the repo in Vercel and set the **Root Directory** to `frontend`.
2. Add the environment variables above (Production scope).
3. Deploy. The Space accepts browser calls from any origin, so no CORS setup is needed.

`NEXT_PUBLIC_INFERENCE_URL` is baked in at build time, so redeploy after changing it.

## Code map

- `lib/types.ts` — the data contract shared by the exporter, the pages and the model service.
- `lib/data.ts` — build-time loaders (server-only).
- `components/dashboard`, `components/copilot`, `components/analyze`, `components/model`, `components/methodology` — one folder per page.
- `app/api/explain`, `app/api/chat`, `lib/ai/*` — Haiku explainer with rate limit, spend meter, cache and offline fallback.
- `components/assistant`, `app/api/assistant`, `lib/ai/knowledge.ts` — the "Ask AI" chat on every page. It knows the model metrics and the 61-contract portfolio (bundled at build time) and, on a contract page, the open contract and selected clause. It shares the same rate limit and spend cap.
- Next.js 16 App Router: read `node_modules/next/dist/docs/` before changing framework code.
