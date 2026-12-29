FROM python:3.12-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
      adb \
      ca-certificates \
      curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY backend/server.py /app/backend/server.py
COPY web /app/web

ENV HOST=0.0.0.0 \
    PORT=8080 \
    WEB_DIR=/app/web \
    PYTHONUNBUFFERED=1

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8080/api/health || exit 1

CMD ["python3", "/app/backend/server.py"]