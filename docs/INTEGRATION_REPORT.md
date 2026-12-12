# AURA Frontend ↔ Backend Integration Report

**Branch**: `integration/backend` (branched from `f6fcc28` / `main`)  
**Scope Compliance**: Frontend visual design, `src/engine/` mathematical formulas, baseline tests (`tests/demo.spec.ts`, `src/engine/__tests__/golden.test.ts`), root `README.md`, and root `.gitignore` remain completely untouched.

---

## 1. Contract Mismatch Report & Resolutions

Classification key: **A** = identical semantic/shape · **B** = rename/reshape resolved in frontend mappers (`src/integration/mappers/`) · **C** = missing on backend (added cleanly in `backend/` with contract tests) · **D** = semantic distinction preserved explicitly.

| Area / Event | Frontend (`SimBus` / `src/engine`) | Backend (REST / `WS /ws?format=bus`) | Shape & Semantic Differences | Class | Resolution |
| :--- | :--- | :--- | :--- | :---: | :--- |
| **WS Envelope** | `{ type: 'STATE_SYNC' \| 'ENGINE_EVENT', senderTabId, timestamp, payload }` | `EventEnvelope` (`seq`, `id`, `sim_ts`, `wall_ts`, `cause_id`, `payload`, `provenance`) | Live WS uses `?format=bus` wrapper so backend frames arrive inside `BusEvent` with `seq` ordering + `cause_id`. | **B** | `WebSocketBus` validates via `FrontendBusEventSchema`, buffers out-of-order `seq`, deduplicates, and batches per `requestAnimationFrame`. |
| **Handshake vs. Resource vs. Responsiveness** | `hospital.responsiveness` separate from `hospital.claims` (`confirmHospitalResource`) | Three separate entities: `Handshake`, `ResourceConfirmation`, `ResponsivenessStat` | Semantics match strictly: Accept NEVER alters `p_ready`; only resource confirmations/live feeds/crew reports do; silence → `UNCONFIRMED`. | **A / D** | Mapped cleanly in `hospitalMapper.ts`; verified by E2E Tests 2 & 3 (`Accepted ✅` preserves `92/100`). |
| **Readiness Heuristic** | `readinessScore` (0–100 integer) | `p_ready` (0–1) + `readiness_score` (0–100 heuristic) | Intermediate `ROUND_HALF_UP` rounding (`Decimal` on `c` then `p_ready`); never described as "% probability". | **D** | Client uses backend `readiness_score` directly (`parity.spec.ts` verifies `0.79/92` and `0.13/37`). |
| **ETA Range & Routing** | `eta.rangeMin: [low, high]`, `eta.midMin` | `eta_range_min: { low, mid, high }` | Snake_case object vs tuple `[low, high]`; backend falls back from OSRM → bundled GeoJSON (`degraded: true`). | **B** | Reshaped in `caseMapper.ts`; Golden E[T] `50.8 / 42.2 / 53.0` and Flood `49.2 / 1.6m` match backend strictly. |
| **Resource & Weather Enums** | `cathLab`, `strokeTeam`, `ICU`, `overcast` | Accepts both camelCase and `cath_lab`, `stroke_team`, `icu_bed`, `lightRain` | Minor enum casing/aliases. | **B** | Normalized bi-directionally in `enumMappers.ts`. |
| **Provenance Badges** | `<SimChip />` | `provenance: 'real' \| 'simulated' \| 'assumption' \| 'derived'` | Trust & KPI cards render `REAL` green pill vs `SIM` / `ASSUMPTION` chip driven from API provenance fields. | **B** | Added `provenance` prop on `SimChip.tsx` + `trustMapper.ts`. |
| **City Hour Update** | `setHourOfDay(hour)` | Missing `PUT /v1/sim/hour` endpoint | Needed dedicated endpoint to recalculate ETAs & emit timeline update on slider move. | **C** | Added `PUT /v1/sim/hour` (`backend/app/api/sim.py`) + test in `test_integration_additions.py`. |
| **Deterministic Replay** | `resetScenario()` | Missing `POST /v1/sim/replay?seed=...` comparing previous `chain_tip` | Needed explicit replay hash comparison (`matched: true \| false \| null`). | **C** | Added `POST /v1/sim/replay` (`backend/app/api/sim.py`) returning `chain_tip`, `previous_chain_tip`, `matched`. |
| **Tiered Disclosure API** | `advanceDisclosureTier(caseId, tier)` | Missing explicit disclosure advance endpoint | Needed backend state progression emitting `disclosure.unlocked` + `syncable_state.timeline` projection. | **C** | Added `POST /v1/cases/{id}/disclosure` (`backend/app/api/cases.py`) + timeline/audit projection in `WorldService`. |
| **409 Hold Conflict i18n & Telemetry** | `HoldConflictBanner` + smooth ambulance `progress` | `409` lacked `reason_code`/`reason_params`; `AMBULANCE_POSITION` omitted `progress`; `benchmark` emitted only 100% progress | Needed `reason_code`/`reason_params` for EN/HI/MR localization, `progress` field, and progressive benchmark ticks. | **C** | Added `reason_code`/`reason_params` (`errors.py`, `holds.py`), `progress` (`reeval_loop.py`), progressive ticks (`runner.py`). |
| **Timeline & Audit Snapshot Sync** | `cases[].timeline[]` and `auditLog[]` | Initially omitted from `build_frontend_syncable_state()` | Frontend timeline and Excel Audit sheet needed backend events synced on `/v1/sim/state`. | **C** | Projected bounded timeline & audit entries inside `WorldService.emit()` & `build_frontend_syncable_state()`. |

