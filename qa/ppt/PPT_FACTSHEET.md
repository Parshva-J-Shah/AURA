# AURA — Complete Verified PPT Fact Sheet (Singularity 2.0 Hackathon · PS-01)

> **Source Discipline & Labels Applied Throughout:**
> - `[VERIFIED]` = Directly observed in source code, package lock/manifests, running local app, API outputs, or QA test reports on branch `fix/qa-s0-s1-blockers` (`423e31d` + Stage 1/second-pass fixes).
> - `[FROM REPO DOCS]` = Stated in repository documentation (`src/data/literature.ts`, `backend/docs/`, `docs/`) without independent external clinical audit.
> - `[SIM]` = Simulated operational data, formula output, or synthetic benchmark result.
> - `[NOT AVAILABLE]` = Not implemented, not deployed, or team-owned information absent from code.
> - **Wording Locks Enforced:** Readiness is a heuristic operational ranking index (never "% probability of survival"); privacy is *designed to align with India's DPDP Act, 2023* (never "DPDP compliant"); AURA is *decision support only* (human/crew judgement remains final); never claims "lives saved".

---

## SLIDE 1 — TEAM DETAILS (`[NOT AVAILABLE]` for private member info)

- **Team Name:** `NOT AVAILABLE — TO BE PROVIDED BY THE TEAM`
- **College Name:** `K.C. College of Engineering & Management Studies & Research` (`[VERIFIED]` in [AboutPage.tsx](file:///c:/Users/Admin/Desktop/AURA/src/features/about/AboutPage.tsx#L23) and global app footer — team should confirm final submission wording)
- **Team Members (4) + Gender:** `NOT AVAILABLE — TO BE PROVIDED BY THE TEAM`

---

## SLIDE 2 — PROBLEM & SOLUTION

### 1. Product Identity (`[VERIFIED]`)
- **Product Name:** AURA (`PS-01 · Mumbai Edition`)
- **Tagline (Hero & Footer):** **Trust Before Transport.**
- **Core Pitch:** Existing routing assumes hospitals publish accurate live availability. Mumbai does not. AURA routes under uncertainty: estimating which hospital can actually treat the specific patient upon arrival, quantifying data confidence, pre-alerting teams early, holding slots safely, and maintaining a failover backup.

### 2. Problem Evidence Cited in Prototype (`[FROM REPO DOCS]` — [src/data/literature.ts](file:///c:/Users/Admin/Desktop/AURA/src/data/literature.ts))
- ~**498** chronic waterlogging spots in Mumbai, up ~10% from **453** prior year (BMC data via *Free Press Journal*; verify before use).
- **BMC Real-Time Dashboard (Apr 2026):** Reported under testing for general/ICU/NICU beds only; excludes specialists, equipment, ETA uncertainty, pre-alerts, and private hospitals.
- **Fleet Fragmentation:** ~**1,076** state MEMS 108 ambulances + estimated **4,500–5,000** private/trust/NGO ambulances in Maharashtra lacking shared readiness telemetry.
- **Travel Burden:** IIT Bombay-affiliated study (*Scientific Reports*, 2023; 38,823 MEMS records): mean scene-to-hospital time ~**39 min** (emergency calls) and ~**74 min** (inter-facility transfers).
- **Traffic Speed:** TomTom Traffic Index (2025): Mumbai rush-hour average **17.6 km/h** (~32 min morning / ~35 min evening per 10 km).
- **Pre-Alert Impact in Literature:** Hsieh et al. (2016) Taipei stroke study: median door-to-CT **13 min** with prenotification vs **19 min** without.

### 3. Working User Roles & Actual UI Routes (`[VERIFIED]`)

| Role | Actual UI Route | Verified End-to-End Capabilities (`Stage 3 Verification + Code`) |
|---|---|---|
| **Dispatcher (108 / Private Command)** | `/command` ([CommandCenterPage.tsx](file:///c:/Users/Admin/Desktop/AURA/src/features/command/CommandCenterPage.tsx)) | Create emergency calls (modal), monitor KPI strip, inspect 3D Mumbai corridor map + rain/flood overlays, inspect B->A->C `E[T]` rankings & Explain math panel, inspect PNR warnings, request advisory Green Corridor, trigger Chaos cascades, resolve 409 soft-hold conflicts, switch city hour, assign/override hospitals cleanly. |
| **Ambulance Crew (Phone-first / PWA)** | `/crew` ([CrewAppPage.tsx](file:///c:/Users/Admin/Desktop/AURA/src/features/crew/CrewAppPage.tsx)) | View primary + backup routes inside desktop phone frame or mobile, 1-tap `Go Now`, explicit `Choose another` override (never blocked), arrival confirmation (`Arrived: Ready OK` / resource contradicted), Tunnel Offline mode (`Offline`), IndexedDB `aura-crew-outbox-v1` offline queueing, single-batch reconnect sync (`POST /v1/crew/sync`), offline cached bundle (`/v1/crew/bundle`). |
| **Hospital Emergency Team** | `/hospital` ([HospitalConsolePage.tsx](file:///c:/Users/Admin/Desktop/AURA/src/features/hospital/HospitalConsolePage.tsx)) | Receive incoming pre-alerts, reply separately with `Accept` / `Need 5 min` / `Decline (reason)` (responsiveness only — never alters readiness score), simulate timeout -> `Unconfirmed ⚠️`, toggle individual resources (`Cath Lab`, `CT Scanner`, `ICU Bed`, `CCU Bed`, `Emergency OT`, `Ventilator`), inspect Soft-Hold Bed Grid, view Tiered Privacy Disclosure cards & SHA-256 Audit Log. |
| **Patient Family** | `/track/:token` ([FamilyTrackPage.tsx](file:///c:/Users/Admin/Desktop/AURA/src/features/family/FamilyTrackPage.tsx)) | Calm link displaying destination hospital, area, progress bar, ETA range (`eta_range_min`), QR code, and `Estimated arrival` notice ONLY. Zero medical condition/vitals/patient-name/phone fields and zero `/v1/auth/demo-login` requests (`verified` in DOM scan). |
| **Judges / Analysts / System Ops** | `/`, `/analytics`, `/chaos`, `/benchmark`, `/trust`, `/impact`, `/about` | Interactive narrative Landing (`/`), Excel-style 18-chart Analytics BI with cross-filters (`/analytics`), interactive Chaos cascade lab & Replay (`/chaos`), 1,000-case Web Worker / Python ProcessPool benchmark (`/benchmark`), Real vs Simulated Provenance & live Audit verification (`/trust`). Key `J` opens Judge role/control panel; `Ctrl/Cmd+K` command palette. |

### 4. The Five Flagship Innovations & Actual Implementation Status (`[VERIFIED]`)
1. **Readiness Twin (Confidence Decay):** `[VERIFIED End-to-End]` Each hospital carries an operational `0–100` heuristic score + separate freshness confidence `c = r · exp(-age / τ)` + human age label (`last confirmed Xm ago`). Verified across golden (`c=0.79 High`), silent (`c=0.67 Medium`), and feed-outage (`c=0.31 Low`, Hosp A `c=0.13 Low`) scenarios.
2. **Expected-Delay Router (`E[T]`):** `[VERIFIED End-to-End]` Filters clinical eligibility first across 5 protocols (`cardiac`, `stroke`, `trauma`, `obstetric`, `breathing`), then ranks by lowest `E[T] = ETA_mid + (1 - P_ready) * D + W` using `Decimal ROUND_HALF_UP` in Python (`p_ready` 2dp, `E[T]` 1dp). Golden scenario proves `Hospital B` (`26m` ETA, `92/100` -> `42.2m E[T]`) beats nearer `Hospital A` (`15m` ETA, `37/100` -> `50.8m E[T]`).
3. **Soft-Hold Mesh (Atomic Capacity Guard):** `[VERIFIED End-to-End]` Places time-limited (`~10 min`) holds on bottleneck slots (`cathLab`, `ICU`, etc.) with per-hospital asyncio locks, `Idempotency-Key` dedupe, HTTP `409 HOLD_SLOT_CONFLICT` + `next_best` alternatives banner, and `Dispatcher override`. Passed `20/20` concurrent storm race runs (`s0Failures = 0`).
4. **Twin-Lock Failover + Point of No Return (PNR):** `[VERIFIED End-to-End]` Maintains a backup hospital alongside primary (`UNCONFIRMED_BACKUP` alert if unconfirmed), flags `Dadar TT Flyover` when margin shrinks below `3.0 min` (e.g., `1.6 min` post-Hindmata flood), and executes instant divert cascades to Hospital C if primary cath lab fails.
5. **Smart Pre-Alert Passport (DPDP-Aligned Tiers):** `[VERIFIED End-to-End]` Separates Handshake (`Accept`/`Need 5 min`/`Decline`/`Unconfirmed`) from Resource Confirmation and Responsiveness; unlocks Tier 1 (`condition + age`), Tier 2 (`vitals + playbook`), and Tier 3 (`arrival handover`) progressively; verifies SHA-256 chain (`GET /v1/audit/verify`).

### 5. Described / Roadmap Items NOT Built for Real (`[VERIFIED]`)
- **Live Hospital Information System (HIS) / BMC Bed API Integration:** Documented schema (`backend/data/schemas/hospital-feed.json`) and adapter stub (`BmcBedDashboardAdapter`) exist; no live Mumbai hospital API feeds connected.
- **Automated Traffic Signal Preemption:** Advisory request toggle only (`POST /v1/cases/{id}/green-corridor`, `advisory_only: true`); never controls traffic signals.
- **Production Auth & Rate Limiting:** HS256 demo role JWTs are generated cleanly, but mutating REST endpoints (`E12`) do not strictly reject invalid JWTs and HTTP `429` middleware (`rate_limit_per_min=240`) is unimplemented (`E13`).
- **Automated Continuous Background FastAPI Sim Clock:** `run_reevaluation_tick` (`reeval_loop.py`) is implemented and unit-tested in pytest, NOT started in `main.py` lifespan or exposed over `/v1/sim/tick`; disclosure unlocks over HTTP occur via `POST /v1/cases/{id}/disclosure`, arrival `/arrived`, or scenario `sim_time_min` jumps.

---

## SLIDE 3 — TECHNOLOGY STACK & SYSTEM ARCHITECTURE

### 1. Exact Dependency Stack (`[VERIFIED]` from [package.json](file:///c:/Users/Admin/Desktop/AURA/package.json) & `backend/.venv` metadata)
- **Frontend:**
  - **Framework & Language:** `react` `^18.3.1`, `react-dom` `^18.3.1`, `typescript` `^5.6.3` (strict mode), `react-router-dom` `^6.28.0`
  - **Build & PWA:** `vite` `^5.4.11`, `vite-plugin-pwa` `^2.0.0` (Workbox offline precache `146 entries` / `18,243.31 KiB`, offline `/manifest.webmanifest`), `tailwindcss` `^3.4.15` + CSS custom tokens (`Night Ops` dark / `Daylight Clinic` light)
  - **State & Queries & Validation:** `zustand` `^5.0.0`, `@tanstack/react-query` `^5.60.2`, `zod` `^3.23.8`
  - **Maps & Routing Geometry:** `maplibre-gl` `^4.7.1`, `pmtiles` `^4.5.0`, bundled `/public/map/mumbai.pmtiles` + glyphs + OpenFreeMap attribution (`OpenFreeMap · © OpenMapTiles · Data © OpenStreetMap contributors`) + SVG 2D fallback (`MumbaiFallbackSvg.tsx`)
  - **Charts & Grids:** `echarts` `^6.1.0`, `echarts-for-react` `^3.1.0`, `recharts` `^3.11.3`, `@tanstack/react-table` `^8.21.3`, `@tanstack/react-virtual` `^3.14.34`
  - **Animation & UI Icons & QR:** `framer-motion` `^11.11.17`, `gsap` `^3.15.1` (ScrollTrigger), Canvas 2D monsoon rain particles, `lucide-react` `^0.460.0`, `qrcode.react` `^4.2.0`, `html-to-image` `^1.11.13`
  - **i18n & Fonts:** `i18next` `^23.16.4`, `react-i18next` `^15.1.1` (EN / हिंदी `hi` / मराठी `mr`), self-hosted `@fontsource` fonts (`unbounded`, `manrope`, `jetbrains-mono`, `noto-sans-devanagari`, `syne`)
- **Backend (`Python 3.11.9` in `backend/.venv`, [backend/pyproject.toml](file:///c:/Users/Admin/Desktop/AURA/backend/pyproject.toml)):**
  - **API & Realtime:** `fastapi` `0.168.0`, `uvicorn` `0.56.0`, `websockets` `14.2` (`/ws` primary + `/sse` fallback), `pydantic` `2.14.4`, `pydantic-settings` `2.16.4`
  - **Spatial, Audit & Metrics:** `shapely` `2.2.0`, `pyyaml` `6.0.4`, `pyjwt` `2.15.1`, `prometheus-client` `0.26.0`, `jsonschema` `4.26.0`, `httpx` `0.29.0`
- **Database (`[VERIFIED]`):**
  - **Default Local Store:** SQLite (`backend/data/aura.db` via `aiosqlite` `0.22.1`, `sqlalchemy` `2.1.10`, `alembic` `1.20.1`) running in WAL mode with zero external daemon required.
  - **Optional Profiles:** PostgreSQL 16 + PostGIS & Redis 7 defined via Docker Compose profiles (`backend/docker-compose.yml`).
  - **Write-Ahead Reliability:** In-memory world state + async `WriteAheadPersister` queue + `EventStore` fallback (`db_down_in_memory_mode`) ensures DB failure never returns 500 to ambulance crews.
- **AI / ML Clarification (`[VERIFIED]`):**
  - **Does AURA use a trained ML/DL model?** **No.** AURA deliberately avoids black-box ML/DL because no real labelled Mumbai readiness corpus exists (`TrustPage.tsx` & `backend/api/trust.py`).
  - **Actual Decision Method:** Pure, inspectable mathematical heuristics using `Decimal` arithmetic (`c = r · exp(-age / τ)`, weighted linear prior blend `P_ready`, expected delay `E[T]`), condition capability matrix rules, deterministic `mulberry32` PRNG for Monte Carlo benchmarks, and transparent confirmed/(confirmed+contradicted) reliability counts.
- **Testing Tools:** `vitest` `^2.1.5`, `@playwright/test` `^1.66.0`, `pytest` `8.4.2`, `hypothesis` `6.173.2`, `ruff` `0.17.7`, `mypy` `1.20.2` (strict), `openapi-typescript` `^7.13.0`.
- **Hosting & Deployment (`[VERIFIED]`):** Not publicly deployed (`NOT AVAILABLE`); runs locally via `npm run dev:all` (`concurrently`: Vite `:5173` proxying `/api` & `/ws` -> FastAPI `:8000`) or production static preview (`vite preview :4173`) + Uvicorn + optional `backend/Dockerfile` & `docker-compose.yml`. Zero paid API keys required (`OpenFreeMap`, offline `.pmtiles`, optional public/local OSRM).

### 2. Verified System Architecture (`[VERIFIED]` — matches `src/integration/` + `backend/app/`)

```mermaid
flowchart LR
  subgraph FE["React 18 + TS Frontend (Root · SimStore + LiveReadStore)"]
    Pages["Pages: /command · /crew · /hospital · /track · /analytics · /benchmark · /chaos · /trust"]
    Bus["BusProvider + ConnectionManager (auto | live | sim)"]
    SimBus["In-Browser SimBus Engine + BroadcastChannel"]
    Outbox["IndexedDB Outbox (aura-crew-outbox-v1)"]
  end

  subgraph BE["FastAPI Backend (:8000 · AURA/backend/)"]
    REST["63 REST Endpoints (/v1/*, OpenAPI)"]
    WS["/ws (Primary) & /sse (Fallback)"]
    World["WorldService Engine (Decimal + mulberry32)"]
    Hold["SoftHold Lock + 409 Detector"]
    ES["EventStore (SHA-256 Chain + ReplayBuffer)"]
    DB[("SQLite WAL (aura.db)\n[Optional: Postgres/Redis/OSRM]")]
  end

  Pages -->|Writes & Reads| Bus
  Bus -->|Backend Healthy: REST + Idempotency-Key| REST
  WS -->|Seq-Ordered Events / Resync| Bus
  Bus -.->|8s Bounded Fallback or VITE_BACKEND_MODE=sim| SimBus
  Pages -->|Crew Tunnel Offline| Outbox
  Outbox -->|Reconnect Batch /v1/crew/sync| REST
  REST --> World
  World --> Hold
  World --> ES
  ES --> WS
  ES --> DB
```

---

## SLIDE 4 — IMPACT, FEASIBILITY & VIABILITY

### 1. Verified Golden & Flood & Benchmark Outcomes (`[VERIFIED]` & `[SIM]` — from [verified_runs.json](file:///c:/Users/Admin/Desktop/AURA/qa/ppt/evidence/verified_runs.json))

**A. Golden Scenario (`ghatkopar-golden`, Seed `202604`, `18:00`, Clear/Overcast, `SIM`):**
- **Hospital B (Primary · Illustrative):** Readiness **`92/100`** (`p_ready = 0.92`, confidence **`0.79` High**, 4 min ago · hospital reply), ETA **`22–30 min`** (mid `26.0m`), **`E[T] = 42.2 min`**.
- **Hospital A (Nearest by Distance · Illustrative):** Readiness **`37/100`** (`p_ready = 0.37`, confidence **`0.13` Low**, 40 min ago · crew report), ETA **`12–18 min`** (mid `15.0m`), **`E[T] = 50.8 min`**.
- **Hospital C (Twin-Lock Backup · Illustrative):** Readiness **`80/100`** (`p_ready = 0.80`, confidence **`0.67` Medium**, 9 min ago · hospital reply), ETA **`26–38 min`** (mid `32.0m`), **`E[T] = 53.0 min`**.
- **Golden Comparison Outcome (`SIM`):** Ranking `B -> A -> C`; expected time saved vs nearest-first Hospital A = **`8.6 min`** (`50.8 - 42.2`, simulation result; Hospital B confirmed `cathLab` raises readiness to `96/100`, clear `E[T] = 41.6 min`).

**B. Post-Flood Scenario (`Hindmata flooded`, Seed `202604`, `86 mm/h` Flood Alert, `SIM`):**
- **Hospital B Post-Flood:** Readiness stays **`92/100`**, flood penalty **`+7.0 min`** widens ETA to **`29–40 min`** (mid `33.0m`), **`E[T] = 49.2 min`** (`48.6 min` if `cathLab` freshly confirmed at `age=0`).
- **Diversion / PNR Margin (`SIM`):** Margin to Hospital A shrinks from `8.6 min` down to **`1.6 min`** (`50.8 - 49.2`), automatically activating the **Point of No Return (PNR)** banner at `Dadar TT Flyover`.
- **Failover Recovery (`SIM`):** On `hospital_b_cath_unavailable` contradiction, Hospital B readiness drops to **`3/100`**, holds release cleanly (`0` overbooking), and Twin-Lock diverts cleanly to backup **Hospital C (`53.0 min`)**.

**C. 1,000-Case Seeded Monte Carlo Benchmark (`total_cases = 1000`, Seed `202604`, Runtime `1,215.1 ms`, `[SIM]`):**

| Policy (`SIM`) | Mean E[T] | P90 E[T] | Redirect Share | Bed Conflicts |
|---|---:|---:|---:|---:|
| **Nearest Hospital** | `54.3 min` | `78.5 min` | `45.7%` | `175` |
| **Nearest + Stale Check** | `49.9 min` | `72.6 min` | `32.9%` | `174` |
| **AURA (Full Stack)** | **`41.3 min`** (`-13.0m` vs Nearest) | **`55.3 min`** | **`24.8%`** | **`75`** (`-100` vs Nearest) |

- **City-State Breakdown (`SIM`):** Off-peak (`43.7` / `38.5` / `29.7`m), Rush (`56.8` / `52.5` / `43.5`m), Monsoon (`62.2` / `58.4` / `50.5`m for Nearest / Nearest+Check / AURA).
- **Live-Feed Coverage Stress (`0% / 30% / 70%`, `SIM`):** AURA stays **`41.1m` / `41.8m` / `41.0m`** vs Nearest **`54.9m` / `55.6m` / `52.4m`**.
- **Flagship Ablation Degradation When Switching Off Each Module (`mean min`, `SIM`):** Full AURA `41.3m` -> `- Twin-Lock Backup`: `42.9m (+1.6m)`, `- Soft-Hold Mesh`: `42.0m (+0.7m)`, `- Readiness Decay`: `45.4m (+4.1m)`, `- Expected-Delay Router`: `45.5m (+4.2m)`.
- **Adverse Honest Non-Win Case (`total_cases = 200`, `prealert_door_saving_min = -15.0`, `true_ready_live_prob = 0.20`, `SIM`):** `auraWon: false`, AURA `61.7 min` vs Nearest `60.8 min` (`auraDeltaVsNearestMin: -0.9 min`, Nearest+Check `53.8 min`) — rendered honestly without adjustment.

### 2. Exact Source-Counted MVP Inventory (`[VERIFIED]`)
- **Frontend Pages / Routes:** **11 routes** (`/`, `/command`, `/crew`, `/hospital`, `/track/:token`, `/analytics`, `/chaos`, `/benchmark`, `/trust`, `/impact`, `/about`) + catch-all (`src/app/router.tsx`).
- **Role-Focused Views:** **4 core operational roles** (Command Dispatcher, Ambulance Crew, Hospital ED Console, Family Tracking Link) + Analytics/Chaos/Benchmark/Trust judge views.
- **Backend REST API:** **59 paths / 63 OpenAPI operations** (`backend/data/schemas/openapi.json`), plus WebSocket `/ws` and SSE `/sse`.
- **Domain Event Types:** **38** distinct typed events (`DomainEventType` enum in `backend/app/models/events.py`).
- **Analytics BI Visualizations:** **18 charts** (`ChartCard` `#1`–`#18` in `ChartCatalogue.tsx` & `/v1/analytics/charts/{id}`) + **10 server KPIs** (`/v1/kpis`) + **5 sheet tabs** (`Readiness`, `Cases`, `Holds`, `Benchmark`, `Audit`).
- **Clinical Protocols:** **5 conditions** (`stroke`, `cardiac`, `trauma`, `obstetric`, `breathing` in `capabilityMatrix.ts`).
- **Scenarios:** **6 bundled reproducible JSON scenarios** (`ghatkopar-golden`, `kurla-rain`, `second-ambulance-conflict`, `silent-hospital`, `feed-outage`, `tunnel-blackout`).
- **Hospitals & Ambulances & Flood Spots:** **6 simulated hospital twins** (`hosp-a`, `hosp-b`, `hosp-c`, `hosp-kem`, `hosp-lilavati`, `hosp-fortis`), **6 simulated ambulances** (`3` en route, `3` idle across MEMS108 / private / NGO), **8 BMC flood spots**, **6 bundled Mumbai corridor routes** (`mumbai_routes.json`).
- **Accessibility / Internationalization:** **3 languages** (`en`, `hi`, `mr`), **2 themes** (`Night Ops` dark / `Daylight Clinic` light), `Reduce effects`, `A+` large text scale, `Simple / Pro` KPI mode, keyboard shortcuts (`Ctrl/Cmd+K`, `J`, `?`, `Esc`).

### 3. Implemented Resilience & Safety Mechanisms (`[VERIFIED]`)
- **Crew Offline Mode + IndexedDB Outbox:** Tested in Stage 3 (`step9`), Phase 3 (`3/3`), and Phase 5 `W5` (`3/3`) under Slow 3G (`aura-crew-outbox-v1` + `POST /v1/crew/sync`).
- **Bundled / Great-Circle Routing Fallback:** Tested in Phase 5 `W3` (`osrm_down_bundled_routes`, great-circle detour multiplier when corridor unmapped).
- **Local Browser `SimBus` Fallback + Manual Reconnect:** Tested in Phase 5 `W1/W2`, Phase 6 `10B` (`8.79 s`), and Stage 3 (`🧪 Local simulation`, zero auto-switch-back mid-run).
- **DB-Down In-Memory Fallback:** Tested in Phase 5 `W3` (`Z:/bad.db` -> `db_down_in_memory_mode`, `POST /v1/cases/case-demo-01/confirm` still returns `200 OK`).
- **2D SVG Map Fallback (`--disable-webgl` + reduced motion):** Tested `3/3` PASS in Phase 5 `W10`.
- **SHA-256 Audit Chain + Verification + PII Log Scrubber:** `/v1/audit/verify` verified `ok: true` across all phases; zero PII (`+91...`, Aadhaar, patient names) in backend logs.
- **Capacity Protection + Idempotency + Per-Role Privacy:** `20/20` Storm race (`s0Failures = 0`), HTTP `500/429` toast + `Idempotency-Key` (`W8`), Family zero medical/PII DOM checks (`step10`, `B7`).

### 4. Real vs Simulated Data Provenance (`[VERIFIED]` from `/v1/trust/provenance`)
- **Real Open Data (Geo & Reference Only):** Mumbai OSM road corridors & hospital coordinates (`osm_snapshot.json`), BMC/MCGM reference CSV (`5` rows in `bmc_hospitals.csv`), BMC chronic flood hotspot names/approximate coordinates (`8` features in `flood_spots.geojson`, `approximate: true`).
- **Simulated / Assumption Data (`SIM`):** Hospital bed/specialist/equipment availability & responder personas (`hospital-feed.json`), ambulance positions & speeds, TomTom-calibrated hourly congestion multipliers (`17.6 km/h` curve assumption in `mumbai.yaml`), flood delay penalty weights (`+7.0 min` Hindmata assumption), synthetic patient cohorts & benchmarks.

### 5. Viability & Extensibility (`[VERIFIED]` vs `[NOT AVAILABLE]`)
- **Multi-City Architecture (`CityPackConfig`):** Swaps `city_id`, hourly congestion, flood spots, and clinical protocols via YAML (`mumbai.yaml`, `pune_demo.yaml`, `_template.yaml`). *Honest caveat (`S2-05`):* `load_defaults_in_memory()` currently reads static `flood_spots.geojson` / `osm_snapshot.json`, so `AURA_CITY=pune_demo` swaps hourly curves while still loading Mumbai flood spots until parameterized.
- **Zero Paid API Lock-in:** Runs locally with OpenFreeMap/PMTiles, SQLite/Python, optional Docker OSRM/Postgres/Redis; zero proprietary keys needed for demo.
- **Business Plan / Pricing / Customer Commitments:** `NOT AVAILABLE — TO BE PROVIDED BY TEAM`.

---

## SLIDE 5 — SCREENSHOTS, LINKS & REFERENCES

### 1. Three Clean `1920×1080` Dark-Theme English Screenshots (`[VERIFIED]`)
All saved in `qa/ppt/screenshots/`, verified at `1920×1080` pixels via `struct.unpack`:
1. **`01_command_center_flood_pnr_explain.png`** — `/command` with `Hindmata flooded` active (`86 mm/h` Monsoon banner, `49.2m` E[T], `1.6m` PNR alert on Dadar TT Flyover, B->A->C ranking cards, Mumbai 3D beacons, Explainability formula panel).
2. **`02_hospital_console_accept_vs_resource.png`** — `/hospital` after `Hospital B` taps `Accept` (`Accepted ✅`, Readiness stays `92/100`, Step 2 separate Resource Confirmations, `0/1 free` Cath Lab Soft-Hold grid, Tiered Disclosure `~15m`/`~5m`/`Door`, Immutable SHA-256 Audit Log).
3. **`03_benchmark_1000_cases_simulation.png`** — `/benchmark` displaying seeded `202604` 1,000-case policy comparison (`Nearest 54.3m` vs `Nearest+Check 49.9m` vs `AURA 41.3m`, conflicts `175` vs `75`, `0/30/70%` feed coverage stress chart, flagship ablation degradation chart, `SIMULATION RESULTS` disclaimer).

### 2. Links (`[VERIFIED]`)
- **GitHub Remote:** `https://github.com/Parshva-J-Shah/AURA.git` (active branch: `fix/qa-s0-s1-blockers`)
- **Live Public Demo URL:** `NOT AVAILABLE` (runs locally)
- **Standalone Pitch / Demo Video:** `NOT AVAILABLE`

### 3. Genuine Repository References (`[FROM REPO DOCS]` — [src/data/literature.ts](file:///c:/Users/Admin/Desktop/AURA/src/data/literature.ts))
1. Hsieh, M.-J. et al. (2016) — *Taipei stroke prenotification impact on door-to-CT times* (`13 min` vs `19 min` median door-to-CT).
2. IIT Bombay-affiliated Maharashtra EMS Study (*Scientific Reports*, 2023) — Analysis of Nov 2022 MEMS 108 dataset (`38,823` records; ~`39 min` emergency / ~`74 min` inter-facility mean time).
3. CRAMMED (BMC Emergency Medicine, 2026) & Xu et al. (2024) — Single-centre ED crowding LSTM / 20–60m bed forecasting studies informing AURA's specialist + confidence decay gap analysis.

---

## PROOF POINTS, LIMITATIONS & VERIFIED QA STATUS (`[VERIFIED]`)

### Strongest Judge-Visible Proof Points (`10` Verified Highlights)
1. **Golden Reversal (`42.2m` beats `50.8m`):** Hospital B (`92/100`, `26m` ETA) beats nearer Hospital A (`37/100`, `15m` ETA) by `8.6 min` ([verified_runs.json](file:///c:/Users/Admin/Desktop/AURA/qa/ppt/evidence/verified_runs.json#L2-L67)).
2. **Real-Time Monsoon PNR Cascade (`1.6m` margin):** Clicking `Hindmata flooded` widens B's ETA to `29–40m` (`49.2m` E[T]) and activates `Dadar TT Flyover` PNR warning across 1 event cascade (`01_command_center_flood_pnr_explain.png`).
3. **Accept != Bed Confirmation (`92 -> 92` vs `96`):** Hospital `Accept` updates responsiveness only (`92` stays `92`); confirming `cathLab` raises readiness to `96/100` (`stage3/summary.json`, `02_hospital_console_accept_vs_resource.png`).
4. **Soft-Hold 409 Race Safety (`20/20 PASS`):** Zero overbooking across 20 concurrent race+retry+kill storms (`storm_6_1_summary.json`, `s0Failures=0`).
5. **Dual-Failure Resilience (`W1`–`W5` & `10B`):** Switching cleanly to `SimBus` (`8,792.1 ms` in `10B`), surviving `DB down` on crew path (`200 OK`), and flushing IndexedDB crew outbox after slow-3G tunnel outage (`W5` `3/3`).
6. **2D SVG Auto-Fallback Without WebGL (`W10 3/3`):** Full map & route interactivity preserved cleanly when WebGL is disabled ([W10_no_webgl_2d.png](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/Phase5/screenshots/W10_no_webgl_2d.png)).
7. **Zero Family Medical/PII Exposure (`B7 10/10`, `Stage3`):** Family `/track/demo-01` makes zero login calls and hides condition/vitals/name/phone (`stage3/summary.json`).
8. **1,000-Case Simulation & Honest Loss Display (`E19`, `A6`):** `41.3m` vs `54.3m` (`1.215 s` runtime), and adverse config (`-15m` / `0.2`) honestly displays `-0.9m` loss (`03_benchmark_1000_cases_simulation.png`, `verified_runs.json`).
9. **Tamper-Evident SHA-256 Event Chain:** Verified cleanly via `/v1/audit/verify` & live badge on `/trust` (`Audit chain ✅ verified`).
10. **Multi-Language (`EN / हिंदी / मराठी`) + Theme Persistence (`A7 3/3`):** Preserves numeric alignment cleanly with zero layout overflow (`qa/evidence/A-series/PHASE3_SUMMARY.md`).

### Verified Suite Counts & QA Verdict (`[VERIFIED]` — [qa/REPORT.md](file:///c:/Users/Admin/Desktop/AURA/qa/REPORT.md))
- **Unit/Static/Integration Suites:** Backend `ruff` `0` errs, `mypy` `0` errs (`102` files), `pytest` **`49 passed`**; Frontend `tsc` `0` errs, `vitest` **`11 passed` (`3` files)**, `vite build` **green** (`146` PWA entries); Integration `vitest` **`11 passed` (`2` files)**, `parity` **`1 passed`**, Playwright `live-suite` **`11 passed` (`56.6s`)**.
- **QA Phases Summary:** Storm `6.1` `20/20 PASS`; Focused Final Prototype Verification `10/10 PASS (0 errors)`; Phase 3 post-fix `2/3` (`S1-04..S1-07` `3/3`); Phase 5 `W2..W8, W10` PASS, `W1` `3/3` functional (`1/3` strict timing); Phase 4 strict edges surfaced `S1-08`, `S2-02`, `S2-03`, `S2-04`; Phase 6 halted per directive (`W9` 30m soak **`NOT RUN`**, `E15`/`10A` **`INCOMPLETE`**).
- **Remaining Honest Limitations:** `S1-08` (`wsBus` drops post-reset `seq<=lastSeq` on *other* open browser tabs), demo JWT unverified on mutating routes (`S2-03`), `DECLINED -> ACCEPTED` allowed (`S2-02`), HTTP `429` unused (`S2-04`), `pune_demo` GeoJSON flood override (`S2-05`), Core i3 `10.3 FPS` headless flood+3D WebGL frame rate (`perf.json`), `NOT RUN` 30-min soak, and all clinical/hospital metrics simulated.
