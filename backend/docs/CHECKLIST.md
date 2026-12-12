# AURA Backend Verification Checklist

Tracks Section 15 phases and non-negotiable acceptance gates. Updated after each phase is executed and verified.

## Repository Integrity
- [x] Phase 0 completed read-only; no root or frontend files modified (`src/`, `public/`, `package.json`, `vite.config.ts`, root `.gitignore`, root `README.md` untouched).
- [x] All SQLite DB files live inside `backend/data/aura.db`.
- [x] Python environment isolated in `backend/.venv`.

## Build Phases (Section 15)
- [x] Phase 1: Scaffold `backend/` (`pyproject.toml`, SQLite config, optional Docker profiles, `/health`, `/ready`, OpenAPI, `ruff`, `mypy`)
- [x] Phase 2: Models, SQLite DB, Alembic migrations, offline OSM/BMC/flood snapshots, seed script, `cities/mumbai.yaml`
- [x] Phase 3: Engine Core (`Decimal ROUND_HALF_UP`, `mulberry32`, confidence, readiness, eligibility, `E[T]`, explain trace) + Golden Tests green
- [x] Phase 4: Event store with SHA-256 hash chain, `EventBus`, `/ws` & `/sse`, `replay_buffer`, `/audit/verify` + tamper test
- [x] Phase 5: Strict Case FSM, Handshake, separate Resource Confirmation, Responsiveness, Silence timeout (`UNCONFIRMED`)
- [x] Phase 6: Routing providers (OSRM -> bundled -> degraded), congestion + monsoon flood model, re-eval loop, ambulance mover, tunnel extrapolation
- [x] Phase 7: Atomic Soft-Hold conflict detector, Twin-Lock (`UNCONFIRMED_BACKUP` flag), PNR junctions, concurrency & Hypothesis property tests
- [x] Phase 8: Simulated feed daemon, hospital personas, auto-responders, transparent reliability rule
- [x] Phase 9: Privacy tokens, ETA-driven progressive tiers, serializer `redact()`, consent + 24h retention janitor, log PII scrubber, family `/track/{token}`
- [x] Phase 10: Chaos endpoints (`cause_id` cascades), 6 seeded scenarios, `/sim/*` controls, deterministic replay tests
- [x] Phase 11: Analytics KPIs, 18-chart endpoints, server-side case grid, shared cross-filtering
- [x] Phase 12: Process-pool benchmark (1,000 cases + ablation + honesty test), 50-case parity fixtures + `check_frontend_parity.py`
- [x] Phase 13: Crew sync (`POST /crew/sync`), offline bundle (`ETag`), simulated SMS outbox, 5-rung degradation ladder, load test (`docs/RUNBOOK.md`)
- [x] Phase 14: Stretch — Time Machine, Counterfactual fork, Chaos Monkey, `pune_demo.yaml`
- [x] Phase 15: Integration kit (`backend/integration/`), `/playground`, docs, `backend/README.md`, final full suite & clean `git status` verification

## Flood Spot Note
- [x] BMC chronic flood-spot list approximate coordinates snapped to OSM road geometry and flagged `approximate: true` (verify against current BMC list before final submission).

## Parity & Latency Notes
- **50-case Frontend Parity (`scripts/check_frontend_parity.py`)**: All 50 cases pick the exact same top hospital (`max_algorithmic_delta_min: 0.1`); 2 edge cases (`parity-09`, `parity-14`) show `0.2 min` difference due to mandatory Section 6 intermediate `c` rounding (`ROUND_HALF_UP`). Reported without modifying `src/`.
- **Measured Load Latency (`tests/load/load_test.py`)**: `POST /v1/cases` p50 `9.92 ms` / p95 `38.35 ms`, WS 50-client fan-out `2.75 ms`, 1,000-case benchmark `1.643 s`.
