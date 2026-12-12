# Singularity 2.0 PPT Template Fields (Exact Word-Budgeted Copy Sheet)

> Word limits strictly respected per template table. All operational metrics labeled `SIM`; unverified business/team fields marked `NOT AVAILABLE — TO BE PROVIDED BY THE TEAM`.

---

## Slide 1 — Team Details

| Field | Status | Value |
|---|---|---|
| **Team Name** | `NOT AVAILABLE — TO BE PROVIDED BY THE TEAM` | `[TEAM TO FILL]` |
| **College Name** | `VERIFIED` (rendered in `src/features/about/AboutPage.tsx` & footer; confirm official spelling) | `K.C. College of Engineering & Management Studies & Research` |
| **Member 1 (Name + Gender)** | `NOT AVAILABLE — TO BE PROVIDED BY THE TEAM` | `[TEAM TO FILL]` |
| **Member 2 (Name + Gender)** | `NOT AVAILABLE — TO BE PROVIDED BY THE TEAM` | `[TEAM TO FILL]` |
| **Member 3 (Name + Gender)** | `NOT AVAILABLE — TO BE PROVIDED BY THE TEAM` | `[TEAM TO FILL]` |
| **Member 4 (Name + Gender)** | `NOT AVAILABLE — TO BE PROVIDED BY THE TEAM` | `[TEAM TO FILL]` |

---

## Slide 2 — Problem & Solution

- **Idea Title** *(Limit: 12 words | Count: 9 words | `[VERIFIED]`)*:
  AURA: Trust-Aware Golden-Hour Ambulance Routing & Pre-Alert Engine (`Trust Before Transport.`)

- **Problem — What is the problem?** *(Limit: 40 words | Count: 34 words | `[VERIFIED]` / `[FROM REPO DOCS]`)*:
  Emergency ambulances often route to the nearest hospital by distance without knowing whether required specialists, cath labs, CT scanners, ventilators, or blood are ready at arrival, causing secondary transfers and delays during Mumbai monsoon floods.

- **Problem — Who faces it and how widespread?** *(Limit: 30 words | Count: 28 words | `[FROM REPO DOCS]`)*:
  Mumbai emergency crews, MEMS 108 (~1,076 ambulances statewide), ~4,500–5,000 private/NGO ambulances, hospitals, and critical patients facing ~39 min emergency travel, ~74 min transfers, and ~498 flood spots.

- **Problem — Why current solutions fall short?** *(Limit: 30 words | Count: 29 words | `[FROM REPO DOCS]`)*:
  Distance-based maps ignore hospital treatment readiness and monsoon delays; BMC's bed dashboard (Apr 2026) tracks general/ICU/NICU beds only, omitting specialists, equipment, pre-alerts, ETA uncertainty, and private hospitals.

- **Solution — What are we building?** *(Limit: 40 words | Count: 37 words | `[VERIFIED]`)*:
  A multi-role decision-support platform unifying Crew App, Dispatcher Command Center, Hospital Console, and Family Link, routing patients by expected time to treatment under data uncertainty, reserving temporary soft-holds, pre-alerting backups, and auditing events cleanly.

- **Solution — How does it solve the problem?** *(Limit: 30 words | Count: 29 words | `[VERIFIED]`)*:
  AURA decays confidence with confirmation age, ranks capable hospitals by `E[T]`, enforces 10-minute conflict-checked bed soft-holds, maintains Twin-Lock failover backups, and sends condition-specific pre-alerts with tiered privacy disclosure.

- **Solution — What makes it unique?** *(Limit: 30 words | Count: 29 words | `[VERIFIED]`)*:
  To our knowledge, combines readiness confidence decay, uncertainty-aware `E[T]` routing, conflict-safe soft-holds, Point-of-No-Return backup failover, structured offline-first handshakes, and a deterministic `SimBus`/backend SHA-256 chain.

---

