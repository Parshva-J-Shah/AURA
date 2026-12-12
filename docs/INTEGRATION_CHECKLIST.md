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
- [ ] **Phase 10**: Playwright E2E live suite, FPS/latency/bundle measurements, `docs/INTEGRATION.md`, `docs/INTEGRATION_REPORT.md`, final `git diff --stat` audit

## Section 13 Acceptance Criteria (Evidence-Backed)
- [ ] `npm run dev:all` starts frontend and backend; `sim` mode works identically as before.
- [ ] In `live` mode Golden numbers match spec & `sim` mode (`0.79/0.92`, `0.13/0.37`, `50.8 / 42.2 / 53.0`, then `49.2` and `1.6 min`).
- [ ] Connection badge always reports honest mode (live, degraded, reconnecting, local simulation, offline).
- [ ] Killing backend mid-demo never crashes/blanks UI; bounded fallback to local sim; no auto-switch back to live.
- [ ] Accept changes only responsiveness; readiness changes only from resource confirmations; silence becomes "Unconfirmed".
- [ ] Soft-hold conflict UI renders on real `409` with backend alternatives.
- [ ] One chaos event updates every affected view together, grouped by `cause_id`.
- [ ] Hospital and Command windows update each other through the backend.
- [ ] Cross-filtering works across grid, KPIs, and charts with backend `active_filters`.
- [ ] Benchmark results come from backend with seed & assumptions; losing setting shown honestly.
- [ ] Crew App works offline, queues commands, and syncs on reconnect.
- [ ] Family page and DOM scans show no medical data, names, or phones.
- [ ] Replay with same seed gives identical chain hash and displays "Replay matched"; audit chip shows verification result.
- [ ] Existing frontend visuals, animations, layout, and baseline tests unchanged; `git diff --stat` matches Scope Rule.
- [ ] FPS, latency, and bundle-size numbers measured and recorded.
