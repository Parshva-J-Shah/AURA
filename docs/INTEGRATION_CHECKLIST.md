# AURA Frontend ↔ Backend Integration Checklist

## Phase Checkpoints (Section 12)
- [x] **Phase 1**: Branch `integration/backend`, `.env.example`, `vite.config.ts` proxy, `package.json` `dev:all`/`dev:backend`, baseline `sim` check (`npm test` 4/4, `npm run test:e2e` 3/3, `/api/ready` 200 OK, `/ws` pong OK)
- [x] **Phase 2**: Generated OpenAPI types (`src/integration/api/schema.d.ts`), Zod guards, mappers, contract tests (`contract.spec.ts` 5/5 passed, `tsc --noEmit` 0 errors)
- [x] **Phase 3**: `ConnectionManager`, `WebSocketBus`, `<ConnectionBadge />`, auto-fallback & manual reconnect (`connection.spec.ts` 2/2 passed; popover contrast verified; cross-window live handshake completes in Phase 5)
- [x] **Phase 4**: Read models (hospitals, cases, ambulances, weather, sim state, Explain panel, 3D map) + Golden parity test (`sim` vs `live`: `parity.spec.ts` passed, `8/8` integration tests, `4/4` golden tests, `tsc` clean)
- [x] **Phase 5**: Mutating commands, soft-hold 409 conflict UI, cross-window updates, audit entries + small additive `backend/` enhancements (40 backend tests/ruff/mypy green; cross-window live Accept & 409 banner verified)
- [x] **Phase 6**: Weather sync, Chaos cascades (`cause_id` grouping), Sim controls (`speed`, `hour`, `pause`), Scenarios & Replay hash check (`Replay matched ✅`, chain tip `b830ee35...`)
- [x] **Phase 7**: Analytics (`/v1/kpis`, charts `#1`–`#18`, cross-filter grid), Benchmark Lab, Trust page live data (`filterText: true`, `honestLossVisible: true`, `Audit chain ✅ verified (1154 events)`, 0 page errors)
- [x] **Phase 8**: Crew PWA bundle (`/v1/crew/bundle`), IndexedDB offline outbox + `/v1/crew/sync`, Family `/track/:token` DOM redaction checks (`queued: true`, `synced: true`, `loginCalledOnFamily: false`, `forbiddenMedicalLeaked: false`)
- [x] **Phase 9**: Failure drills (`run-drills.mjs` 0 pageErrors: kill backend → `RECONNECTING` → `FALLBACK_SIM` at 12,382 ms; restart does not auto-switch; manual reconnect → `🟡 Live (degraded)`; network drop → `📴 Offline`; forced `ws_resync_required` snapshot rebuild; `DB_SIMULATED_DOWN` `degraded: true` + `POST /v1/crew/confirm` 200 OK; cold-load `healthCheckTimeoutMs` bumped 2500→4500 ms)
- [x] **Phase 10**: Playwright E2E live suite (`live-suite.spec.ts` 10/10 passed against real backend), baseline `tests/demo.spec.ts` 3/3 passed with backend stopped, FPS/latency/bundle measurements recorded, `docs/INTEGRATION.md` & `docs/INTEGRATION_REPORT.md` completed, `git diff --stat` audited

## Section 13 Acceptance Criteria (Evidence-Backed)
- [x] `npm run dev:all` starts frontend and backend; `sim` mode works identically as before (`npm test` 4/4 + `tests/demo.spec.ts` 3/3 with `consoleErrors: []`).
- [x] In `live` mode Golden numbers match spec & `sim` mode (`parity.spec.ts` 1/1 + E2E Test 1: `0.79/92`, `0.13/37`, `50.8 / 42.2 / 53.0`, flood `49.2` and `1.6 min`).
- [x] Connection badge always reports honest mode (`🟢 Live backend` / `🟡 Live (degraded)` / `🔄 Reconnecting` / `🧪 Local simulation` / `📴 Offline` verified in E2E & `run-drills.mjs`).
- [x] Killing backend mid-demo never crashes/blanks UI; bounded fallback to `FALLBACK_SIM` at `12,382 ms`; no auto-switch back to live (`run-drills.mjs`).
- [x] Accept changes only responsiveness (`Accepted ✅` keeps `92/100`); readiness changes only from resource confirmations; silence becomes `Unconfirmed ⚠️` (E2E Tests 2 & 3).
- [x] Soft-hold conflict UI renders on real `409` with backend `next_best` alternatives & Dispatcher override (`HoldConflictBanner`, E2E Test 4).
- [x] One chaos event updates every affected view together, grouped by `cause_id` (E2E Test 5, mean cascade-to-paint `313.7–430.3 ms`).
- [x] Hospital and Command windows update each other through the backend in isolated browser contexts (E2E Test 6).
- [x] Cross-filtering works across grid, KPIs, and charts with backend `active_filters` chips (E2E Test 7).
- [x] Benchmark results come from backend with seed & assumptions; losing setting (`-15m` / `0.2`) shown honestly (`Honest finding`, E2E Test 8).
- [x] Crew App works offline, queues IndexedDB commands, and syncs cleanly on reconnect (`POST /v1/crew/sync`, Phase 8 check).
- [x] Family page `/track/demo-01` and DOM scans show zero medical/PII strings and make zero `/auth/demo-login` requests (E2E Test 9).
- [x] Replay with same seed gives identical chain hash (`Replay matched ✅`) and Trust audit chip shows live verification (`Audit chain ✅ verified`, E2E Test 10 & Phase 7).
- [x] Existing frontend visuals, animations, layout, and baseline tests unchanged; `git diff --stat` matches Scope Rule.
- [x] FPS (`30.1 FPS` D3D11 / `7.6 FPS` SwiftShader), latency (`313.7–430.3 ms`), and bundle-size (`+80.3 KiB` raw / `+23.9 KiB` gzip) measured and recorded in [docs/INTEGRATION_REPORT.md](file:///c:/Users/Admin/Desktop/AURA/docs/INTEGRATION_REPORT.md).
