# Phase 6 Summary — Partial Extras, Performance Budgets & Skipped Soak (Preserved As-Is)

## Status Directive
Per project completion directive, remaining Phase 6 stress/endurance work (**`W9` 30-minute chaos soak** and retries of `phase6_extras_and_drills.spec.mjs`) was **halted** after initial execution so focus moves to final prototype verification, Phase 7 reporting, and PPT fact extraction. Nothing was re-run or masked as PASS.

## Executed Items (`task-3419`, `44s`, exited `1`)
- **Evidence preserved:** [summary.json](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/Phase6/summary.json), [perf.json](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/perf.json), [phase6_backend.log](file:///c:/Users/Admin/Desktop/AURA/qa/evidence/Phase6/phase6_backend.log)

| Check | Outcome | Observed Measurements / Notes |
|---|---|---|
| **E14** (Time Machine + Counterfactual Fork) | **PASS** | `reconstructedSeq: 1`, `forkKeys` returned `aura_branch`, `counterfactual_branch`, `time_difference_min`. |
| **E15** (`pune_demo` City-Pack) | **FAIL** | `AURA_CITY=pune_demo` loaded city config, but `floodSpots` still loaded 8 Mumbai spots (`Hindmata Junction (Dadar East)`) from static files rather than `pune_demo.yaml` flood spots. |
| **E16** (Privacy tiers & family audit redaction) | **PASS** | `retentionHours: 24`, `tiersCount: 4`, aligned DPDP wording (`"Designed to align..."`). |
| **E17** (Advisory green corridor) | **PASS** | `advisoryOnly: true`, `status: "requested"`. |
| **E18** (Crew override unblocked) | **PASS** | Override to `hosp-a` succeeded after `UNCONFIRMED` timeout. |
| **E19** (Benchmark seeded repeatability + honest non-win) | **PASS** | Seeded delta `+13m`, adverse config (`-15m` / `0.2`) showed `auraWon: false` (`-0.9m`). |
| **E20** (Replay match API + `/playground`) | **PASS** | Consecutive `/v1/sim/replay?seed=202604` matched (`chainTip: 7953ea46...`), `/playground` HTTP `200`. |
| **Perf (`perf.json`)** | **MEASURED** | Bundle `4479.6 KiB` raw / `2287.0 KiB` gzip (`jsGzipKiB: 938.0 KiB`); first loads: `/` `287.6ms`, `/command` `344.5ms`, `/analytics` `524.3ms`; Flood+3D Map FPS: **`10.3 FPS`** (`p95FrameMs: 283.3ms` headless Chromium); API `/v1/cases` `p50=16.47ms / p95=21.17ms`; `/recommend` `p50=14.94ms / p95=19.92ms`; 1,000-case benchmark `1215.1ms`; fallback switch `8792.1ms`. |
| **Drill 10A** (`5x` back-to-back stage demo) | **INCOMPLETE / PARTIAL (`2/5` PASS, `3/5` FAIL)** | Drills 1 & 2 passed cleanly (`replayMatched: true`); Drills 3–5 returned `replayMatched: false` while `auditOk: true` (root cause not further debugged per halt directive). |
| **Drill 10B** (Mid-kill fallback) | **PASS** | Clean transition to `🧪 Local simulation` in `8792.1ms`. |
| **W9** (30-min chaos soak) | **NOT RUN** | `qa/specs/w9_soak_30m.mjs` written but skipped per directive (`# AURA — FINAL HACKATHON SUBMISSION COMPLETION`). |