---

## 2. Changed & Added Files (Scope Rule Audit)

Verified via `git diff --stat f6fcc28..HEAD` (plus new `integration-tests/e2e/*` and `docs/*` files). Zero prohibited files (`design/`, `engine/*` formulas, baseline tests, root `README.md`, root `.gitignore`) were modified.

| File / Folder | Status | Scope Rule Justification |
| :--- | :---: | :--- |
| `.env.example` | Modified | Added `VITE_BACKEND_MODE`, `VITE_API_BASE_URL`, `VITE_WS_URL` (Section 3 env config). |
| `package.json`, `package-lock.json` | Modified | Added `dev:backend`, `dev:all`, `gen:api-types` scripts and dev dependencies (`openapi-typescript`, `concurrently`). |
| `vite.config.ts` | Modified | Added `/api` and `/ws` dev proxy plus quiet `ECONNREFUSED /ready` fallback so offline `sim` mode logs zero console errors. |
| `src/integration/**` (`21` files) | Added | API types (`schema.d.ts`), REST client, Zod guards, log scrubber, `ConnectionManager`, `WebSocketBus`, `BusProvider`, normalized `liveReadStore` & `eventReducer`, `liveCommands`, mappers, and Crew IndexedDB offline outbox (`crewOutbox.ts`). |
| `src/app/App.tsx`, `AppShell.tsx` | Modified | Wrapped routes in `<BusProvider>`, mounted `<ConnectionBadge />`, wired header Weather control to backend. |
| `src/components/ui/ConnectionBadge.tsx` | Added | Top-bar honest mode pill + diagnostics popover & manual reconnect trigger. |
| `src/components/ui/HoldConflictBanner.tsx` | Added | Interactive `409` soft-hold conflict alert showing backend `next_best` switches & Dispatcher override. |
| `src/components/ui/{ExplainPanel,SimChip}.tsx`, `src/components/map/CityMap3D.tsx` | Modified | Consumes backend `explainMeta.substitutedMath`, API-driven `provenance` pills, and live backend evaluations. |
| `src/engine/store.ts` | Modified | Dispatches `liveCommands` when `isLiveBackend === true` and gates local `BroadcastChannel` to `sim` mode (formulas untouched). |
| `src/features/{command,crew,hospital,family,chaos,benchmark,analytics,trust,landing}/*` (`9` pages + `ChartCatalogue.tsx`) | Modified | Data-source hooks switched to backend stores/endpoints (`useCaseEvaluation`, `/v1/kpis`, `/v1/analytics/*`, `/v1/benchmark/*`, `/v1/trust/*`, `/v1/crew/bundle`, `/v1/track/{token}`); zero layout/CSS redesigns. |
| `src/i18n/{en,hi,mr}.json` | Modified | Added localized connection-state & reason-code strings for EN, HI, and MR. |
| `backend/app/{api/cases,api/holds,api/sim,benchmark/runner,engine/reeval_loop,models/errors,services/world}.py`, `backend/data/schemas/openapi.json`, `backend/integration/api-types.ts`, `backend/tests/contract/test_integration_additions.py` | Modified / Added | Additive endpoints/fields proven necessary by the mismatch table (`PUT /v1/sim/hour`, `POST /v1/sim/replay`, `POST /v1/cases/{id}/disclosure`, 409 `reason_code`, `progress`, timeline projection) with full backend test coverage. |
| `integration-tests/{contract,connection,parity}.spec.ts`, `integration-tests/playwright.live.config.ts`, `integration-tests/e2e/live-suite.spec.ts` | Added | Automated contract checks, WS fault-tolerance unit tests, `sim`-vs-`live` Golden parity test, and 10-scenario live Playwright E2E suite. |
| `docs/{INTEGRATION.md,INTEGRATION_REPORT.md,INTEGRATION_CHECKLIST.md}` | Added | Integration runbook, mismatch/performance report, and evidence checklist. |

