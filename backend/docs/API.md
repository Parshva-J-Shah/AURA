# AURA Backend API & Event Reference

All mutating endpoints accept an optional `Idempotency-Key` header. Errors follow RFC 9457 (`application/problem+json`). Interactive OpenAPI documentation is served at `/docs` and the HTML sandbox at `/playground`.

## Endpoint Groups

- **Auth & Family**: `POST /v1/auth/demo-login`, `GET /v1/track/{token}` (destination + ETA only)
- **Hospitals & Resources**: `GET /v1/hospitals`, `GET /v1/hospitals/{id}`, `GET /v1/hospitals/{id}/twin`, `POST /v1/hospitals/{id}/resources/confirm`, `POST /v1/hospitals/{id}/resources/contradict`
- **Cases, Routing & Explain**: `POST /v1/cases`, `GET /v1/cases`, `GET /v1/cases/{id}`, `POST /v1/cases/{id}/recommend`, `GET /v1/cases/{id}/explain`, `POST /v1/cases/{id}/confirm`, `POST /v1/cases/{id}/override`, `POST /v1/cases/{id}/divert`, `POST /v1/cases/{id}/arrive`, `POST /v1/cases/{id}/cancel`, `POST /v1/cases/{id}/green-corridor`
- **Handshake & Holds**: `POST /v1/cases/{id}/handshake`, `POST /v1/cases/{id}/handshake/timeout`, `POST /v1/holds`, `DELETE /v1/holds/{id}`, `GET /v1/holds`
- **Fleet, Weather & Chaos**: `GET /v1/ambulances`, `POST /v1/ambulances/{id}/position`, `POST /v1/ambulances/{id}/offline`, `GET /v1/ambulances/{id}/route`, `GET/PUT /v1/weather`, `POST /v1/chaos/{event}`, `POST /v1/chaos/monkey`
- **Simulation & Time Machine**: `POST /v1/sim/reset`, `POST /v1/sim/speed`, `POST /v1/sim/pause`, `GET /v1/sim/state`, `GET /v1/scenarios`, `POST /v1/scenarios/{id}/load`, `GET /v1/timemachine/state`, `POST /v1/timemachine/fork`
- **Analytics & Benchmark**: `GET /v1/kpis`, `GET /v1/analytics/charts/{1..18}`, `GET /v1/analytics/cases`, `POST /v1/benchmark/run`, `GET /v1/benchmark/{id}`
- **Crew Sync & Trust**: `GET /v1/crew/bundle`, `POST /v1/crew/sync`, `GET /v1/crew/outbox`, `GET /v1/trust/provenance`, `GET/PUT /v1/trust/assumptions`, `GET /v1/trust/privacy`, `GET /v1/audit/verify`, `GET /v1/audit/cases/{id}`
- **Meta & Realtime**: `GET /health`, `GET /ready`, `GET /metrics`, `GET /v1/admin/stats`, `GET /v1/schemas/{name}.json`, `WS /ws`, `GET /sse`

## Deliberately Excluded / Roadmap (Honesty Guarantee)

- Real Hospital Information System (HIS) live feeds (published JSON Schema + `BmcBedDashboardAdapter` stub only)
- Deep-learning bed forecasting (no real Mumbai training corpus; uses transparent decay + smoothing rule)
- Predictive ambulance pre-staging
- Production OAuth2/ABDM HFR identity verification (uses demo HS256 JWTs)
