# AURA Frontend ↔ Backend Integration Guide

This document explains how the React + TypeScript frontend at the repository root connects to the Python + FastAPI backend in `backend/` while preserving full offline/local simulation fallback (`SimBus`).

---

## 1. Architecture Overview

```text
React Pages / Components
  └── BusProvider (starts ConnectionManager, tracks route -> demo role)
        ├── ConnectionManager (state machine + health probe + WS lifecycle)
        │     ├── LIVE / DEGRADED ──▶ WebSocketBus (/ws?format=bus&since_seq=N)
        │     │                        + auraClient REST (/api/v1/*)
        │     │                        + eventReducer (seq dedupe, OOO buffer, rAF batch)
        │     └── FALLBACK_SIM / SIM ─▶ Existing in-browser engine + BroadcastChannel
        └── Shared Stores
              ├── useSimStore (normalized world snapshot, hydrated in LIVE mode)
              └── useLiveReadStore (backend Explain trace, analytics, KPIs, 409 conflicts)
```

- **Anti-corruption layer (`src/integration/mappers/`)**: Translates backend snake_case REST/WS shapes, `Enum` variants (`overcast`/`lightRain`, `cath_lab`/`cathLab`), provenance flags (`real`/`simulated`/`assumption`/`derived`), and `reason_code` keys into existing frontend TypeScript types without altering component visuals or local formulas.
- **Single source of truth in LIVE mode**: When `useConnectionStore.getState().isLiveBackend` is `true`, mutating store actions in [store.ts](file:///c:/Users/Admin/Desktop/AURA/src/engine/store.ts) dispatch REST commands through `liveCommands` rather than mutating local scores. Client state updates solely from backend snapshots and validated WebSocket events (`seq`-ordered and idempotent). Local `BroadcastChannel` sync is disabled in `LIVE` mode so multi-window sync flows exclusively through the backend.
- **Role isolation & privacy**: Operator views (`/command`, `/crew`, `/hospital`, judge pages) obtain short-lived demo JWTs via `POST /v1/auth/demo-login` cached in `sessionStorage` (`aura-demo-jwt:<role>`). Family routes (`/track/:token`) never call `/v1/auth/demo-login` and read strictly destination + ETA from `GET /v1/track/{token}`.

---

## 2. Environment Variables & Bus Modes

Configured in `.env.example` (no secrets or hard-coded hostnames in source):

| Variable | Values | Default | Description |
| :--- | :--- | :--- | :--- |
| `VITE_BACKEND_MODE` | `auto \| live \| sim` | `auto` | `auto` probes `/api/ready` and uses `WebSocketBus` if reachable or `FALLBACK_SIM` otherwise; `live` requires the backend (shows unreachable dialog with opt-in local fallback button); `sim` runs strictly in-browser. |
| `VITE_API_BASE_URL` | Path or URL | `/api` | HTTP base URL (proxied by Vite dev server to `http://127.0.0.1:8000`). |
| `VITE_WS_URL` | Path or WS URL | `/ws` | WebSocket path (proxied by Vite dev server to `ws://127.0.0.1:8000/ws`). |
| `VITE_OSRM_BASE_URL` | URL | `https://router.project-osrm.org` | Optional public OSRM route lookup used by the frontend map fallback. |
| `VITE_DEFAULT_MAP_QUALITY` | `high \| medium \| low` | `high` | Initial 3D MapLibre terrain/buildings quality preset. |

---

## 3. Running Locally (`npm run dev:all`)

### Prerequisites
- Node.js 24+ (or 20+) with `npm install` completed at the repository root.
- Python 3.11/3.12 virtualenv set up inside `backend/.venv` with backend dependencies installed.

### Commands
- **Run both Frontend + Backend together** (recommended for live demo):
  ```bash
  npm run dev:all
  ```
  Starts Vite on `http://localhost:5173` (proxying `/api/*` → `http://127.0.0.1:8000/*` and `/ws` → `ws://127.0.0.1:8000/ws`) alongside FastAPI/Uvicorn on port `8000`.
- **Run Frontend only (automatic fallback to `Local simulation`)**:
  ```bash
  npm run dev
  ```
- **Run Backend only**:
  ```bash
  npm run dev:backend
  ```
- **Force strictly in-browser simulation (`SimBus`)**:
  ```bash
  VITE_BACKEND_MODE=sim npm run dev
  ```

---

## 4. Regenerating OpenAPI TypeScript Types

Whenever backend REST schemas (`backend/data/schemas/openapi.json`) change:

1. Export updated OpenAPI JSON from `backend/` (`python -m scripts.export_schemas` or backend Makefile target).
2. Run at repository root:
   ```bash
   npm run gen:api-types
   ```
   This runs `openapi-typescript backend/data/schemas/openapi.json -o src/integration/api/schema.d.ts`.
3. Verify schema + Zod guard alignment:
   ```bash
   npm run typecheck
   npx vitest run integration-tests/contract.spec.ts integration-tests/connection.spec.ts
   ```

---

## 5. Fallback, Reconnect & Offline Outbox Behaviour

The top-bar status pill ([ConnectionBadge.tsx](file:///c:/Users/Admin/Desktop/AURA/src/components/ui/ConnectionBadge.tsx)) displays the true runtime mode at all times:

| Badge | Store State | Meaning |
| :--- | :--- | :--- |
| `🟢 Live backend` | `LIVE` | Backend engine + `WebSocketBus` connected cleanly (`degraded: false`). |
| `🟡 Live (degraded)` | `DEGRADED` | Backend connected cleanly using offline bundled routes or in-memory DB (`degraded: true`, e.g., local OSRM service not running). |
| `🔄 Reconnecting` | `RECONNECTING` | WebSocket dropped or missed 2 heartbeats; bounded 8-second window (`demoFallbackWindowMs: 8000`) retrying with `since_seq`. |
| `🧪 Local simulation` | `FALLBACK_SIM` | Running in-browser engine (`SimBus`). In `auto` mode after fallback, AURA **never auto-switches back to live mid-run**; click the badge's **Reconnect to live backend** button when ready to re-sync from a fresh snapshot. |
| `📴 Offline` | `OFFLINE` | Browser `navigator.onLine === false` (tunnel / network drop). Crew commands queue into persistent IndexedDB (`aura-crew-outbox-v1`) and flush via `POST /v1/crew/sync` on reconnect. |

- **Silence vs. Noise on `/api/ready`**: When running `npm run dev` without the backend, the Vite dev proxy catches `ECONNREFUSED` on `/api/ready` and returns `{ "ready": false, "degraded": true, "degradation_rung": "backend_unreachable" }` so `auto` mode falls back immediately without logging spurious HTTP 500 errors in devtools.

---

## 6. Verification Commands

- **Frontend baseline (`sim` mode, backend stopped)**:
  ```bash
  npm run typecheck
  npm test
  npm run test:e2e
  ```
- **Contract, WebSocket resilience & Golden parity (`parity.spec.ts` requires backend on port 8000)**:
  ```bash
  npx vitest run integration-tests/contract.spec.ts integration-tests/connection.spec.ts
  npx vitest run integration-tests/parity.spec.ts
  ```
- **Full-stack Playwright E2E suite (starts both Uvicorn `8000` and Vite `5173`)**:
  ```bash
  npx playwright test -c integration-tests/playwright.live.config.ts --reporter=list
  ```
- **Backend checks (inside `backend/`)**:
  ```bash
  .venv/Scripts/python.exe -m pytest
  .venv/Scripts/python.exe -m ruff check
  .venv/Scripts/python.exe -m mypy app
  ```

---

## 7. Troubleshooting

- **Cold-boot `FALLBACK_SIM` on first page load**: First-time Vite ESM optimization takes ~2–3s while `/api/ready` resolves; `healthCheckTimeoutMs` is tuned to `4500 ms` in [config.ts](file:///c:/Users/Admin/Desktop/AURA/src/integration/config.ts) to avoid premature timeout. If still in `Local simulation` after warm-up, click the status badge and press **Reconnect to live backend**.
- **`401` after restarting backend mid-session**: Clear `sessionStorage` (`aura-demo-jwt:*`) or hard-refresh if the backend signing secret rotated across restarts (static dev secret avoids this cleanly).
- **`vite.config.js` / `vite.config.d.ts` left after `npm run build`**: `tsc -b` compiles `vite.config.ts` alongside `tsconfig.node.json`; remove generated `.js`/`.d.ts` artifacts at repo root if they shadow Vite ESM config edits.

---

## 8. Suggested Addition for Root `README.md`

*(Left out of root `README.md` per Scope Rule — paste if desired)*:

```markdown
### Running with the Python Decision Backend

To connect the UI to the live FastAPI decision engine and WebSocket event bus (`AURA/backend`):

1. Ensure the backend Python virtual environment exists inside `backend/.venv`.
2. Copy `.env.example` to `.env` (`VITE_BACKEND_MODE=auto` by default).
3. Run `npm run dev:all` to launch both Vite (`localhost:5173`) and FastAPI (`127.0.0.1:8000`). If the backend is unavailable, AURA automatically runs in honest `Local simulation` mode — see [docs/INTEGRATION.md](docs/INTEGRATION.md).
```
