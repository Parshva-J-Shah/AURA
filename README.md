# AURA — Trust Before Transport

> **Golden-Hour Ambulance Routing & Hospital Pre-Alert (Mumbai Edition)**
> Built for **Singularity 2.0 Hackathon (Problem Statement PS-01)** · *K.C. College of Engineering & Management Studies & Research*

AURA routes emergency ambulances under uncertainty: instead of blindly picking the nearest facility, it estimates which eligible hospital is **ready when the ambulance arrives**, separates **hospital acceptance** from **confirmed equipment/bed availability**, pre-alerts a **Twin-Lock confirmed backup**, detects **Soft-Hold** slot conflicts, and incorporates **Mumbai monsoon flood penalties**.

---

## Key Features & Pages
- **Landing Story (`/`)**: GSAP ScrollTrigger cinematic narrative, orbiting 3D Mumbai backdrop, animated ambulance track, 5 flagship innovations, Mumbai reality facts, role chooser, and seeded benchmark proof strip.
- **Dispatcher Command Center (`/command`)**: MapLibre GL 3D Mumbai city map (extruded buildings, readiness beacons, glowing gradient routes, 3D flood polygons, Chase Cam, moving SVG ambulances), FLIP-animated hospital rankings, live `E[T]` Explainability panel, case simulator, green-corridor *request* (never signal control), and Chaos cascade controls.
- **Crew App (`/crew`)**: Offline-first mobile UI inside a desktop phone frame with ≥56 px touch targets, non-blocking Point-of-No-Return banner, Tunnel offline queue & SMS fallback indicator, big-stepper playbooks, arrival feedback, and animated Paramedic `"Medic"` mascot.
- **Hospital Console (`/hospital`)**: Incoming pre-alerts sorted by priority, huge Accept / Decline / Need-5-min handshake **strictly separated** from Resource Confirmation toggles, progressive DPDP-aligned privacy unlocks, 24h auto-expiry countdown, soft-hold slot grid, transparent reliability counters, and immutable audit log.
- **Family Tracking Link (`/track/:token`)**: Calm destination & ETA display with 2D map, animated road progress, QR share, EN / हिंदी / मराठी localization, and **zero medical data**.
- **Analytics BI (`/analytics`)**: Excel-grade ribbon, `fx` formula bar, 10 KPI flip cards, virtualized TanStack Table with conditional formatting (data bars, colour scales, confidence icons, decay sparklines, SUM/AVG/MIN/MAX status bar), Excel slicers, Power BI bidirectional cross-filtering, and all 18 ECharts visualizations.
- **Benchmark Lab (`/benchmark`)**: Seeded `mulberry32` Web Worker running 1,000 synthetic Mumbai emergencies across 5 conditions × 3 city states, coverage stress tests (0/30/70%), flagship ablation, and tunable assumptions.
- **Chaos Lab (`/chaos`)**: Side-by-side synced 3D maps (`AURA` vs `Nearest-First`) with cascade replay scrubber.
- **Data & Trust (`/trust`), Impact & Scale (`/impact`), About (`/about`)**: Real-vs-simulated transparency matrix, DPDP Act 2023 alignment notes, deliberately excluded scope, City-Pack config switcher, ABDM HFR readiness, and 9-paper literature gap table.

---

## Real vs Simulated Notice
Hospital capability/availability data in this prototype is **simulated to a documented schema**. Not live hospital data. Real OpenStreetMap geometry/locations and approximate BMC chronic flood hotspots are combined with simulated traffic multipliers, readiness decay, hospital replies, and benchmark outcomes (marked with **SIM** badges throughout the UI).

---

## Quick Start

```bash
npm install
npm run dev
```

### Run Tests & Build
```bash
# TypeScript strict check
npm run typecheck

# Simulation engine & Golden Test suite (Vitest)
npm test

# Production build + PWA service worker & offline PMTiles precache
npm run build

# End-to-End Playwright Smoke Suite (Demo script, cross-tab BroadcastChannel, Crew offline, Family privacy)
npm run test:e2e
```

### Shortcuts & Modes
- **`Ctrl/Cmd + K`**: Open Command Palette (jump rooms, switch Night Ops / Daylight Clinic theme, switch weather or language, trigger Chaos).
- **`J`**: Toggle hidden Judge Control Panel (jump directly to any Demo step, toggle `×1 / ×2` speed).
- **`?shot=1`**: Append `?shot=1` to any URL for 16:9 PPT framing presets and 1-click PNG export.