---

## 3. Verification Results (Tests & Failure Drills)

### Automated Suites
- **Backend (`cd backend`)**:
  - `.venv\Scripts\python.exe -m pytest` → **`40 passed`** in `14.48s` (0 failures, includes `test_integration_additions.py`)
  - `.venv\Scripts\python.exe -m ruff check` → **`All checks passed!`**
  - `.venv\Scripts\python.exe -m mypy app` → **`Success: no issues found in 102 source files`**
- **Frontend Baseline (`sim` fallback mode, backend stopped)**:
  - `npm run typecheck` (`tsc --noEmit`) → **`0 errors`**
  - `npm test` (`vitest run src`) → **`4/4 passed`** (`golden.test.ts`, 897ms)
  - `npm run test:e2e` (`playwright test`, untouched `tests/demo.spec.ts`) → **`3/3 passed`** (`21.0s`, zero browser console errors)
- **Integration Unit / Contract / Connection / Parity (`vitest`)**:
  - `integration-tests/contract.spec.ts` → **`5/5 passed`** (OpenAPI path checks, `DomainEventType` enum parity vs `event-envelope.json`, Golden fixture mapping)
  - `integration-tests/connection.spec.ts` → **`2/2 passed`** (duplicate/OOO `seq` ordering, malformed JSON & unknown event tolerance, `resync_required`)
  - `integration-tests/parity.spec.ts` (live backend) → **`1/1 passed`** (`0.79/92`, `0.13/37`, `50.8/42.2/53.0`, flooded `49.2` & `1.6m` margin)
- **Live Full-Stack Playwright E2E (`npx playwright test -c integration-tests/playwright.live.config.ts`)**:
  - **`10/10 passed`** in `44.6s` with Playwright managing live `uvicorn` (`:8000`) + Vite (`:5173`):
    1. Golden 7-step demo flow → `92/100`, `42.2m` → `Accepted ✅` → flooded `49.2m` → `Diverted to Hospital C` (`0` pageErrors).
    2. Handshake `Accept` preserves readiness `92/100`; `Cath Lab` confirm/contradict toggles readiness dynamically.
    3. Silence timeout → `Unconfirmed ⚠️`, alerts dispatcher, Hospital B stays selectable & Explain renders.
    4. `Second emergency arrives` triggers real backend `409 Conflict`, surfaces `[data-testid="hold-conflict-banner"]` with `Switch →` & `Dispatcher override`.
    5. Chaos click (`Hindmata flooded`) updates ranking, `49.2m` ETA, `cause_id` badge (`N× ...`), flood KPI, and `/analytics`.
    6. Two isolated browser contexts (`/hospital` & `/command`, preventing `BroadcastChannel`) sync `Accepted ✅` through backend WebSocket without refresh.
    7. `/analytics` cross-filter (`stroke` + `monsoon`) updates KPIs/grid and shows/clears `Active filters:` chips.
    8. `/benchmark` (1,000 cases) matches direct `POST /v1/benchmark/run` Mean (`Seed: 202604`) and renders adverse losing config (`-15 min`, `0.2`) honestly (`Honest finding: AURA ... did not win`).
    9. `/track/demo-01` fires `0` `/auth/demo-login` requests and leaks `0` medical/PII strings (`cardiac`, `stemi`, `cath`, `+91`, etc.); `/command` & `/hospital` expose zero phone/patient names.
    10. `/chaos` deterministic replay twice on seed `202604` → `Replay matched ✅`.
  - Plus Crew offline PWA verification (Phase 8 & final): IndexedDB outbox queues `POST /v1/crew/sync` requests (`⏳ queued`) and reconciles cleanly (`✅ synced`) on reconnect.

