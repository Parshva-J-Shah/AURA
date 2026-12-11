# AURA Build & Acceptance Checklist

> Singularity 2.0 Hackathon · PS-01 Golden-Hour Ambulance Routing & Hospital Pre-Alert (Mumbai Edition)

## Phase Progress Log
- [x] **Phase 1**: Scaffold, tokens, themes, fonts, app shell, router, i18n, command palette *(Verified: Vite build, TypeScript strict, dark/light circular reveal, EN/HI/MR Devanagari, Ctrl+K palette, responsive mobile shell, zero console errors)*
- [ ] **Phase 2**: Simulation engine + golden tests (Vitest green) + seeded PRNG + scenarios + chaos events + event bus
- [ ] **Phase 3**: Weather engine, living backgrounds (clear + rain + flood), reduced-motion fallbacks
- [ ] **Phase 4**: 3D city map (MapLibre GL, OpenFreeMap online, Mumbai PMTiles offline verification, 2D SVG fallback), flood layer, ambulance SVG + route animation + trail + spray
- [ ] **Phase 5**: Command Center (`/command`)
- [ ] **Phase 6**: Crew App (`/crew`)
- [ ] **Phase 7**: Hospital Console (`/hospital`)
- [ ] **Phase 8**: Family Link (`/track/:token`)
- [ ] **Phase 9**: Analytics & BI Dashboard (`/analytics`, 18 charts + Excel grid + cross-filtering)
- [ ] **Phase 10**: Benchmark Lab (worker) + Chaos Lab + Trust + Impact + About
- [ ] **Phase 11**: Landing Page (`/`) GSAP scroll cinema
- [ ] **Phase 12**: Demo mode + Judge panel + Screenshot mode + PWA + polish + accessibility audit + Lighthouse + Playwright + README

---

## Mandatory Acceptance Checklist (Section 14)
- [ ] Golden test reproduces: `P_B ≈ 0.92`, `P_A ≈ 0.37`, `E[T] = 50.8 / 42.2 / 53.0`; after Hindmata: `49.2` for B and margin `1.6 min`.
- [ ] Rain/flood visuals appear ONLY in `heavyRain`/`floodAlert`; clear weather is calm and rain-free.
- [ ] Ambulance really moves along the route, rotates, slows in traffic/flood, leaves a trail.
- [ ] Map opens as a tilted 3D city with extruded buildings; 2D/3D toggle, rotate/tilt, compass and chase cam all work; it loads offline from the bundled PMTiles; no Google branding or keyed tile service anywhere. *(Offline 3D verification status will be recorded explicitly in Phase 4.)*
- [ ] Hospital Accept on one tab updates the Command Center on another tab.
- [ ] Triggering "Hindmata flooded" changes the route, ETA, ranking, timeline, KPI cards and relevant charts together, with no stale numbers anywhere.
- [ ] Clicking a chart point or map hospital filters the grid, KPIs and other charts; filter chips show and clear correctly.
- [ ] Every workflow button (accept, decline, confirm resource, soft-hold, backup, divert) changes engine state and writes an audit entry; no button is animation-only.
- [ ] Every simulated value has a SIM chip; footer disclaimer present on every page.
- [ ] "Accepted" and "Resource confirmed" are separate; silence becomes "Unconfirmed".
- [ ] Tapping Accept changes only the responsiveness chip, never the readiness score; B's 92 comes from its cath-lab confirmation, and C becomes backup only with its own cath-lab confirmation.
- [ ] Dark and light themes both polished; toggle has circular reveal.
- [ ] Works offline (demo + Crew app), works on phone widths, passes keyboard-only use.
- [ ] Demo mode runs end to end without errors; Playwright smoke test green.
- [ ] No lives-saved claims, no "calibrated probability" wording, no fake logos or endorsements.
