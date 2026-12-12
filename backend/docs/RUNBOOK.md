# Operations & Latency Runbook

## Common Commands (inside `AURA/backend/`)

- **Seed SQLite DB (`backend/data/aura.db`)**: `.venv/Scripts/python.exe -m scripts.seed` (`make seed`)
- **Print Golden Ghatkopar Table**: `.venv/Scripts/python.exe -m scripts.golden` (`make golden`)
- **Deterministic Hash Replay Verification**: `.venv/Scripts/python.exe -m scripts.replay` (`make replay`)
- **Read-Only 50-Case Frontend Parity Check**: `.venv/Scripts/python.exe -m scripts.check_frontend_parity` (`make parity`)
- **Generate OpenAPI / JSON Schemas / Integration Types**: `.venv/Scripts/python.exe -m scripts.gen_integration`
- **Run API Server**: `.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000` (`make dev`)
- **Run Load Measurement**: `.venv/Scripts/python.exe -m tests.load.load_test`

## Measured Performance Numbers

Measured directly on this local Windows workstation (`Python 3.11.9`, SQLite WAL mode, in-memory `EventBus`, bundled Mumbai routes) via `tests/load/load_test.py`:

| Metric | Target | Measured Result |
| :--- | :--- | :--- |
| `POST /v1/cases` (create + filter + rank + hold) p50 | `< 200 ms` | **9.92 ms** |
| `POST /v1/cases` p95 | `< 200 ms` | **38.35 ms** |
| `POST /v1/cases/{id}/recommend` p50 / p95 | `< 50 ms` | **1.35 ms / 2.11 ms** |
| WebSocket fan-out (50 subscribed clients) | `< 50 ms` | **2.75 ms** |
| Seeded 1,000-case Benchmark (2-worker `ProcessPoolExecutor`) | Single-digit seconds | **1.643 s** |
| Deterministic 19-event Golden Chaos Replay (`scripts.replay`) | Byte-identical hash | **chain_hash `2c929bc6...6131`** |

## Degradation Ladder Verification (`/ready`)

1. `full`: OSRM URL reachable + SQLite/Postgres + Engine normal
2. `osrm_down_bundled_routes`: No OSRM / unreachable OSRM -> bundled corridor JSON + great-circle fallback (`degraded: true`)
3. `db_down_in_memory_mode`: SQLite unavailable -> in-memory world state + write-ahead queue (`never returns 500 to crew`)
4. `engine_fault_degraded_nearest_capable`: Nearest-capable heuristic fallback
5. `offline_crew`: ETag `/v1/crew/bundle` + queued `POST /v1/crew/sync` + SMS SIM outbox (`/v1/crew/outbox`)