### Failure Drills Summary (`run-drills.mjs` + Unit Fault Tests)
- **Kill backend mid-session**: Connection badge transitions `🟡 Live (degraded)` → `🔄 Reconnecting` → `🧪 Local simulation` (`FALLBACK_SIM`) in **`12,382 ms`** total wall time (~4.4s transport detect + 8.0s `demoFallbackWindowMs`); demo continues seamlessly with `0` page errors or blank frames.
- **Restart backend after fallback**: Badge remains `🧪 Local simulation` (zero unwanted auto-switch mid-run); clicking badge **Reconnect to live backend** restores `🟡 Live (degraded)` from fresh `/v1/sim/state`.
- **Network drop (`offline` event)**: Immediately sets `📴 Offline`; returning `online` transitions safely to `🧪 Local simulation` waiting for manual reconnect.
- **DB-down degraded backend (`DB_SIMULATED_DOWN`)**: Backend reports `degraded: true` (`db_down_in_memory_mode`) and continues handling critical crew path (`POST /v1/crew/confirm` → `200 OK`).
- **WS `since_seq` & forced `resync_required`**: Verified snapshot recovery (`wsResyncTriggered: true`) and out-of-order / duplicate / malformed JSON resilience (`connection.spec.ts`).

---

## 4. Measured Performance & Bundle Size (Section 9E)

Measured on: **13th Gen Intel Core i3-1305U (5 cores / 6 logical processors) · 7.7 GB RAM · Intel UHD Graphics (`0x0000A7A9`) · Windows NT 10.0.26200 (x64) · Node `v24.18.0` · Python `3.11.9` · HeadlessChrome `160.0.8195.19`**.

| Metric | Measurement Conditions | Measured Result | Notes |
| :--- | :--- | :--- | :--- |
| **Frame Rate (GPU / ANGLE D3D11)** | `/command` (`1440×900`) · Heavy Rain (`65 mm/h`) + 3D MapLibre tilted city + flood zones + live WS chaos cascades | **`30.1 FPS` avg** (`33.2 ms` mean frame, `p95 = 83.3 ms`, `121` frames over `4,017 ms`) | On integrated i3-1305U under dev-server load, `LivingBackground.tsx`'s `< 40 FPS` adaptive throttler cleanly steps rain particles down (max `349.9 ms` during tile+cascade frame) without UI freeze. |
| **Frame Rate (CPU SwiftShader WebGL)** | Headless default software rasterizer under same Heavy Rain + 3D Map + live cascades | **`7.6 FPS` avg** (`131.72 ms` mean frame, `p95 = 266.6 ms`) | Reflects CPU WebGL emulation overhead cleanly avoided when ANGLE D3D11 / hardware GPU is enabled. |
| **Event-to-Paint Round-Trip Latency** | `click("Hindmata flooded")` → HTTP POST → backend engine/WS → Zustand reducer → DOM `49.2m` painted (4 trials each) | **Mean `313.7 ms`** (range `216.1–409.0 ms`) in baseline run; **Mean `430.3 ms`** (range `341.5–511.2 ms`) with Heavy Rain D3D11 | Well below the 1-second cascade budget (Section 2 Rule 11). |
| **Production Bundle Delta** (`main` `f6fcc28` → `integration/backend`, `npm run build`) | Total `dist/assets/*.js` | **`+82,239 B` (`+80.3 KiB`, +2.75%) raw**<br>**`+24,468 B` (`+23.9 KiB`, +2.62%) gzip** | Baseline JS: `2,986,705 B` (`935,012 B` gz) → Current JS: `3,068,944 B` (`959,480 B` gz). Entry chunk `index-*.js`: `277,430 B` → `345,425 B` (`+19.6 KiB` gz). CSS: `+481 B` raw (`+63 B` gz). |

---

## 5. Known Gaps & What Remains Simulated

- **Simulated hospital & telemetry data**: All bed/specialist/equipment availability, claims, hospital handshake replies, ambulance GPS movement, traffic multipliers by hour, rainfall penalties, and Monte Carlo benchmark cohorts are simulated to AURA's documented schema (`SIM` / `ASSUMPTION` tags enforced across UI and `/v1/trust/provenance`). Only OpenStreetMap geometry and BMC chronic flood spots carry `REAL` provenance (with approximate coordinates documented in `backend/docs/`).
- **Routing fallback in local dev**: Unless the optional `osrm` Docker profile is running, backend routing serves bundled Mumbai corridor routes and flags `degraded: true` (`bundled_routes` rung) cleanly surfaced by `🟡 Live (degraded)`.
- **Performance on entry hardware**: Sustained `60 FPS` was not reached under simultaneous Heavy Rain + 3D WebGL MapLibre + Vite dev mode on integrated Intel UHD i3-1305U (`30.1 FPS`); adaptive particle downscaling keeps UI controls responsive.
- **Deferred Phase 11 (Stretch)**: Time Machine scrubber (`GET /v1/timemachine/state`) and Counterfactual nearest-hospital fork button (`POST /v1/timemachine/fork`) exist on the backend but remain unwired in UI pending explicit post-Phase 10 approval per Section 12.
