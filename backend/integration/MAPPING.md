# Frontend (`SimBus`) ↔ Backend (`/ws` + `/v1/*`) Integration Mapping

The frozen frontend (`src/`) runs independently on `SimBus` (`BroadcastChannel('aura-sim-bus-v1')`). When connecting a future build to this backend, replace `SimBus` with `WebSocketBus.reference.ts` pointing at `ws://127.0.0.1:8000/ws`.

## 1. Envelope Mapping

| Frontend `BusEvent` (`src/engine/eventBus.ts`) | Backend Frame (`/ws?format=bus`) | Notes |
| :--- | :--- | :--- |
| `{ type: 'STATE_SYNC', senderTabId, timestamp, payload: SyncableState }` | `{ type: 'STATE_SYNC', senderTabId: 'aura-backend', timestamp, payload }` | Also served on demand by `GET /v1/sim/state` -> `syncable_state`. |
| `{ type: 'ENGINE_EVENT', senderTabId, timestamp, payload }` | `{ type: 'ENGINE_EVENT', senderTabId: 'aura-backend', timestamp, payload: EventEnvelope }` | Wraps granular Section 10 events (`case.created`, `chaos.triggered`, etc.) with gapless `seq` & `cause_id`. |

## 2. Action Mapping (`useSimStore` -> REST API)

| Frontend Action (`src/engine/store.ts`) | Backend Endpoint | Method |
| :--- | :--- | :--- |
| `createEmergencyCall` | `/v1/cases` | `POST` |
| `evaluateCase` / `selectCase` | `/v1/cases/{id}/recommend`, `/v1/cases/{id}/explain` | `POST` / `GET` |
| `acceptPreAlert` / `declinePreAlert` / `needFiveMinPreAlert` | `/v1/cases/{id}/handshake` | `POST` |
| `triggerSilenceTimeout` | `/v1/cases/{id}/handshake/timeout` | `POST` |
| `confirmHospitalResource` | `/v1/hospitals/{id}/resources/confirm` or `/contradict` | `POST` |
| `submitCrewArrivalReport` | `/v1/cases/{id}/arrive` | `POST` |
| `overridePrimaryHospital` | `/v1/cases/{id}/override` | `POST` |
| `activateBackupHospital` | `/v1/cases/{id}/divert` | `POST` |
| `requestGreenCorridor` | `/v1/cases/{id}/green-corridor` | `POST` |
| `toggleCrewTunnelMode` | `/v1/ambulances/{id}/offline` | `POST` |
| `syncOfflineQueue` | `/v1/crew/sync` | `POST` |
| `setWeatherMode` / rainfall | `/v1/weather` | `PUT` |
| `triggerChaos` | `/v1/chaos/{event_name}` | `POST` |
| `resetScenario` | `/v1/sim/reset?seed=...` | `POST` |
| `runSeededBenchmark` | `/v1/benchmark/run` | `POST` |

## 3. Known Naming / Enum Adaptations

- **Resources**: Backend accepts both frontend camelCase (`cathLab`, `strokeTeam`, `OT`, `ICU`, `CCU`) and snake_case (`cath_lab`, `icu_bed`, `ccu_bed`, `stroke_team`).
- **Weather**: Backend accepts `overcast` (frontend) and `lightRain` (prompt) interchangeably.
- **Confidence Bands**: Native API uses `0.70 / 0.40`; frontend `twin.ts` uses `0.60 / 0.25`.
- **Intermediate Rounding**: Backend strictly follows Section 6 (`Decimal(..., ROUND_HALF_UP)` on `c` before `p_ready`). All 50 parity test cases choose the identical hospital with `max_algorithmic_delta_min <= 0.1` min (`2` cases show `0.2` min due solely to intermediate `c` rounding).
