"""Chunking and Legal-BERT inference, reproducing the training pipeline.

Chunking: notebooks/pipeline/02_data_tokenization_and_chunking.ipynb (`sub_tokenizer`):
roberta-base fast tokenizer, max_length 512, stride 128, overflow chunks, offsets into the
raw contract text. Model input: notebooks/pipeline/05_model_training.ipynb (`clean_text`,
`tokenize_split`): runs of 3+ identical punctuation collapsed to 3, Legal-BERT tokenizer,
max_length 512, truncation; sigmoid probabilities. The cleanup only affects model input; the
chunk text handed to risk scoring stays the raw source slice.
"""
import json
import re
from pathlib import Path

import numpy as np
import pandas as pd
import torch
from transformers import AutoModelForSequenceClassification, AutoTokenizer

MAX_LENGTH = 512
STRIDE = 128
PUNCT_RUN = re.compile(r"([^\w\s])\1{2,}")
CATEGORIES_PATH = Path(__file__).parent / 'data/processed/categories.json'


def clean_text(text):
    return PUNCT_RUN.sub(r"\1\1\1", text)


def chunk_contract(tokenizer, title, context):
    """Copy of notebook 02 `sub_tokenizer`; returns rows with raw-text offsets."""
    encoded = tokenizer(context, max_length=MAX_LENGTH, stride=STRIDE, truncation=True,
                        return_overflowing_tokens=True, return_offsets_mapping=True)
    chunks = []
    for chunk_id, offsets in enumerate(encoded['offset_mapping']):
        valid = [(s, e) for s, e in offsets if e > s]
        if not valid:
            continue
        chunks.append({'title': title, 'chunk_id': chunk_id, 'char_start': valid[0][0],
                       'char_end': valid[-1][1], 'chunk_text': context[valid[0][0]:valid[-1][1]]})
    return chunks


class Classifier:
    def __init__(self, model_dir, chunk_tokenizer, batch_size=8, device='cpu'):
        model_dir = Path(model_dir)
        self.categories = json.loads(CATEGORIES_PATH.read_text())
        self.tokenizer = AutoTokenizer.from_pretrained(model_dir, use_fast=True)
        self.model = AutoModelForSequenceClassification.from_pretrained(model_dir).eval().to(device)
        config = self.model.config
        labels = [config.id2label[i] for i in range(config.num_labels)]
        if labels != self.categories:
            raise ValueError('Model id2label order does not match categories.json')
        info_path = model_dir / 'training_info.json'
        info = json.loads(info_path.read_text()) if info_path.exists() else {}
        if info:
            if info.get('categories', labels) != labels:
                raise ValueError('training_info.json categories differ from model id2label')
            if info.get('text_cleanup') is False:
                raise ValueError('Checkpoint was trained without text cleanup; this server applies it')
        self.chunk_tokenizer = AutoTokenizer.from_pretrained(chunk_tokenizer, use_fast=True)
        self.batch_size = batch_size
        self.name = info.get('run') or model_dir.name

    @torch.no_grad()
    def forward(self, texts):
        """Sigmoid probabilities (len(texts) x categories) for cleaned chunk texts."""
        probs = []
        for i in range(0, len(texts), self.batch_size):
            enc = self.tokenizer(texts[i:i + self.batch_size], max_length=MAX_LENGTH, truncation=True,
                                 padding=True, return_tensors='pt').to(self.model.device)
            probs.append(torch.sigmoid(self.model(**enc).logits.float()).cpu().numpy())
        return np.clip(np.concatenate(probs).astype(np.float64), 0.0, 1.0)

    def predict(self, title, text, forward=None):
        """Return (predictions, chunks) frames in the risk_scoring input format.

        `forward` replaces self.forward, e.g. with a ZeroGPU-decorated wrapper.
        """
        chunks = chunk_contract(self.chunk_tokenizer, title, text)
        if not chunks:
            raise ValueError('Text produced no tokens')
        probs = (forward or self.forward)([clean_text(c['chunk_text']) for c in chunks])
        chunk_frame = pd.DataFrame(chunks)
        predictions = pd.DataFrame(probs, columns=self.categories)
        predictions.insert(0, 'chunk_id', chunk_frame.chunk_id.to_numpy())
        predictions.insert(0, 'title', title)
        return predictions, chunk_frame

