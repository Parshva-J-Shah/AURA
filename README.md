# 🚑 AURA — Trust Before Transport

<div align="center">

### 🌧️🚨 From emergency call to a more informed destination decision.

**A Unified Ambulance Routing & Hospital Readiness Platform**  
*Mumbai-focused emergency coordination decision-support prototype*

![AURA](https://img.shields.io/badge/🚑%20AURA-TRUST%20BEFORE%20TRANSPORT-0B1F3A?style=for-the-badge&labelColor=102A43)

[![Frontend](https://img.shields.io/badge/Frontend-React%20%2B%20TypeScript-2563EB)](https://react.dev/)
[![Backend](https://img.shields.io/badge/Backend-FastAPI-009688)](https://fastapi.tiangolo.com/)
[![Status](https://img.shields.io/badge/Status-Hackathon%20Prototype-orange?style=for-the-badge)](#prototype-status--important-limitations)

🌐 **[Open Live Demo](https://aura-mumbai.vercel.app)** · 📦 **[View GitHub Repository](https://github.com/Parshva-J-Shah/AURA)** · 🩺 **[Backend Health](https://aura-backend-axgq.onrender.com/health)**

</div>

> 🚨 **The nearest hospital is not always the hospital most ready to receive a patient.**  
> AURA explores how ambulance teams can compare hospital capability, estimated readiness, travel conditions and destination responses — while keeping the final decision with the crew and dispatcher.


---

## 🧩 1. The problem

Emergency destination decisions involve more than distance. A hospital may be nearby but may not have the required capability or may have uncertain, outdated or unavailable readiness information. Travel conditions can also change, especially during Mumbai's monsoon.

AURA is a prototype for bringing these considerations into one decision-support workflow:

1. Understand the emergency case and its requirements.
2. Compare eligible hospital options and their available readiness signals.
3. Consider travel time and route conditions.
4. Present a preferred destination and a backup option for consideration.
5. Support a hospital pre-alert and response workflow.
6. Keep the situation reviewable as conditions or responses change.

AURA does **not** dispatch ambulances autonomously or make clinical decisions.

> 🧑‍⚕️ **Human-in-the-loop:** AURA presents information for review. The crew and dispatcher retain the final decision.

## 🧭 2. What you can explore

The current application brings together the following prototype areas. Exact data and service availability depend on the demo environment.

| Area | What it is for |
|---|---|
| 🌆 **Story / Overview** | Introduces the Mumbai emergency-coordination problem, the AURA approach and its design principles. |
| 🎛️ **Command Center** | Dispatcher-oriented operational view for reviewing cases, ambulances, hospitals and coordination state. |
| 🗺️ **Map & Routes** | Mumbai map experience with operational layers and route context. |
| 🏥 **Hospital Readiness** | Compare hospital options using capability, readiness-style indicators and data-confidence context. |
| 📡 **Pre-alert & Hospital Response** | Demonstrates a hospital response workflow, including acceptance, decline or a request for more time. |
| 🚑 **Crew Workflow** | Crew-facing view of case and destination information, with offline-oriented workflow support. |
| 👨‍👩‍👧 **Family Tracking** | A limited destination/ETA tracking concept intended to avoid exposing medical details. |
| 🔍 **Explainability & Event History** | Review why a recommendation or state is shown and follow relevant changes. |
| 📊 **Analytics** | Explore operational summaries and analysis views derived from prototype data. |
| ⚡ **Disruption / Simulation** | Test demo scenarios and observe how operational changes can affect coordination. |

### 💡 Design ideas represented in the prototype

- **Readiness-aware destination comparison:** consider more than geographic proximity.
- **Data confidence and provenance:** make uncertainty and the freshness/source of information visible.
- **Expected-time thinking:** consider travel conditions alongside hospital readiness.
- **Primary and backup planning:** keep an alternative available for reassessment.
- **Hospital pre-alert handshake:** distinguish a hospital's response from confirmation of a physical resource.
- **Soft-hold and conflict handling:** model provisional coordination holds and conflicts.
- **Explainability:** make decision-support outputs easier to inspect.
- **Human override:** preserve crew and dispatcher authority.

These are decision-support workflows and prototype mechanisms, not clinically validated algorithms or guarantees.

## 🔄 3. How the workflow fits together

```text
Emergency case
      |
      v
Case requirements and hospital eligibility
      |
      v
Compare hospital readiness signals and data confidence
      |
      v
Consider route / expected travel conditions
      |
      v
Present destination options and a backup for review
      |
      v
Hospital pre-alert and response workflow
      |
      v
Separate resource confirmation and continued reassessment
      |
      v
Crew / dispatcher makes the final decision
```

## ⚠️ 4. Prototype status & important limitations

AURA is a **hackathon-stage decision-support prototype**. Please read these boundaries before interpreting the demo.

### 🧪 Simulated data

- Hospital capability, capacity, readiness, availability and response states in the demo are simulated or seeded.
- Ambulance and case operational states are demo data unless a screen explicitly identifies another source.
- Dynamic traffic, weather, flood effects and disruption behavior are simulated or assumption-based in the prototype.
- Benchmark and scenario outcomes are generated from synthetic scenarios; they are not evidence of real-world performance.

### External data and map

- The project uses a bundled Mumbai map asset. Static geographic/map geometry is distinct from live operational feeds.
- OpenStreetMap-derived map geography may be used in the map experience.
- Approximate chronic flood-location context may be based on publicly reported BMC information; this is not a live flood sensor feed.
- No live hospital bed/ICU system, hospital partner network, ambulance GPS fleet, RFID/IoT telemetry or production emergency-dispatch system is connected.

### Interpreting readiness and hospital responses

- A readiness score is a **heuristic decision-support index**, not a calibrated probability that a hospital can treat a patient.
- A hospital **Accept** response means it agrees to receive the case in the workflow. It does not prove that a bed, specialist, equipment or other resource is physically available.
- A **soft-hold** is a provisional software coordination state, not a guaranteed physical reservation.
- Missing or stale information should be treated as uncertainty, not as proof of availability.

### Routing and hosting limitations

- The backend has previously reported a degraded routing condition (`osrm_down_bundled_routes`), meaning bundled-route fallback may be used when the external routing service is unavailable.
- The hosted backend uses a free-tier service that may sleep after inactivity. The first request can take longer while it wakes.
- Production map first-load performance has been investigated and improved, but loading time can still vary by device, network and cache state.

### Safety and privacy

- **Decision support only. Crew and dispatcher judgement is final.**
- AURA must never delay, block or override emergency care or transport decisions.
- Do not enter real patient-identifiable or sensitive medical information into this public demo.
- The design aims to align with privacy principles, including DPDP Act 2023 considerations; this is not a claim of legal or regulatory compliance.

## 🛠️ 5. Technology

| Layer | Technology |
|---|---|
| Frontend | React, TypeScript, Vite |
| Map | MapLibre-based map experience with bundled PMTiles |
| Backend | Python, FastAPI |
| Data storage | SQLite for prototype persistence |
| Live-style communication | WebSocket event flow and typed API integration |
| Simulation / testing | Scenario-driven prototype workflows and automated test suites |
| Frontend hosting | Vercel |
| Backend hosting | Render |

The frontend lives at the repository root. The backend is maintained separately in `backend/`.

## 💻 6. Run locally

### Prerequisites

- Node.js and npm
- Python 3.11 recommended for the backend
- Git

### 6.1 Clone the repository

```bash
git clone https://github.com/Parshva-J-Shah/AURA.git
cd AURA
```

### 6.2 Start the frontend

In the repository root:

```bash
npm install
npm run dev
```

Vite will print the local development URL (commonly `http://localhost:5173`).

### 6.3 Start the backend

Open a **second terminal**:

```powershell
cd backend
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install .
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

On macOS/Linux, activate the environment with:

```bash
source .venv/bin/activate
```

Then install and start:

```bash
pip install .
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

Backend endpoints:

- Health: `http://127.0.0.1:8000/health`
- Readiness: `http://127.0.0.1:8000/ready`
- API docs: `http://127.0.0.1:8000/docs`

If the frontend cannot reach the backend, confirm that the backend process is running and that the frontend API base URL points to `http://127.0.0.1:8000`.

### Environment configuration

The frontend supports these deployment/runtime settings:

| Variable | Purpose |
|---|---|
| `VITE_API_BASE_URL` | HTTP base URL for the backend API. |
| `VITE_WS_URL` | WebSocket URL for backend events. |

For local development, use the local backend URLs. For hosted deployments, use the deployed backend's HTTPS and WSS URLs. Do not commit secrets or private credentials to the repository.

## 7. Useful development commands

Run commands from the repository root unless noted.

```bash
# Install frontend dependencies
npm install

# Start frontend development server
npm run dev

# TypeScript type check
npm run typecheck

# Run frontend unit tests
npm test

# Create production frontend build
npm run build

# Run end-to-end tests, if the local browser/test setup is available
npm run test:e2e
```

Backend checks (from `backend/`, with the virtual environment active):

```bash
pytest -v
ruff check .
```

Test availability and results can depend on the environment and optional browser tooling. Run the checks locally before relying on a previous test report.

## 8. Deployment overview

The current demo deployment is split:

- **Frontend:** Vercel — https://aura-mumbai.vercel.app
- **Backend:** Render — https://aura-backend-axgq.onrender.com

The frontend deployment must have its API and WebSocket environment variables configured for the backend deployment. The backend must allow the frontend origin through its CORS configuration.

For a new deployment, configure environment variables in the hosting provider rather than hardcoding deployment URLs or credentials into source files. Verify `/health` and `/ready` after deployment, then test the website's main workflow in a browser.

## 9. Suggested demo walkthrough

For a short judge or teammate review:

1. Start with the problem: **nearest does not necessarily mean ready**.
2. Open the Command Center and identify the operational context.
3. Open or create a demo emergency case.
4. Compare hospital options and inspect the readiness/confidence explanation.
5. Review route context and the backup option.
6. Open the hospital response workflow and distinguish acceptance from resource confirmation.
7. Inspect the crew and family-facing views.
8. Trigger a clearly labelled demo disruption and observe the resulting changes.
9. Finish with the limitations: simulated operational data, no live hospital/ambulance integration, and human decision authority.

## 10. Current development priorities

The prototype is a foundation for further validation. Important next steps include:

- Connect authenticated, consented hospital data sources through real partner integrations.
- Integrate verified ambulance location and dispatch systems.
- Improve routing-service reliability and validate ETAs against observed journeys.
- Validate readiness logic and uncertainty handling with domain experts and real operational data.
- Complete end-to-end, resilience, security, privacy and load testing.
- Establish clinical governance, field trials, operational support and appropriate regulatory review before any real-world use.

## 11. Project principles

- **Trust before transport.**
- Show uncertainty instead of hiding missing data.
- Explain recommendations instead of presenting unexplained scores.
- Separate hospital acceptance from resource confirmation.
- Keep a backup option available for human reassessment.
- Never let software override the judgement of emergency professionals.

---

## 🗺️ Acknowledgements & data provenance

Map geography and public contextual information should be credited to their original providers in the relevant project screens and documentation. Dynamic operational values in the demo are simulated. Please consult the in-app Data & Trust information and source notes before reusing any statistic or external dataset.

---

**AURA — Trust Before Transport.**  
*An emergency coordination decision-support prototype for Mumbai.*
