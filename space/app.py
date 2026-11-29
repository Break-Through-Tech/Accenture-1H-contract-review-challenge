import logging
import os
import threading
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

import pipeline

RISK_SCORING_COMMIT = '9a9b20a6ceebc759f7ca7a64f4c51315f4fc10a6'
MAX_TEXT_CHARS = int(os.environ.get('MAX_TEXT_CHARS', '400000'))
MODEL_DIR = Path(os.environ.get('MODEL_DIR', str(Path(__file__).parent / 'model')))

log = logging.getLogger('contract-risk')
state = {'classifier': None, 'error': None, 'loading': False}
# One CPU inference at a time; concurrent requests would only contend for the same cores.
inference_lock = threading.Lock()


def load_model():
    state['loading'] = True
    try:
        repo = os.environ.get('MODEL_REPO')
        if not (MODEL_DIR / 'config.json').exists() and repo:
            from huggingface_hub import snapshot_download
            log.info('Downloading %s to %s', repo, MODEL_DIR)
            snapshot_download(repo, local_dir=MODEL_DIR, token=os.environ.get('HF_TOKEN') or None,
                              revision=os.environ.get('MODEL_REVISION') or None,
                              ignore_patterns=['training_args.bin', '*.pt', '*.pth', '*.ckpt'])
        if not (MODEL_DIR / 'config.json').exists():
            raise FileNotFoundError(f'No model at {MODEL_DIR}; set MODEL_DIR or MODEL_REPO')
        from inference import load_classifier
        state['classifier'] = load_classifier()
        log.info('Model loaded from %s', MODEL_DIR)
    except Exception as exc:
        state['error'] = f'{type(exc).__name__}: {exc}'
        log.exception('Model load failed')
    finally:
        state['loading'] = False


@asynccontextmanager
async def lifespan(app):
    threading.Thread(target=load_model, daemon=True).start()
    yield


app = FastAPI(title='Contract Risk Review inference', lifespan=lifespan)
origins = [o.strip() for o in os.environ.get('ALLOWED_ORIGINS', '*').split(',') if o.strip()]
app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=['GET', 'POST'],
                   allow_headers=['Content-Type'], allow_credentials=False)


class AnalyzeRequest(BaseModel):
    id: str | None = None
    title: str
    text: str


@app.get('/health')
def health():
    classifier = state['classifier']
    return {'status': 'ok', 'model': classifier.name if classifier else None,
            'modelLoaded': classifier is not None, 'riskScoringCommit': RISK_SCORING_COMMIT}


@app.post('/analyze')
def analyze(req: AnalyzeRequest):
    if len(req.text) > MAX_TEXT_CHARS:
        raise HTTPException(413, f'Text is {len(req.text):,} characters; the limit is {MAX_TEXT_CHARS:,}')
    title = req.title.strip()
    if not title:
        raise HTTPException(422, 'title must not be empty')
    if not req.text.strip():
        raise HTTPException(422, 'text must not be empty')
    if any(ord(ch) > 0xFFFF for ch in req.text):
        raise HTTPException(422, 'text contains characters outside the Basic Multilingual Plane (e.g. emoji); '
                                 'remove them so character offsets match in the browser')
    classifier = state['classifier']
    if classifier is None:
        detail = 'Model is still loading; retry shortly' if state['loading'] else \
            f'Model not available: {state["error"] or "not loaded"}'
        raise HTTPException(503, detail)
    with inference_lock:
        return pipeline.analyze(classifier, title, req.text, req.id or None)