## Slide 3 — Technology & Architecture

| Field | Concise Verified Entry *(Short lines | `[VERIFIED]`)* |
|---|---|
| **Frontend** | React 18.3.1, TypeScript 5.6.3, Vite 5.4.11, Zustand 5.0, Tailwind CSS 3.4, MapLibre GL 4.7.1, PMTiles 4.5, ECharts 6.1, Framer Motion 11.11, GSAP 3.15, i18next (EN/HI/MR), VitePWA |
| **Backend** | Python 3.11.9, FastAPI 0.168.0, Uvicorn 0.56.0, Pydantic 2.14.4, WebSockets 14.2 + SSE fallback, Mulberry32 deterministic engine, SHA-256 event chain, Shapely 2.2.0 |
| **Database** | SQLite + aiosqlite 0.22.1 + SQLAlchemy 2.1.10 + Alembic 1.20.1 (`backend/data/aura.db` default); optional PostgreSQL 16 + PostGIS & Redis profiles via Docker Compose |
| **AI / ML** | No trained ML/DL model used (deliberately excluded due to zero live labelled Mumbai corpus); uses transparent deterministic formulas (`c = r·exp(-age/τ)`, `P_ready`, `E[T]`) |
| **APIs & Tools** | REST OpenAPI (63 ops), WebSocket `/ws`, SSE `/sse`; Chained Routing (optional OSRM -> bundled Mumbai corridors -> great-circle fallback); OpenFreeMap / bundled `.pmtiles`; Vitest, Pytest, Playwright |
| **Hosting** | Runs locally (`npm run dev:all`, FastAPI `:8000` + Vite `:5173` / `:4173`); Docker Compose profiles included in `backend/`; not publicly deployed (`Live URL: NOT AVAILABLE`) |

- **System Architecture / Workflow** *(Limit: 40 words | Count: 39 words | `[VERIFIED]`)*:
  React roles send REST commands via Vite proxy; FastAPI evaluates deterministic Decimal formulas, checks SQLite soft-holds, hashes events into SHA-256 chains, and streams updates over WebSocket to UI stores, automatically falling back cleanly to browser `SimBus` if offline.

---

## Slide 4 — Impact, Feasibility & Viability

- **Impact — Beneficiaries** *(Limit: 30 words | Count: 28 words | `[VERIFIED]`)*:
  MEMS 108 and private/NGO ambulance crews, dispatchers across public and private hospital networks, emergency department teams receiving pre-alerts, critical Mumbai patients, and families tracking ambulance destination/ETA safely.

- **Impact — Social / Environmental / Economic Impact** *(Limit: 30 words | Count: 29 words | `[VERIFIED]` / `[FROM REPO DOCS]`)*:
  Targets fewer secondary transfers and faster readiness-matched arrival (simulation results); reduces wasted monsoon detours and congested backtracking across Mumbai corridors while preserving crew clinical authority and patient privacy.

- **Impact — Measurable Outcome** *(Short | `[VERIFIED]` / `[SIM]`)*:
  Golden cardiac scenario (`seed=202604`, `SIM`): `42.2 min` vs `50.8 min` nearest-first (`-8.6 min`); after Hindmata flood: `49.2 min`, PNR `1.6 min`. 1,000-case cohort (`seed=202604`, `SIM`): `41.3 min` mean AURA vs `54.3 min` Nearest (`-13.0 min`), `75` vs `175` bed conflicts.

- **Feasibility — MVP Scope & Readiness** *(Limit: 30 words | Count: 29 words | `[VERIFIED]`)*:
  Working end-to-end prototype built: 11 routes, 4 role workspaces, 63 API endpoints, 38 events, offline Crew PWA + IndexedDB outbox, 1,000-case benchmark (`1.22s`), local `SimBus` fallback, green core QA verification.

