import spaces  # ZeroGPU requires this before torch is imported

import logging
import os
from pathlib import Path

import gradio as gr
import torch
from huggingface_hub import snapshot_download
from transformers import AutoTokenizer

import pipeline
from inference import Classifier

RISK_SCORING_COMMIT = '9a9b20a6ceebc759f7ca7a64f4c51315f4fc10a6'
ROBERTA_REVISION = 'e2da8e2f811d1448a5b465c236feacd80ffbac7b'
MAX_TEXT_CHARS = int(os.environ.get('MAX_TEXT_CHARS', '400000'))
ROOT = Path(__file__).parent
MODEL_DIR = Path(os.environ.get('MODEL_DIR', str(ROOT / 'model')))
CHUNK_TOKENIZER = Path(os.environ.get('CHUNK_TOKENIZER', str(ROOT / 'chunk_tokenizer')))
# Off ZeroGPU (local runs) everything stays on CPU and @spaces.GPU is a no-op.
DEVICE = os.environ.get('DEVICE') or ('cuda' if os.environ.get('SPACES_ZERO_GPU') or torch.cuda.is_available() else 'cpu')

logging.basicConfig(level=logging.INFO)
log = logging.getLogger('contract-risk')

repo = os.environ.get('MODEL_REPO')
if not (MODEL_DIR / 'config.json').exists() and repo:
    log.info('Downloading %s to %s', repo, MODEL_DIR)
    snapshot_download(repo, local_dir=MODEL_DIR, token=os.environ.get('HF_TOKEN') or None,
                      revision=os.environ.get('MODEL_REVISION') or None,
                      ignore_patterns=['training_args.bin', '*.pt', '*.pth', '*.ckpt'])
if not (MODEL_DIR / 'config.json').exists():
    raise FileNotFoundError(f'No model at {MODEL_DIR}; set MODEL_DIR or MODEL_REPO')
if not (CHUNK_TOKENIZER / 'tokenizer.json').exists():
    # Chunking tokenizer from notebook 02 (roberta-base), pinned.
    AutoTokenizer.from_pretrained('roberta-base', revision=ROBERTA_REVISION, use_fast=True) \
        .save_pretrained(CHUNK_TOKENIZER)

# ZeroGPU wants the model on cuda at import time; it is moved to a real GPU inside @spaces.GPU calls.
classifier = Classifier(MODEL_DIR, CHUNK_TOKENIZER, int(os.environ.get('BATCH_SIZE', '32')), DEVICE)
log.info('Model %s loaded on %s', classifier.name, DEVICE)
# ZeroGPU limits each visitor (anonymous ones by IP) to a few GPU runs and minutes a day; past that the
# request falls back to this CPU copy instead of failing.
cpu_classifier = classifier if DEVICE == 'cpu' else Classifier(MODEL_DIR, CHUNK_TOKENIZER, 8, 'cpu')


def gpu_seconds(texts):
    # Anonymous visitors get about 2 GPU-minutes a day, so request only what the batch needs.
    return min(40, 10 + len(texts) // 10)


@spaces.GPU(duration=gpu_seconds)
def gpu_forward(texts):
    return classifier.forward(texts)


def forward(texts):
    if cpu_classifier is classifier:
        return classifier.forward(texts)
    try:
        return gpu_forward(texts)
    except Exception as exc:  # ZeroGPU quota and run limits, queue timeouts, aborted GPU tasks
        log.warning('GPU unavailable (%s: %s); running %d chunks on CPU', type(exc).__name__, exc, len(texts))
        return cpu_classifier.forward(texts)


def analyze(title: str, text: str, contract_id: str = '') -> dict:
    """Detect CUAD clauses and score contract risk. Returns a ContractDetail object."""
    title = (title or '').strip()
    text = text or ''
    if not title:
        raise gr.Error('title must not be empty')
    if not text.strip():
        raise gr.Error('text must not be empty')
    if len(text) > MAX_TEXT_CHARS:
        raise gr.Error(f'Text is {len(text):,} characters; the limit is {MAX_TEXT_CHARS:,}')
    if any(ord(ch) > 0xFFFF for ch in text):
        raise gr.Error('Text contains characters outside the Basic Multilingual Plane (e.g. emoji); '
                       'remove them so character offsets match in the browser')
    try:
        return pipeline.analyze(classifier, title, text, contract_id.strip() or None, forward=forward)
    except gr.Error:
        raise
    except Exception as exc:
        log.exception('Analysis failed')
        raise gr.Error(f'Analysis failed: {type(exc).__name__}: {exc}'[:300])


def health() -> dict:
    """Service status for the frontend."""
    return {'status': 'ok', 'model': classifier.name, 'modelLoaded': True, 'riskScoringCommit': RISK_SCORING_COMMIT}


with gr.Blocks(title='Contract Risk Review API') as demo:
    gr.Markdown('# Contract Risk Review API\nLegal-BERT CUAD clause detection plus a provisional risk '
                'triage. Heuristic output, not human-reviewed, not legal advice. The web app calls the '
                '`analyze` and `health` endpoints (see "Use via API" below).')
    title_in = gr.Textbox(label='Title')
    text_in = gr.Textbox(label='Contract text', lines=12, max_length=MAX_TEXT_CHARS)
    id_in = gr.Textbox(label='ID (optional)')
    run = gr.Button('Analyze', variant='primary')
    out = gr.JSON(label='Result')
    run.click(analyze, [title_in, text_in, id_in], out, api_name='analyze')
    gr.api(health, api_name='health')

if __name__ == '__main__':
    demo.queue(default_concurrency_limit=1).launch(show_error=True)
