# InsightFlow API + ingest worker image. Build context: repository root.
#   docker build -f backend/Dockerfile -t insightflow-api .

# 1) Build the tracking SDK so the API can serve /tracker.js and /recorder.js.
FROM node:22-alpine AS sdk
WORKDIR /sdk
COPY sdk/package.json sdk/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY sdk/ ./
RUN node build.mjs

# 2) Python runtime.
FROM python:3.11-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 \
    SDK_DIST_DIR=/app/sdk-dist APP_ENV=production
WORKDIR /app
COPY backend/requirements.txt ./
RUN pip install --retries 10 --timeout 60 -r requirements.txt
COPY backend/ ./
COPY --from=sdk /sdk/dist /app/sdk-dist
RUN useradd --system --uid 10001 insightflow && mkdir -p /data/blobs && chown -R insightflow /data /app
USER insightflow
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=3s --retries=5 CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://localhost:8000/health').status==200 else 1)"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