- **Feasibility — Technical Risks & Mitigation** *(Limit: 30 words | Count: 29 words | `[VERIFIED]`)*:
  Mitigated backend/network outages via in-browser `SimBus` fallback and IndexedDB sync, missing OSRM via bundled corridor fallback, database loss via in-memory mode, and hospital silence via explicit `UNCONFIRMED` timeouts.

- **Feasibility — Data / Resources Needed** *(Limit: 20 words | Count: 19 words | `[VERIFIED]`)*:
  Uses real OSM hospital/road snapshots, BMC hospital/flood lists (`approximate`), plus simulated schema-documented capacity/ETA/replies; needs ABDM/HFR hospital feed integration for deployment.

- **Viability — Users & Payers** *(Limit: 25 words | Count: 21 words | `[NOT AVAILABLE]` business plan + `[FROM REPO DOCS]` target operators)*:
  Built for public EMS (MEMS 108), private/trust hospitals, and private ambulances; commercial pricing, partnerships, and procurement payers: `NOT AVAILABLE — TEAM`.

- **Viability — Scalability** *(Limit: 25 words | Count: 22 words | `[VERIFIED]` + honest `S2-05` caveat)*:
  YAML `CityPackConfig` swaps congestion curves and protocols (`mumbai.yaml`, `pune_demo.yaml` GeoJSON caveat) plus optional PostgreSQL/PostGIS and Redis Docker profiles for multi-worker scale.

- **Viability — Cost & Sustainability Model** *(Limit: 25 words | Count: 22 words | `[VERIFIED]` + `[NOT AVAILABLE]`)*:
  Uses zero paid map/routing keys (open-source stack, OpenFreeMap, offline PMTiles, local SQLite). Commercial hosting budget & revenue model: `NOT AVAILABLE — TEAM`.

---

## Slide 5 — Screenshots, Links & References

- **Screenshots** *(Saved in `qa/ppt/screenshots/`, `1920×1080` PNG, dark theme, English | `[VERIFIED]`)*:
  1. `01_command_center_flood_pnr_explain.png` — Command Center (`/command`): 3D Mumbai map + heavy rain flood cascade (`49.2m`), PNR `Dadar TT Flyover (1.6m)`, B→A→C ranking, Explain math.
  2. `02_hospital_console_accept_vs_resource.png` — Hospital Console (`/hospital`): `Accept` handshake separated from resource confirmations, 0/1 Cath Lab Soft-Hold grid, Tiered Privacy (`~15m/~5m/Door`), Audit Log.
  3. `03_benchmark_1000_cases_simulation.png` — Benchmark Lab (`/benchmark`): Seed `202604` 1,000-case policy comparison (`41.3m` vs `54.3m`, `SIM`), `0/30/70%` feed coverage stress, flagship ablation chart.

- **Links** *(`[VERIFIED]`)*:
  - **GitHub Repository:** `https://github.com/Parshva-J-Shah/AURA.git` (`VERIFIED` via `git remote -v`; working branch `fix/qa-s0-s1-blockers`)
  - **Live Demo URL:** `NOT AVAILABLE` (runs locally via `npm run dev:all`)
  - **Pitch / Demo Video:** `NOT AVAILABLE` (raw Playwright test WebM recordings exist in `qa/evidence/W-run-01/video/` only)

- **Top 3 Verified References (from `src/data/literature.ts` | `[FROM REPO DOCS]`):**
  1. Hsieh, M.-J. et al. (2016) — Taipei stroke prenotification study (`13 min` vs `19 min` median door-to-CT time).
  2. IIT Bombay-affiliated Maharashtra EMS Study, *Scientific Reports* (2023) — Nov 2022 MEMS dataset (`38,823` records; ~`39 min` emergency / ~`74 min` inter-facility transfer mean time).
  3. TomTom Traffic Index (2025) & BMC Chronic Waterlogging Reporting via *Free Press Journal* (~`17.6 km/h` Mumbai rush-hour speed; ~`498` flood spots up from `453`).
