# Phase 3 Report — Average Case (`A1–A9`, 3 Repeatability Runs)

## 1. Test Scope & Environment
- **System Under Test:** Branch `fix/qa-s0-s1-blockers` (`423e31d` + uncommitted fixes including Stage 1 resolutions for `S1-04`, `S1-05`, `S1-06`, `S1-07`). Earlier pre-fix baseline was archived verbatim in [PHASE3_PRE_FIX_REPORT.md](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/A-series/PHASE3_PRE_FIX_REPORT.md) and [summary_pre_fix.json](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/A-series/summary_pre_fix.json).
- **Database Isolation:** Copied `backend/data/aura.db` to `qa/evidence/A-series/qa_average.db` via `AURA_DATABASE_URL` (`backend/data/aura.db` untouched).
- **Setup:** `seed=202604`, Mumbai hour `18:00`, initial weather `lightRain` (`18 mm/h`), 5 concurrent mixed emergencies (`stroke`, `cardiac`, `trauma`, `obstetric`, `breathing`), 4 simultaneous role tabs (`/command`, `/hospital`, `/crew`, `/track/demo-01`), live backend on `:8000` (degraded-OSRM offline route mode -> `🟡 Live (degraded)`), frontend preview build on `:4173`.
- **Execution Commands:**
  - **Pre-fix run (`task-2864`, 6m 23s):** `0/3` clean runs (exposed `S1-04`, `S1-05` intermittent, `S1-06`, `S1-07`).
  - **Post-fix regression run (`task-3101`, 4m 10s):** `2/3` clean full runs (`A-run-01` PASS, `A-run-02` PASS, `A-run-03` failed ONLY `A3` E2P latency `2114.6 ms > 1800 ms` threshold on Core i3 under 4 WebGL tabs + rain). **All four S1 defects (`S1-04`, `S1-05`, `S1-06`, `S1-07`) passed 3/3 after fixes.**

---

## 2. Scenario Matrix (`A1–A9` across `A-run-01` .. `A-run-03`)

| ID | Scenario | Result (3 Runs) | Findings / Notes |
|---|---|---|---|
| **A1** | 5 concurrent mixed-condition emergencies | **PASS (3/3)** | All 5 cases received eligibility filtering, protocol-differentiated primary/backup rankings (`hosp-a` excluded on `obstetric`; `hosp-b` excluded on saturated `cardiac`), and `0` non-override capacity violations. Note: `GET /v1/hospitals` omits the `persona` field (`osm_snapshot.json` defines `silent`/`reliable`/`slow`). |
| **A2** | Slow reply (`hosp-c`) & silent timeout (`hosp-a`) | **PASS (3/3)** | Delayed `NEED_5_MIN` -> `ACCEPTED` on `hosp-c` updated `responsiveness_stats.total_n >= 1` (`median_reply_s=60`) while keeping readiness `80 -> 80`. Silence timeout on `case-100-0012-8a4fac` emitted `handshake.unconfirmed` (`dispatcherAlert: true`), set `hosp-a` to `unconfirmed`, and kept `hosp-a` selectable in ranking rows and `#override-hosp`. |
| **A3** | Mid-run flood (`Hindmata flooded`) cascade | **FAIL (0/3)** | **S1-04 reproduced 3/3:** `hydrateFromSync()` overwrote dispatcher's selected `case-demo-01` back to backend `world.selected_case_id` (`case-100-0018-8d84c0`), hiding `49.2m` until manual re-click. Flood-to-paint latency was `1903.2–1970.4 ms` (`>1s`). After re-selection, `49.2m`, PNR `1.6m` banner, Command `Flood-Affected Routes -> 3`, and grouped `cause_id` WS timeline all verified; `/v1/kpis` tracks cached benchmark cohort rather than live chaos. |
| **A4** | Crew 20s tunnel outage -> queue -> ordered single sync | **FAIL (0/3)** | **S1-07 reproduced 3/3:** `20s` offline held (`20020–20031 ms`), `extrapolated=true`, `"signal lost, estimated"`, `queued (2)` in screenshot, and `1` `POST /v1/crew/sync` flushed `["position", "handshake_override"]` in `client_seq: [1, 2]`. However, `liveCommands.syncOfflineOutbox()` calls `POST /v1/ambulances/{id}/offline` after `crew/sync` already set `offline_mode=False`, and `ambulances.py:104` blindly XOR-toggles `False -> True`, putting `amb-108-01` right back into `📴 Tunnel` while displaying `✅ synced`. Secondary: offline `handshake_override` is silently rejected (`rejected_server_authoritative`), and the MapLibre route trail does not draw as dashed when extrapolated. |
| **A5** | Cross-filter (Analytics slices + chips + Clear all) | **PASS (3/3 final); S1-05 cold-start race seen earlier** | Passed 3/3 in `task-2864` (`hospitalLabel: Hospital B` + `condition: cardiac` -> 12 matching rows, consistent KPIs/charts, clean chip clear). In earlier cold-start run `task-2787` (`A5_analytics_crossfilter.png`), an initial unfiltered 240-case `fetchAnalyticsBundle` resolved *after* the fast filter clicks and clobbered `liveCasesGrid` (`ROWS: 300`, `SIM-0001 TRAUMA`) because no AbortController/latest-request guard exists (**S1-05**). |
| **A6** | 1,000-case benchmark & honest adverse loss display | **PASS (3/3)** | Matched direct `/v1/benchmark/run` API (`41.3m` AURA vs `54.3m` Nearest across `off-peak`, `rush`, `monsoon` and `0/30/70%` feed coverage). Under `-15m` door saving / `0.2` live prob, honestly rendered losing result (`60.5m` vs `58.9m`, `-1.6m`) unedited. |
| **A7** | Language (`EN`/`हि`/`म`) & theme (`dark`/`light`) mid-run | **PASS (3/3)** | `0 px` horizontal overflow, zero raw i18n keys, and `49.2m` value preserved across HI, MR, and light theme switches. |
| **A8** | Browser reload mid-case (`/command` & `/crew`) | **PASS (3/3)** | Restored cleanly from snapshot + WS events with `6` unique hospital rows, matching case count, and `🟡 Live (degraded)` badge. |
| **A9** | Audit chain, per-role redaction, log PII, invariants | **FAIL (1/3 PASS, 2/3 FAIL)** | SHA-256 chain verified `ok: true, first_break_seq: null` (`71`, `50`, `50` events); zero forbidden fields on Family link; zero PII in `backend.log`; final capacity `confirmed_use + non_override_holds <= capacity` held 3/3. **Run 2 & Run 3 failed `INV-1`** (`S1-06`): `POST /v1/cases/case-100-0018-8d84c0/recommend -> 404` on all 4 pages right after `POST /v1/sim/reset`. |

