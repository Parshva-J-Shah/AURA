# AURA Integration & System QA Final Report (Phase 7)

## 1. Honest Final Verdict: Hackathon Prototype Ready (Not Production Ready)
**Verdict:** **GO FOR HACKATHON DEMO** under documented simulation disclaimers and known prototype boundaries.

AURA's core Golden-Hour clinical routing workflow, multi-role synchronization, five flagship innovations, tamper-evident SHA-256 event chain, local `SimBus` fallback, offline Crew outbox, and honest `REAL` vs `SIM` provenance UX work end to end cleanly (`Stage 3 Final Verification: 10/10 checks green, 0 console/page errors`). Zero **S0** capacity-overbooking blockers remain. However, **one S1 open-tab reset WS sequence defect (`S1-08`)** and several **S2 prototype-scope gaps** (demo-grade unverified JWT routes, unimplemented HTTP `429` limiter, missing `/v1/sim/tick` live clock background loop, `DECLINED -> ACCEPTED` handshake overwrite, `pune_demo` GeoJSON override gap, Core i3 WebGL+rain frame/transition timing under heavy load, and non-reproduced `Drill 10A` `3–5` replay mismatch) remain honestly documented below and preclude calling the prototype production-ready.

---

## 2. Phase-Wise QA Outcomes

| Phase | Scope | Execution Status | Outcome Summary & Evidence |
|---|---|---|---|
| **Phase 0–1** | Environment preflight, testability selector audit, OSRM-down/degraded expectations | **DONE** | [preflight.md](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/preflight.md). Windows 11 x64 (Core i3-1305U, 7.7 GB RAM); Playwright Chromium `1.66.0` (Firefox/WebKit absent). Confirmed `🟡 Live (degraded)` expected when local OSRM absent. |
| **Phase 2** | Best Case (`B1–B9`, 10 runs) + S0-01 independent reproduction | **DONE (pre-fix baseline)** | [PHASE2_SUMMARY.md](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/B-series/PHASE2_SUMMARY.md), [summary.json](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/B-series/summary.json). Passed `B1, B3, B4, B6, B7, B8` `10/10` (`19.2 FPS` clear); surfaced `S0-01` (`repro-s0` `9/10` + `1/10`), `S1-01`, `S1-02`, `S1-03`. Note: All 4 were later fixed cleanly and verified via `test_qa_regression_fixes.py`, integration live suite, and Stage 3 verification (`B-series` 10-run sweep itself was not re-run). |
| **Phase 3** | Average Case (`A1–A9`, 3 runs; 5 concurrent cases, 4 open role tabs) | **DONE (pre-fix + post-fix)** | [PHASE3_SUMMARY.md](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/A-series/PHASE3_SUMMARY.md), [summary.json](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/A-series/summary.json). Pre-fix `0/3` exposed `S1-04..S1-07`; post-fix `2/3` full PASS (`A-run-01`, `A-run-02` PASS; `A-run-03` exceeded E2P `1800ms` budget at `2114.6ms` under 4 WebGL+rain tabs). **`S1-04..S1-07` passed `3/3`**, audit chain `ok: true`, capacity invariant `3/3` green. |
| **Phase 4** | Headline Edge `6.1` (20x) + MUST Edges `E1–E13` (3x) | **DONE** | [PHASE4_SUMMARY.md](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/Phase4/PHASE4_SUMMARY.md), [storm_6_1_summary.json](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/Phase4/storm_6_1_summary.json), [must_edges_summary.json](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/Phase4/must_edges_summary.json). **`6.1` PASS `20/20` (`s0Failures = 0`)**. `E1–E4, E6, E8, E9–E11` **`3/3` PASS**; `E5, E7, E12, E13` **`0/3`** against strict edge assertions (`S1-08`, `S2-02`, `S2-03`, `S2-04`). |
| **Phase 5** | Worst Case (`W1–W8, W10` × 3 runs + `W3` ladder, video, trace, HAR) | **DONE** | [PHASE5_SUMMARY.md](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/Phase5/PHASE5_SUMMARY.md), [summary.json](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/Phase5/summary.json). `W2, W4, W5, W6, W7, W8, W10` **`3/3` PASS**; `W3` degradation **`PASS`** (OSRM down / up / DB down + crew `200 OK`); `W1` **`1/3` under `<1500ms`/`16s` timing** (`3/3` functional without crash/block). `0` page errors across all runs. |
| **Phase 6** | Extra Edges `E14–E20`, `perf.json`, Drills `10A/10B`, 30m `W9` soak | **PARTIAL / HALTED** | [PHASE6_SUMMARY.md](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/Phase6/PHASE6_SUMMARY.md), [perf.json](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/perf.json). `E14, E16–E20, 10B, perf.json` passed/measured; `E15` (`pune_demo`) & `Drill 10A` (`2/5` PASS, `3/5` FAIL `replayMatched: false`) preserved as **INCOMPLETE / PARTIAL**; **`W9` 30-min soak `NOT RUN`** (skipped per final directive). |
| **Final Verify** | Focused end-to-end 11-step workflow + roles + `SimBus` fallback | **DONE (`PASS`)** | [summary.json](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/Stage3/summary.json) (`task-3500`, `35.9s`, `1 passed`, `0` page/console errors). |

