# AURA Integration QA Preflight Record

**Branch**: `qa/integration-audit` (branched cleanly from `integration/backend` @ `c5a29b6`, zero edits to app code/configs/tests)  
**Audit Date**: `2026-12-12`

---

## 1. Environment & Tooling Inventory

| Component | Measured Version / Spec | Notes |
| :--- | :--- | :--- |
| **OS** | `Microsoft Windows NT 10.0.26200.0` (Windows 11 x64) | CPU: `13th Gen Intel Core i3-1305U` (5 cores / 6 threads), `7.7 GB RAM`, Intel UHD Graphics (`0x0000A7A9`) |
| **Node.js** | `v24.18.0` | Repository root runtime |
| **Python** | `3.11.9` (`backend/.venv`) | `backend/.venv/Scripts/python.exe` |
| **Playwright** | `Version 1.66.0` | Installed browsers: `chromium-1259`, `chromium_headless_shell-1259`, `ffmpeg-1013` |
| **Firefox / WebKit** | **Not installed** | Absent from `%LOCALAPPDATA%\ms-playwright`; cross-browser Firefox/WebKit smoke is flagged `BLOCKED (browser missing)` unless installed |

---

## 2. Backend Baseline Check (`backend/`)

- Command: `.venv\Scripts\python.exe -m pytest -q`
- Result: **`40 passed`** (exit code `0`; 1 Starlette deprecation warning on `starlette.testclient`).
- Suite is green; safe to proceed with QA audit.

---

## 3. Frontend Baseline Checks (`c:\Users\Admin\Desktop\AURA`)

| Check | Command | Result | Observed Notes / Warnings |
| :--- | :--- | :--- | :--- |
| **Lint** | N/A | **NOT DEFINED** | `package.json` defines no `lint` script (`eslint` absent). |
| **Typecheck** | `npm run typecheck` (`tsc --noEmit`) | **PASS (`0` errors)** | Clean compilation across `src/` & `src/integration/`. |
| **Unit Tests** | `npm test` (`vitest run src`) | **PASS (`4/4`, `2.25s`)** | `src/engine/__tests__/golden.test.ts` all passed (`17ms` test time). |
| **Production Build** | `npm run build` (`tsc -b && vite build`) | **PASS (`13.58s`)** | 2,759 modules transformed; PWA precache `146 entries (18240.22 KiB)`. Warnings: dynamic+static import on `src/integration/config.ts` & `src/integration/auth/session.ts`; chunks >500 kB (`maplibre` `822.06 kB`, `charts` `1,145.89 kB`). Generated `vite.config.js`/`.d.ts`/`.tsbuildinfo` cleaned from working directory. |
| **Preview Serve** | `npm run preview -- --port 4173` | **PASS (`200 OK`)** | Vite 5 preview inherits `server.proxy` cleanly: `/api/ready` → `200 application/json`, `<ConnectionBadge />` renders `🟡 Live (degraded)`, `0` console errors. |

---

## 4. `dev:all` Connectivity & Endpoint Verification

Verified live against `uvicorn app.main:app --host 127.0.0.1 --port 8000` + `vite` (`http://localhost:5173`):
- `GET http://127.0.0.1:8000/health` → `200 OK` (`{"status":"ok","service":"aura-backend","version":"0.1.0","environment":"development","degraded":false}`)
- `GET http://127.0.0.1:8000/ready` → `200 OK` (`degraded: true`, `degradation_rung: "osrm_down_bundled_routes"` cleanly when `AURA_OSRM_URL=""`; **observed anomaly**: returned `degradation_rung: "db_down_in_memory_mode"` during an ungraceful prior process shutdown / SQLite lock race — logged for Worst-case `W3` & edge persistence investigation).
- `GET http://127.0.0.1:8000/docs` → `200 OK`
- `GET http://127.0.0.1:8000/v1/admin/stats` → `200 OK`
- `GET http://localhost:5173/api/ready` → `200 application/json`
- `WS ws://localhost:5173/ws?role=dispatcher&format=bus&since_seq=1` → connected, sent `{"type":"ping"}`, received `{"type":"pong","sim_ts":100}`
- Command Center UI `<ConnectionBadge />` rendered `🟡 Live (degraded)` (`0` console errors).