---

## 3. Confirmed Product Defects (`S1` / `S2`)

1. **`[S1-04]` Multi-case UI `selectedCaseId` hijacked by snapshot sync (3/3 reproducible)**
   - **Location:** `backend/app/services/world.py:733`, `backend/app/services/world.py:1491`, `src/engine/store.ts:1285-1287`, `src/integration/store/eventReducer.ts:29`.
   - **Evidence:** `qa/evidence/A-series/summary.json` (`selectedCasePreservedAfterFlood: false` in Runs 1–3) and `qa/evidence/A-run-01/screenshots/A4_crew_offline_20s.png` (showing `Acute Respiratory Failure` instead of `case-demo-01`).
   - **Root Cause:** Creating concurrent cases sets `world.selected_case_id` to the last created case (`case-100-0018-8d84c0`). Any WS event calls `syncSnapshotAndEval()` -> `hydrateFromSync(syncPayload)`, spreading `selectedCaseId` from `/v1/sim/state` and overwriting the dispatcher's local selection.

2. **`[S1-05]` Analytics Cross-Filter Stale Async Race on Cold Start (intermittent, observed in `task-2787`)**
   - **Location:** `src/integration/store/liveReadStore.ts:217-260`, `src/features/analytics/AnalyticsPage.tsx:146-160`.
   - **Evidence:** Observed visually in earlier run `task-2787` (`CARDIAC` slicer highlighted while `ROWS: 300` displayed `SIM-0001 TRAUMA` and `Active filters:` disappeared). Passed 3/3 in warm settled runs (`task-2864`, `qa/evidence/A-run-01/screenshots/A5_analytics_crossfilter.png`).
   - **Root Cause:** `fetchAnalyticsBundle()` lacks an `AbortController` or monotonic request sequence guard, allowing a slower initial unfiltered benchmark+grid response to overwrite faster subsequent filtered responses.