---

## 3. Verified Codebase & Integration Test Counts
Measured on branch `fix/qa-s0-s1-blockers` (`423e31d` + uncommitted fixes) before QA-only spec runs:
- **Backend (`backend/.venv`):** `ruff check app tests` = **`0` errors**; `mypy app` = **`Success: no issues found in 102 source files`**; `.venv\Scripts\python.exe -m pytest -q` = **`49 passed` in `20s`**.
- **Frontend:** `npm run typecheck` (`tsc --noEmit`) = **`0` errors**; `npm test` (`vitest run src`) = **`11 passed (3 files)`**; `npm run build` = **passed (`24.41s`, PWA `146 entries`, `18243.31 KiB`)**.
- **Integration Suite:** `vitest` (`contract.spec.ts` + `connection.spec.ts`) = **`11 passed (2 files)`**; `parity.spec.ts` vs live `:8000` = **`1 passed`**; `playwright.live.config.ts` = **`11 passed (56.6s)`**.
- **QA Automated Verification Summary:** `6.1` Storm (`20/20`), Phase 3 post-fix (`2/3` runs + `3/3` on `S1-04..S1-07`), Phase 4 MUST (`8/13` checks at `3/3`, `4` strict edge/policy findings), Phase 5 (`W2,W3,W4,W5,W6,W7,W8,W10` all green, `W1` `3/3` functional / `1/3` timing budget), Phase 6 (`E14,E16–E20,10B` pass; `E15` & `10A` `2/5` fail; `W9` `NOT RUN`), Focused Final Workflow (`10/10` pass).

---

## 4. Confirmed Bug Fixes Resolved During Project Workflow
- **`[S0-01]`** Eliminated in-flight hospital capacity overbooking atomicity gap in chaos/contradict/hold paths, preserved `override=True` holds cleanly (including after DB WAL restart and when `override_reason` is empty), exposed `override` in `/v1/sim/state` (`0` capacity violations across all 20 storm runs in `6.1` and across Phases 3–5).
- **`[S1-01]`** Fixed Crew arrival closure (`ARRIVED -> CLOSED` transition + conditional hold release matching SIM vs live modes; verified across `test_qa_regression_fixes.py` & `live-suite`).
- **`[S1-02]`** Fixed `parseBackendAgeLabel` in `mapBackendHospitalTwin` across checklist and non-checklist candidates (`40m`, `9m`, `"no confirmed feed · time-of-day prior only"`).
- **`[S1-03]`** Explicit `is_replay` flag on `sim.reset` clears stale `last_replay_chain_tip` cleanly on normal resets while preserving consecutive replay comparisons.
- **`[S1-04]`** `hydrateFromSync(..., { preserveSelection })` preserves active user case/hospital selection during live WebSocket snapshots (`3/3` PASS in post-fix Phase 3).
- **`[S1-05]`** Monotonic `analyticsBundleReqSeq` + shared in-flight initial benchmark promise prevent stale analytics responses from overwriting active cross-filters (`3/3` PASS in post-fix Phase 3).
- **`[S1-06]`** `WorldService.load_defaults_in_memory()` restores `selected_case_id = "case-demo-01"` / `selected_hospital_id = "hosp-b"` and clears `BenchmarkManager.latest_result` on reset/scenario load (`3/3` PASS zero post-reset 404s).
- **`[S1-07]`** Idempotent `POST /v1/ambulances/{id}/offline` (`{ offline, mode }`) + `CrewAppPage` active ambulance ID wiring keep crew online after tunnel outbox sync (`3/3` PASS in Phase 3 & Phase 5 `W5`).

---

## 5. Remaining Open Findings (`S0 = 0`, `S1 = 1`, `S2 = 6`)

