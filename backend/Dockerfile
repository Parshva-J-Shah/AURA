# Multi-stage non-root Dockerfile for AURA Backend
FROM python:3.11-slim AS builder

WORKDIR /build
RUN apt-get update && apt-get install -y --no-install-recommends build-essential && rm -rf /var/lib/apt/lists/*
COPY pyproject.toml ./
RUN python -m venv /opt/venv && /opt/venv/bin/pip install --no-cache-dir -e .

FROM python:3.11-slim AS runtime
WORKDIR /app
RUN useradd --create-home --shell /bin/bash aura
COPY --from=builder /opt/venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"
ENV AURA_DATABASE_URL="sqlite+aiosqlite:///./data/aura.db"
COPY --chown=aura:aura . .
RUN mkdir -p /app/data && chown -R aura:aura /app/data
USER aura
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health')"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