---

## 5. Golden Spec Verification (`backend/fixtures/golden_ghatkopar.json` vs `src/engine/__tests__/golden.test.ts`)

Both sources define identical golden scenario parameters (`seed=202604`, `sim_time_min=100.0`, `hour_of_day=18`, `condition=cardiac`):
- `hosp-a`: `c=0.13`, `p_ready=0.37` (`readiness_score=37`), `eta_range=[12, 18]` (`mid=15`), `detour_d=25`, `door_w=20`, `expected_t=50.8`
- `hosp-b`: `c=0.79`, `p_ready=0.92` (`readiness_score=92`), `eta_range=[22, 30]` (`mid=26`), `detour_d=15`, `door_w=15`, `expected_t=42.2` (`time_saved_vs_nearest_min=8.6`)
- `hosp-c`: `c=0.67`, `p_ready=0.80` (`readiness_score=80`), `eta_range=[26, 38]` (`mid=32`), `detour_d=15`, `door_w=18`, `expected_t=53.0`
- `after_hindmata_flood` (`weather_mode=floodAlert`, `rainfall_mm_hr=86.0`): `hosp-b` `eta_range=[29, 40]` (`mid=33`), `expected_t=49.2`, `margin_to_hosp_a=1.6` min.
- **Expected Golden Ranking**: **`hosp-b` (42.2m) → `hosp-a` (50.8m) → `hosp-c` (53.0m)**, with `hosp-c` serving as the pre-alerted Twin-Lock backup.

---

## 6. Reproducibility Hooks & Selector Audit (Testability Gaps Found)

### Existing `data-testid` Attributes Across `src/` (6 total)
1. `connection-badge` (`src/components/ui/ConnectionBadge.tsx:50`)
2. `hold-conflict-banner` (`src/components/ui/HoldConflictBanner.tsx:18`)
3. `replay-hash-btn` (`src/features/chaos/ChaosLabPage.tsx:116`)
4. `replay-status-banner` (`src/features/chaos/ChaosLabPage.tsx:148`)
5. `audit-verify-chip` (`src/features/trust/TrustPage.tsx:80`, `:190`)

### Testability Gaps & Architectural Risks Identified (No App Code Modified)
1. **Missing `data-testid` selectors**: Hospital ranking cards, ExplainPanel metrics, Crew offline/Go/Choose-another controls, Family destination card, KPI cards, and Disclosure tier panels rely purely on visible text/ARIA roles/layout order.
2. **Default live mode without OSRM shows `🟡 Live (degraded)`**: With default empty `AURA_OSRM_URL`, `/ready` reports `degraded=True` (`osrm_down_bundled_routes`) and `<ConnectionBadge />` displays `🟡 Live (degraded)`. Per audit ground rules, this is treated as an expected, valid live state when OSRM is unavailable (not a failure); full non-degraded `🟢 Live backend` transition can additionally be exercised via an isolated stub `AURA_OSRM_URL` in QA.
3. **`ExplainPanel.tsx` confidence display format**: Renders `ConfidenceChip` as `High (79%)` / `Low (13%)` rather than literal equation string `c=0.79` / `c=0.13` (`B2` math check will verify both DOM formula + percentage vs API/Spec `c`).
4. **No HTTP rate-limiter middleware enforced**: `backend/app/config.py:47` defines `rate_limit_per_min=240`, but no middleware consumes it (directly impacts `E13` & `W8` tests).
5. **No UI seed control on `/benchmark`**: Benchmark Lab uses `assumptions.seed` from global store cleanly, so multi-seed runs (`10` seeds) must invoke `POST /v1/sim/reset?seed=...` or pass `assumptions.seed` directly to `POST /v1/benchmark/run`.
6. **No `lint` script in `package.json`** and **Firefox/WebKit Playwright binaries missing locally**.
7. **Potential SQLite WAL contention between `EventStore` and `WriteAheadPersister`**: Observed `"db_down_in_memory_mode"` after an ungraceful worker shutdown during preflight probe (`deps.py` + `eventstore.py`). Needs targeted inspection during `W1`/`W3`/`6.1` stress tests.
