# AURA Backend (Singularity 2.0 PS-01 — Mumbai Edition)

Decision-support backend, hash-chained event store, deterministic simulation engine, analytics API, and integration kit for **AURA — Trust Before Transport**.

> **Honesty & Data Disclaimer:** Hospital capability/availability data in this prototype is simulated to a documented schema (`data/schemas/hospital-feed.json`). Not live hospital data. Recommendations are decision support only; crew judgement is final.

## 5-Minute Quickstart (Python Only — No Docker/Postgres/Redis Required)

```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.venv\Scripts\Activate.ps1
# POSIX: source .venv/bin/activate

pip install -e ".[dev]"
python -m scripts.seed
python -m scripts.golden
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Open:
- Interactive API Docs: `http://127.0.0.1:8000/docs`
- Judge API & WebSocket Playground: `http://127.0.0.1:8000/playground`

## Optional Infrastructure Profiles

Docker Compose (`backend/docker-compose.yml`) provides opt-in profiles for PostgreSQL 16 + PostGIS (`--profile postgres`), Redis (`--profile redis`), and OSRM (`--profile osrm`). Local SQLite (`backend/data/aura.db`), in-memory pub/sub, and bundled routes run out of the box.

## Verification Commands

```bash
ruff check app tests scripts
mypy app
pytest
python -m scripts.replay
python -m scripts.check_frontend_parity
```
