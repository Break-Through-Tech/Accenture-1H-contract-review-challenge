FROM python:3.11-slim

RUN useradd -m -u 1000 user && mkdir -p /home/user/app && chown user:user /home/user/app

COPY requirements.txt /opt/requirements.txt
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch==2.8.0 \
 && pip install --no-cache-dir -r /opt/requirements.txt

USER user
ENV HOME=/home/user \
    HF_HOME=/home/user/.cache/huggingface \
    PYTHONUNBUFFERED=1 \
    MODEL_DIR=/home/user/app/model \
    CHUNK_TOKENIZER=/home/user/app/chunk_tokenizer
WORKDIR /home/user/app

# Chunking tokenizer from notebook 02 (roberta-base), pinned and baked into the image.
RUN python -c "from transformers import AutoTokenizer; AutoTokenizer.from_pretrained('roberta-base', revision='e2da8e2f811d1448a5b465c236feacd80ffbac7b', use_fast=True).save_pretrained('chunk_tokenizer')"

COPY --chown=user . .

EXPOSE 7860
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "7860"]
