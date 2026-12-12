# Phase 4 Report — Headline Edge Case 6.1 (20x) & MUST Edges (`E1–E13`, 3 Runs)

## 1. Test Scope & Environment
- **System Under Test:** Branch `fix/qa-s0-s1-blockers` (`423e31d` + preserved second-pass fixes + Stage 1 fixes `S1-04..S1-07`). Application code was NOT modified during QA.
- **Database Isolation:** Copied `backend/data/aura.db` to `qa/evidence/Phase4/qa_phase4_storm.db` and `qa/evidence/Phase4/qa_phase4_edges.db` via `AURA_DATABASE_URL`.
- **Execution Command:** `npx playwright test -c qa/playwright.qa.config.ts qa/specs/phase4_edges.spec.mjs --reporter=list` (`task-3279`, 3m 8s).
- **Evidence Artifacts:**
  - [storm_6_1_summary.json](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/Phase4/storm_6_1_summary.json)
  - [must_edges_summary.json](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/Phase4/must_edges_summary.json)
  - [storm_6_1_command.png](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/Phase4/screenshots/storm_6_1_command.png)

---

## 2. Headline Edge Case `6.1` — "The Perfect Storm Race" (`20` Staggered Runs)
- **Result:** **PASS (`20/20` runs, `s0Failures = 0`)**
- **Setup:** Released `case-demo-01`'s baseline `hosp-b.cathLab` hold (`capacity=1, confirmedUse=0`) to leave exactly `1` last free slot; kept `/command` & `/hospital` open across storm + backend `kill()` + WAL SQLite restart (`runs 1, 10, 20`); fired concurrent `POST /v1/holds` (`case-storm-A`, duplicate idempotent retry `case-storm-A`, `case-storm-B`) + `POST /v1/cases/case-demo-01/handshake` (`ACCEPTED`) across staggered kill offsets (`18–160 ms`).
- **Observed Results:**
  - **Run 1 (`killDelay=24 ms`):** Mid-flight process kill returned `[0, 0, 0]`; after SQLite WAL restart: `activeCathBHolds = 1` (`<= 1`), `capViolations = []`, `auditOk = true`, `gaplessSeq = true`, `dualWindowConverged = true`.
  - **Runs 2–20 (`killDelay=18–160 ms`):** Winner + idempotent retry returned `[200, 200]`, loser returned `[409]` with `next_best` alternatives (`twoHundreds = 1, fourOhNines = 1`, identical `hold.id` across retries), `activeCathBHolds = 1` (`<= 1`), `capViolations = []`, `auditOk = true`, `first_break_seq = null`, `gaplessSeq = true`, and `dualWindowConverged = true` on all sampled multi-window runs.

---

## 3. MUST Edge Cases (`E1–E13`, 3 Deterministic Runs Each)