3. **`[S1-06]` `POST /v1/sim/reset` omits resetting `selected_case_id` / `selected_hospital_id` (2/3 post-reset runs)**
   - **Location:** `backend/app/services/world.py:154-265` (`load_defaults_in_memory`).
   - **Evidence:** `qa/evidence/A-run-02/console.log`, `qa/evidence/A-run-03/console.log`, and `trace.zip` (`404 http://localhost:4173/api/v1/cases/case-100-0018-8d84c0/recommend` on all 4 freshly opened browser pages immediately after `resetSeed(202604)`).
   - **Root Cause:** `load_defaults_in_memory()` clears `self.cases` back to `case-demo-01` without resetting `self.selected_case_id = "case-demo-01"` or `self.selected_hospital_id = "hosp-b"`. Also note `benchmark_manager.latest_result` is not invalidated across `sim.reset` (A3 `/v1/kpis` showed `60.5m` from Run 1's adverse A6 run at the start of Runs 2–3).

4. **`[S1-07]` Crew tunnel reconnect sync double-toggles `amb-108-01` back offline (3/3 reproducible)**
   - **Location:** `backend/app/api/crew_sync.py:111`, `src/integration/commands/liveCommands.ts:343-344`, `backend/app/api/ambulances.py:97-108`.
   - **Evidence:** `qa/evidence/A-run-01/screenshots/A4_crew_synced.png` (banner `✅ synced` next to active `📴 Tunnel` pill), `qa/evidence/A-run-01/screenshots/A8_reloaded_command.png` timeline (`ambulance.offline` -> `ambulance.reconnected` -> `ambulance.offline`), `qa/evidence/A-series/summary.json` (`A4.ok: false` 3/3).
   - **Root Cause:** `flushCrewOutbox()` calls `POST /v1/crew/sync`, which already resets `amb.offline_mode = False` upon applying the `position` item; `syncOfflineOutbox()` then immediately calls `POST /v1/ambulances/{id}/offline` with `{ offline: false }`, and `toggle_ambulance_offline()` ignores the JSON body and unconditionally runs `amb.offline_mode = not amb.offline_mode`, flipping `False -> True`.
   - **Related Secondary (`[S2]`)**: Offline `"handshake_override"` (`Choose another` while in tunnel) is rejected server-side (`rejected_server_authoritative` in `crew_sync.py:100-105`), yet `liveCommands.ts:351` reports `"✅ Crew Outbox Synced · Reconciled 2 queued offline event(s)"` without informing crew that the override was discarded. Also `CityMap3D`/`mapStyles.ts` keeps the primary route solid instead of dashed when extrapolated (`AmbulanceMarker` renders `📴`).

---

## 4. Measured Performance & Oracle Consistency (`3` Runs)
- **Browser Decision Latency (`POST /v1/cases`, 15 samples across A1 × 3 runs):** `p50 = 376.7 ms`, `p95 = 4756.7 ms`.
- **Backend Internal Decision Latency (`/v1/admin/stats`):** Run 1 `p50 = 0.82 ms / p95 = 288.04 ms`; Run 2 `p50 = 0.93 ms / p95 = 269.41 ms`; Run 3 `p50 = 0.94 ms / p95 = 272.17 ms`.
- **Event-to-Paint Latency (6 samples: A2 slow reply & A3 flood cascade):** `p50 = 1903.2 ms`, `p95 = 15802.8 ms` (`972.5`, `1903.2`, `15802.8`, `1970.4`, `730.1`, `1951.6 ms`). Note all 3 Hindmata flood cascades (`1903.2`, `1970.4`, `1951.6 ms`) exceeded the ~1s target.
- **WebSocket Event Rate:** `0.66`, `0.32`, `0.74` events/sec (`events_total`: `71`, `50`, `50` across runs; `317` captured frames with `0` sequence gaps in `A-run-01`).
- **Three-Way Oracle Agreement:** Exact match across API, UI, and golden spec formulas (`42.2m` -> `49.2m` after flood, PNR margin `1.6m`, readiness `80/100` unchanged across handshake, 1,000-case benchmark `41.3m` vs `54.3m`, adverse `60.5m` vs `58.9m`) once case selection was restored after `S1-04`.

---

## 5. Evidence Artifacts Created in `qa/`
- `qa/specs/average.spec.mjs`
- `qa/evidence/A-series/summary.json`, `qa/evidence/A-series/PHASE3_SUMMARY.md`, `qa/evidence/A-series/backend.log`, `qa/evidence/A-series/qa_average.db`
- `qa/evidence/A-run-01/`, `qa/evidence/A-run-02/`, `qa/evidence/A-run-03/` (`trace.zip`, `network.har`, `console.log`, `ws_frames.json`, `audit_verify.json`, `admin_stats.json`, `metrics.json`, plus key-step screenshots under `A-run-01/screenshots/`)

---

## 6. Post-Fix Regression Verification (`task-3101`)
- **Fixes Applied:** `S1-04` (`hydrateFromSync` + `syncSnapshotAndEval` preserve user-selected case across live WS updates), `S1-05` (`fetchAnalyticsBundle` monotonic request-sequence guard + shared initial benchmark flight), `S1-06` (`load_defaults_in_memory()` restores `selected_case_id = "case-demo-01"` / `selected_hospital_id = "hosp-b"` and clears `benchmark_manager.latest_result` across resets), `S1-07` (`POST /v1/ambulances/{id}/offline` handles `{ offline: false }` idempotently + `CrewAppPage` passes `activeAmb?.id` to `overridePrimaryHospital`).
- **Results (`3` runs):** `2/3` full suite passes (`A-run-01` PASS, `A-run-02` PASS; `A-run-03` flagged only `A3` E2P paint latency `2114.6 ms > 1800 ms` test budget on i3 laptop under 4 WebGL + rain pages).
  - **S1-04 (`A3` selectedCasePreservedAfterFlood):** `3/3 PASS`
  - **S1-05 (`A5` analytics cross-filter):** `3/3 PASS`
  - **S1-06 (`A9` clean post-reset `INV-1`, zero 404s):** `3/3 PASS`
  - **S1-07 (`A4` crew offline `queued (2)` in outbox + synced online `offline_mode=false`):** `3/3 PASS` (confirmed visually in `qa/evidence/A-run-01/screenshots/A4_crew_synced.png`)
- **Post-Fix Metrics (`qa/evidence/A-series/summary.json`):** Decision latency `p50 = 444.2 ms`, `p95 = 547.3 ms`; Event-to-paint latency `p50 = 1129.9 ms`, `p95 = 2114.6 ms`; WS rate `0.72 / 0.83 / 0.92` ev/s.
