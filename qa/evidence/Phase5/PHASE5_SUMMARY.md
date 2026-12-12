# Phase 5 Report — Worst Case (`W1–W8, W10`) Audit Summary

## 1. Test Scope & Environment
- **System Under Test:** Branch `fix/qa-s0-s1-blockers` (`423e31d` + Stage 1 fixes `S1-04..S1-07`, application code frozen during QA).
- **Database Isolation:** Copied `backend/data/aura.db` to `qa/evidence/Phase5/qa_phase5_worst.db` via `AURA_DATABASE_URL`.
- **Execution Command:** `npx playwright test -c qa/playwright.qa.config.ts qa/specs/phase5_worst.spec.mjs --reporter=list` (`task-3393`, `7m 16s`, exit code `0`).
- **Evidence Artifacts:**
  - [summary.json](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/Phase5/summary.json)
  - [W4_conflict_and_divert.png](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/W-run-01/screenshots/W4_conflict_and_divert.png)
  - [W1_fallback_sim.png](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/W-run-01/screenshots/W1_fallback_sim.png)
  - [W10_no_webgl_2d.png](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/Phase5/screenshots/W10_no_webgl_2d.png)
  - Full traces, HAR logs, WS frames, video (`.webm`), and `metrics.json` in `qa/evidence/W-run-01` .. `W-run-03`.

---

## 2. Worst-Case Results Matrix

| ID | Worst-Case Scenario | Result | Observed Evidence & Measured Details |
|---|---|---|---|
| **W1** | Kill backend mid-demo -> `RECONNECTING` -> `FALLBACK_SIM` -> Crew `Go Now` unblocked | **PARTIAL / TIMING OVER-BUDGET (1/3 strictly under thresholds; 3/3 functional)** | Never crashed/blanked (`pageErrors: 0`), Crew `Go` never blocked (`En Route` transitioned cleanly in all 3 runs). Measured `toFallbackSimMs`: `10.64s`, `36.78s` (exceeded 16s threshold due to WebSocket heartbeat miss wait when kill did not immediately RST + CPU contention under Flood Alert), `14.39s`. Measured `crewGoFeedbackMs`: `2174.7ms`, `2970.3ms`, `942.1ms`. |
| **W2** | Backend restarted -> no auto-switch back -> manual Reconnect syncs cleanly | **PASS (3/3)** | Stayed on `🧪 Local simulation` across 3s wait (`stayedFallbackWithoutClick: true` in 3/3), restored live WS/state cleanly on clicking Reconnect. |
| **W3** | Degradation ladder (OSRM down, OSRM up, DB unreachable) | **PASS** | `/ready` reported: `osrm_down_bundled_routes` (`degraded: true`), `full` (`degraded: false` with mock OSRM `:15055`), and `db_down_in_memory_mode` (`degraded: true` with `Z:/nonexistent_aura_dir_99/bad.db`) while `POST /v1/cases/case-demo-01/confirm` still returned **HTTP `200`**. |
| **W4** | Second emergency 409 conflict banner + Hospital B cath unavailable -> Twin-Lock divert to C | **PASS (3/3)** | Conflict banner rendered (`Slot conflict: hosp-b has 0 free cathLab slots remaining` + `Switch -> Hospital C`), and `Hospital B cath lab unavailable` diverted cleanly to `Hospital C`. |
| **W5** | Full-route Crew offline under Slow 3G -> queue -> reconnect single sync | **PASS (3/3)** | Displayed `signal lost, estimated`, queued Crew actions offline, and synced back online (`✅ synced`, `amb-108-01.offline_mode: false`). |
| **W6** | 50 simultaneous WS clients + 40-event burst + critical Handshake `Accept` delivery | **PASS (3/3)** | Delivered `50/50` clients across all 3 runs (`fanoutP50Ms`: **`33.18ms`**, **`100.76ms`**, **`19.03ms`**; `fanoutMaxMs`: `64.58ms`, `101.25ms`, `26.24ms`; zero dropped `Accepted ✅` handshake). |
| **W7** | 5s 100% network packet loss during flood chaos -> recovery & Reconnect sync | **PASS (3/3)** | Recovered cleanly after packet drop was lifted, manual Reconnect resynced `49.2m` in 3/3 runs. |
| **W8** | HTTP `500` & `429` fault injection on `/override` | **PASS (3/3)** | UI surfaced friendly failure toasts without crash (`pageErrors: 0`) and sent `Idempotency-Key` header on every retry (`sawIdemHeader: true`). |
| **W10** | `--disable-webgl` + `prefers-reduced-motion: reduce` | **PASS (3/3)** | Rendered `2D SVG fallback active (WebGL or tiles unavailable)` cleanly without auto-orbit or `pageErrors` (`3/3`). |
| **W9** | 30-minute literal wall-clock Chaos Soak | **Pending Phase 6** | Scheduled next via `qa/specs/w9_soak_30m.mjs` (`1,800,000 ms` literal wall-clock timer). |