| ID | Edge Case | Verdict (3 Runs) | Observed Evidence & Notes |
|---|---|---|---|
| **E1** | Rounding knife-edge (`0.365 -> 0.37`, `50.75 -> 50.8`) | **PASS (3/3)** | `p_ready: 0.37`, `readiness_score: 37`, `expected_time_min: 50.8` across API & UI. |
| **E2** | Confidence bands (`high` / `medium` / `low`) & decay | **PASS (3/3)** | Verified via scenario `sim_time_min` jumps (`ghatkopar-golden`: `0.79 high`, `silent-hospital`: `0.67 medium`, `feed-outage`: `0.31 low`). Note: FastAPI exposes no `POST /v1/sim/tick` route over HTTP. |
| **E3** | Tiered disclosure advance & non-downgrade | **PASS (3/3 explicit); GAP (passive GPS)** | `POST /v1/cases/case-demo-01/disclosure` (`{tier: 2}`) emitted `disclosure.unlocked` and `{tier: 1}` did not downgrade. Note: passive `POST /v1/ambulances/{id}/position` at `progress=0.88` stayed Tier `1` because `run_reevaluation_tick` is not scheduled as a background task in `main.py`. |
| **E4** | Zero eligible hospitals escalation | **PASS (3/3)** | `eligibleCount: 0`, UI rendered escalation fallback (`Hospital B` + `"Override / choose another hospital"`), `0` page errors. |
| **E5** | Single eligible hospital (`backup: null`) | **FAIL (0/3 open-tab UI); API PASS** | Backend returned `primary: "hosp-b"`, `backup: null`. Existing open `/command` tab missed `Dadar E5` (`uiHasDadarE5: false`) due to **[S1-08]** below. |
| **E6** | All hospitals silent -> `UNCONFIRMED` | **PASS (3/3)** | All handshakes `UNCONFIRMED`, `rankedCount >= 3`, crew not blocked. |
| **E7** | Handshake isolation vs post-`DECLINED` `ACCEPTED` | **FAIL (0/3 strict transition)** | Readiness score isolated (`92 -> 92` on `DECLINED`; drops `92 -> 6` on resource contradiction). However, `POST /v1/cases/case-demo-01/handshake` with `ACCEPTED` after `DECLINED` returned **`200`** (`world.py:1167` lacks transition guard) -> **[S2-02]**. |
| **E8** | Hold release vs concurrent acquire race | **PASS (3/3 HTTP release race)** | Concurrent `DELETE /v1/holds/{id}` + `POST /v1/holds` yielded `capViolE8: []`. Passive TTL auto-expiry over HTTP N/A (`httpTickEndpointAvailable: false`; unit-tested in pytest). |
| **E9** | PNR passed (`progress=0.92`) during chaos | **PASS (3/3)** | Chaos returned `200` and case diverted to `Hospital C`. |
| **E10** | Unknown/malformed WS frames | **PASS (3/3)** | `pageErrors: 0`. |
| **E11** | Concurrent chaos + create + reset | **PASS (3/3)** | Clean reset to `case-demo-01`, `postResetCaseCount: 1`, `auditVerified: true`. |
| **E12** | Dual tabs sync + invalid/expired JWT | **FAIL (0/3 JWT rejection); Sync PASS (3/3)** | Fresh dual `/command` tabs both reflected `49.2m` after flood (`dualTabsSynced: true`). However, `POST /v1/cases/case-demo-01/override` accepted `Authorization: Bearer expired.invalid.jwt` with HTTP **`200`** -> **[S2-03]**. |
| **E13** | Family link `20x` brute enumeration | **FAIL (0/3 literal 404/429); Zero PII leak** | All 20 requests returned uniform `401` (`actualStatus: 401`, `allGenericUnauthorized401: true`, `infoLeak: false`, `rateLimited429Seen: false` because `rate_limit_per_min=240` is unused in `middleware.py`) -> **[S2-04]**. |

---

## 4. New Findings Discovered in Phase 4 (Reported Honestly; App Frozen During QA)

1. **`[S1-08]` `WebSocketBus` drops `sim.reset` (`seq = 1`) and post-reset events on already-open tabs**
   - **Location:** `src/integration/wsBus.ts:256` & `backend/app/api/sim.py:42,198`.
   - **Mechanism:** `POST /v1/sim/reset` and `POST /v1/scenarios/{id}/load` call `event_store.reset_store()`, resetting `seq` back to `1`. Any already-connected browser tab holds `this.lastSeq >= 1`, so `if (env.seq <= this.lastSeq) return;` silently drops `sim.reset` (`seq=1`) and every subsequent event until `seq > previous lastSeq`. (Single-tab manual resets bypass this only because `liveCommands.resetScenario` explicitly triggers an HTTP snapshot sync; background/cross-tab resets trigger stale UI.)
   - **Proposed Minimal Fix (Diff Sketch for Phase 7):** Exempt `sim.reset` (`env.type === 'sim.reset' && env.payload?.is_replay !== undefined` or allow `sim.reset` unconditionally) in `WebSocketBus.handleRawFrame` to reset `this.lastSeq = env.seq`, clear `this.oooBuffer`, and dispatch immediately rather than dropping on `env.seq <= this.lastSeq`.

2. **`[S2-02]` Backend permits `DECLINED -> ACCEPTED` handshake overwrite (`E7`)**
   - **Location:** `backend/app/services/world.py:1167`.
   - **Details:** `handle_handshake()` overwrites `hs.state` directly without rejecting `ACCEPTED` after terminal `DECLINED` (`HTTP 200` observed in `3/3` runs).

3. **`[S2-03]` Mutating REST endpoints do not enforce demo JWT verification (`E12`)**
   - **Location:** `backend/app/api/cases.py:197` (`override_case_hospital` and sibling endpoints).
   - **Details:** `verify_demo_jwt` in `app/privacy/tokens.py` is unused by route dependencies; `POST /v1/cases/case-demo-01/override` accepted `Authorization: Bearer expired.invalid.jwt` with `HTTP 200`.

4. **`[S2-04]` Family enumeration returns HTTP `401` (not `404`) and HTTP rate-limiter middleware is unimplemented (`E13`)**
   - **Location:** `backend/app/api/family.py:24`, `backend/app/api/middleware.py` (`Settings.rate_limit_per_min`).
   - **Details:** Zero PII or case existence leaks (`infoLeak: false`), uniform `401` across all 20 requests, and `429` never triggers (`rate_limit_per_min` config setting unused).
