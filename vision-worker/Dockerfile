# PickleVision Match Vision worker (GPU). Same image on the laptop and on a
# cloud GPU server: configuration is environment variables only.
FROM python:3.11-slim

ENV PYTHONUNBUFFERED=1 \
    NVIDIA_DRIVER_CAPABILITIES=compute,utility,video \
    VISION_DATA_DIR=/data/jobs \
    VISION_CACHE_DIR=/data/vcache \
    BALL_MODEL=/models/tracknet-clean3a.pt \
    BALL_TRACKNET_CONF=0.25

RUN apt-get update && apt-get install -y --no-install-recommends \
        ffmpeg libgl1 libglib2.0-0 fonts-dejavu-core curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
# PyPI's Linux torch wheels are the CUDA build (bring their own CUDA runtime).
RUN pip install --no-cache-dir torch torchvision
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Bake the RF-DETR-Seg weights into the image (pinned by the rfdetr version), so
# a running worker never depends on a model download.
ARG SEG_MODEL_SIZE=small
ENV SEG_MODEL_SIZE=${SEG_MODEL_SIZE}
RUN mkdir -p /weights && cd /weights && python -c "import os, rfdetr; m={'nano':rfdetr.RFDETRSegNano,'small':rfdetr.RFDETRSegSmall,'medium':rfdetr.RFDETRSegMedium,'large':rfdetr.RFDETRSegLarge}[os.environ['SEG_MODEL_SIZE']](device='cpu')" \
    && (ls /weights/*.pth >/dev/null 2>&1 || find / -xdev -name "rf-detr-seg-*.p*" -size +1M 2>/dev/null | head -1 | xargs -I{} cp {} /weights/rf-detr-seg-${SEG_MODEL_SIZE}.pth) \
    && ls -la /weights && ls /weights/*.pth
ENV SEG_WEIGHTS=/weights

COPY mv ./mv
COPY app.py .

EXPOSE 8001
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=3 \
    CMD curl -fs http://localhost:8001/health || exit 1
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8001"]