| ID | Severity | Title & Exact Location | Honest Observation & Impact |
|---|---|---|---|
| **S1-08** | **S1** | `WebSocketBus` drops post-reset `seq <= lastSeq` events on already-open tabs (`src/integration/wsBus.ts:256`, `backend/app/api/sim.py:42`) | When backend resets `seq` back to `1`, other already-connected browser tabs holding `lastSeq >= 1` silently drop `sim.reset` and subsequent events until `seq` surpasses the old `lastSeq` (caused `E5` open-tab UI miss). Single-tab reset via UI button works cleanly via direct HTTP `syncSnapshotAndEval`. |
| **S2-02** | **S2** | Handshake permits `DECLINED -> ACCEPTED` overwrite (`backend/app/services/world.py:1167`, `E7`) | Readiness stays strictly isolated (`92 -> 92`), and resource contradiction lowers score (`92 -> 6`), but posting `ACCEPTED` after `DECLINED` returns HTTP `200` rather than `409`. |
| **S2-03** | **S2** | Demo JWT not enforced on mutating REST routes (`backend/app/api/cases.py:197`, `E12`) | Sending `Authorization: Bearer expired.invalid.jwt` to `POST /v1/cases/case-demo-01/override` returned HTTP `200` (`verify_demo_jwt` in `privacy/tokens.py` is not attached as a route dependency). |
| **S2-04** | **S2** | Family invalid token returns `401` (not `404`) & no HTTP `429` limiter (`backend/app/api/family.py:24`, `config.py:47`, `E13`) | Zero PII or case info leaked across `20x` enumeration; returns uniform `401` (`Settings.rate_limit_per_min=240` is unused in middleware). |
| **S2-05** | **S2** | `AURA_CITY=pune_demo` still loads Mumbai GeoJSON flood spots (`backend/app/services/world.py:195`, `E15`) | `pune_demo.yaml` swaps hourly congestion and city config, while `load_defaults_in_memory` still reads `data/flood_spots.geojson` (`Hindmata Junction`) rather than `city_pack.flood_spots`. |
| **S2-06** | **S2** | `Drill 10A` consecutive `/v1/sim/replay` returned `matched: false` on Drills 3–5 (`Phase6/summary.json`) | Drills 1–2 matched cleanly (`auditOk: true` throughout); Drills 3–5 failed `matched` after UI chaos actions without further investigation per halt directive. |
| **S2-07** | **S2** | Missing HTTP `/v1/sim/tick` / live FastAPI background clock worker & tight CPU budgets on Core i3 (`reeval_loop.py`, `Phase 3`/`5`) | `run_reevaluation_tick` is implemented and unit-tested (`pytest`) but not exposed via REST or scheduled in `main.py` lifespan (so passive GPS alone does not auto-unlock Tier 2 without calling `/disclosure` or scenario time jumps). Under heavy dual-WebGL + rain load on Core i3, some E2P/fallback timings exceed 1.8s / 1500ms (`A-run-03`: `2114.6ms`, `W1`: `10.6–36.8s` / `942–2970ms`). |

---

## 6. Measured Performance Summary ([perf.json](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/perf.json), [A-series/summary.json](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/A-series/summary.json), [Phase5/summary.json](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/Phase5/summary.json))
- **First Load (`preview` build):** Landing `/` **`287.6 ms`**, Command Center `/command` **`344.5 ms`**, Analytics `/analytics` **`524.3 ms`**.
- **Production Bundle (`dist/assets/`):** `4,479.6 KiB` raw / `2,287.0 KiB` gzip total (`122` assets); JS bundles `3,000.1 KiB` raw / **`938.0 KiB` gzip** (`28` JS chunks); PWA precache `146` entries (`18,243.31 KiB`).
- **Chromium Headless FPS (Core i3-1305U):** Clear dark `/command` (Phase 2) = **`19.2 FPS`**; Flood Alert 86 mm/h + 3D Map + live WS (Phase 6 `perf.json`) = **`10.3 FPS`** (`p95FrameMs: 283.3 ms`; software/integrated laptop Chromium rendering).
- **API Latency (Warm HTTP Localhost):** `POST /v1/cases` **`p50 = 16.47 ms` / `p95 = 21.17 ms`**; `POST /v1/cases/{id}/recommend` **`p50 = 14.94 ms` / `p95 = 19.92 ms`**; 1,000-case Python ProcessPool Benchmark = **`1,215.1 ms`** (`1.215 s`).
- **Browser Decision / Cascade E2P / WS Fanout:** Phase 3 browser `POST /v1/cases` (`15` samples across mixed runs) `p50 = 444.2 ms` / `p95 = 547.3 ms`; E2P flood/slow-reply paint `p50 = 1,129.9 ms` / `p95 = 2,114.6 ms`; Phase 5 `W6` 50-client WS fan-out `p50 = 19.03–100.76 ms` (`max = 26.24–101.25 ms`); `FALLBACK_SIM` transition = **`8,792.1 ms`** (`Drill 10B`; `10.6–36.8 s` under hostile `W1` load).

---

## 7. Known Prototype Limitations & Skipped/Incomplete Items
- **Simulated Feeds & Telemetry:** All hospital beds/specialists/equipment availability, ambulance GPS trajectories, responder replies, traffic multipliers, flood penalty weights, and benchmarks are simulated (`SIM`-tagged); NOT live Mumbai hospital/traffic feeds.
- **Routing Degraded Mode:** Public/local OSRM is not running in default demo setup; `/ready` honestly shows `🟡 Live (degraded)` (`osrm_down_bundled_routes`) using bundled Mumbai GeoJSON routes (`6` corridors) + great-circle fallback.
- **No Trained ML / Clinical Diagnosis:** Uses transparent deterministic mathematical formulas (`c = r · exp(-age/tau)`, `P_ready`, `E[T]`) rather than trained ML or clinical triage.
- **Skipped / Incomplete QA:** **`W9` 30-minute chaos soak** (`w9_soak_30m.mjs`) = **`NOT RUN`**; `phase6_extras_and_drills.spec.mjs` (`E15`, `Drill 10A` `3–5`) = **`INCOMPLETE / PARTIAL`**; Playwright Firefox/WebKit = **`NOT TESTED`** (only Chromium installed).
