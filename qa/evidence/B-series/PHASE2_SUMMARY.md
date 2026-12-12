# Phase 2 — Best Case (B1–B9, 10 Runs) Audit Evidence Summary

- **Command**: `npx playwright test -c qa/playwright.qa.config.ts qa/specs/best.spec.mjs` (`vite preview` `:4173`, `colorScheme: 'dark'`, clear weather, `seed=202604`)
- **Duration**: `3m 44s` (all 10 iterations + isolated untraced `B9` FPS check completed cleanly)
- **Summary File**: `qa/evidence/B-series/summary.json`

## Per-Check Pass Matrix (10 Runs)
| ID | Description | Pass Rate | Notes |
| :--- | :--- | :---: | :--- |
| **B1** | Golden Ranking (`B → A → C`), Readiness (`92 / 37 / 80`), E[T] (`42.2 / 50.8 / 53.0`), Valid `🟡 Live (degraded)` Badge, Soft-hold | **10/10 PASS** | Three-Way Oracle UI == API == Spec (`0` diffs). |
| **B2** | ExplainPanel (`Operational ranking score, not a clinical probability.`, `High (79%)`, `Low (13%)`, `42.2`, `50.8`) | **0/10 (S1-02)** | Math & probability disclaimers pass `10/10`, **but S1-02 confirmed `10/10`**: Hospital A & C display contradictory `15m ago` vs `40m`/`9m` data ages (`caseMapper.ts:97`). |
| **B3** | Cross-window Hospital `Accept` -> Command updates without reload, Readiness stays `92` | **10/10 PASS** | Latency `326.6–3,730.4 ms` (cold run `3.73s`, warm `326–1085 ms`). |
| **B4** | Resource confirmation (`cathLab`) toggles Unavailable -> Confirmed Ready (`0 min ago`, readiness `92 -> 96`) | **10/10 PASS** | Scoped `cathBtn` selector resolved `B-run-09` script race cleanly. |
| **B5** | Crew `Go Now`, En Route movement, Arrival OK closes case & releases holds | **0/10 (S1-01)** | Crew `Go` tap-to-paint `40.9–255.0 ms` (<300 ms); soft-holds release (`activeHoldsLeft=0` in `10/10`), **but S1-01 confirmed `10/10`**: `case-demo-01` stops at `ARRIVED` and never reaches `CLOSED` (`liveCommands.ts:190` hardcodes `close_case: false`). |
| **B6** | Tiered Disclosure (`disclosure.unlocked` events & UI unlock) | **10/10 PASS** | `2` disclosure events (`tier 2`, `tier 3`) verified in audit trail per run. |
| **B7** | Family Tracking `/track/demo-01` (destination + Estimated arrival, zero auth/medical/PII) | **10/10 PASS** | `0` `/auth/demo-login` requests; `0` leaked medical/PII terms. |
| **B8** | Deterministic Replay hash match (`Replay matched ✅ · b830ee35...`) | **10/10 PASS** | Identical SHA-256 chain tip verified across all 10 runs (see S0/S1 concurrency finding below triggered during `B8` replay!). |
| **B9** | First load, tap latency, isolated untraced FPS (`preview`, dark mode, clear) | Measured | First load `746.2–1,067.2 ms`; untraced `preview` clear-weather dark FPS = **`19.2 FPS`** (`58` frames, `52.01 ms` avg frame interval on Playwright headless Chromium). |
| **Global Invariants** | Section 7 Invariants across runs 1–10 | **7/10 PASS (`3/10 FAIL` INV-4)** | Runs `5`, `6`, `10` caught real concurrency/ordering defects during `B8` replay: **S0-01** (`hosp-b.cathLab used=1 + holds=1 > cap=1` window inside `chaos.py:139-149` before `release_holds_for_case` runs) + **S1-03** (`POST /v1/sim/reset` fails to clear `last_replay_chain_tip`). |

---

## Independent S0-01 Reproduction & Determination (`qa/specs/repro-s0.spec.mjs`)
**Evidence**: `qa/evidence/S0-01-repro/metrics.json` & `qa/evidence/S0-01-repro/backend.log`
- **Experiment A (WS-Reactive Read on `POST /v1/chaos/hospital_b_cath_unavailable`, zero Replay)**: Reproduced **`hosp-b.cathLab cap=1, used=1, activeHoldsCount=1, totalCommitted=2 > 1`** in **`9/10`** trials upon receiving `resource.contradicted` / `hospital.twin_updated` (`eventsCount=4`, `holdIds=["hold-case-demo-01-hosp-b-cathLab"]`), settling back to `used=1, activeHoldsCount=0` after `case.diverted` (`eventsCount=8`).
- **Experiment B (Strictly Serialized `POST /v1/sim/replay?seed=202604`)**: Post-replay settled capacity was overbooked in **`0/10`** trials (`used=1, activeHoldsCount=0`), while **`9/10`** resets leaked `last_replay_chain_tip` (`r1.matched === true` immediately on first click after `POST /v1/sim/reset`), confirming **S1-03**.
- **Experiment C (Concurrent `GET /v1/sim/state` Burst During Single `hospital_b_cath_unavailable`)**: Reproduced **`totalCommitted=2 > cap=1`** in **`1/10`** trials (`trial 4`: `8/8` concurrent polls saw `overbooked: true` at `eventsCount=4`).
- **Determination**: **S0-01 is a genuine in-flight backend invariant violation** (atomicity gap between `chaos.py:139` setting `confirmed_use=cap` + `await emit(...)` yields and `chaos.py:149` calling `release_holds_for_case`), surfaced in `best.spec.mjs` 3/10 times due to the **S1-03** reset leak allowing verification to overlap an active replay.
- **Confirmed Retained Findings**: **S0-01** (genuine in-flight backend atomicity violation), **S1-01** (Crew arrival stops at `ARRIVED`), **S1-02** (conflicting card `dataAgeMin` `15m` vs `40m`/`9m`), and **S1-03** (`sim/reset` fails to clear `last_replay_chain_tip`).
