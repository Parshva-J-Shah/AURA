import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execSync } from 'node:child_process';
import { test, expect } from '@playwright/test';
import { BackendController, REPO_ROOT } from '../lib/backendControl.mjs';
import { FrontendController } from '../lib/frontendControl.mjs';
import { ApiOracle } from '../lib/apiOracle.mjs';
import { EvidenceCollector, QA_EVIDENCE_ROOT } from '../lib/evidence.mjs';

const PHASE6_DIR = path.join(QA_EVIDENCE_ROOT, 'Phase6');

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

function measureDistBundle() {
  const assetsDir = path.join(REPO_ROOT, 'dist', 'assets');
  if (!fs.existsSync(assetsDir)) return { totalRawKiB: 0, totalGzipKiB: 0, jsCount: 0 };
  const files = fs.readdirSync(assetsDir);
  let totalRaw = 0;
  let totalGzip = 0;
  let jsCount = 0;
  let jsRaw = 0;
  let jsGzip = 0;
  for (const f of files) {
    const buf = fs.readFileSync(path.join(assetsDir, f));
    const gz = zlib.gzipSync(buf).length;
    totalRaw += buf.length;
    totalGzip += gz;
    if (f.endsWith('.js')) {
      jsCount += 1;
      jsRaw += buf.length;
      jsGzip += gz;
    }
  }
  return {
    totalAssetsCount: files.length,
    jsCount,
    totalRawKiB: Number((totalRaw / 1024).toFixed(1)),
    totalGzipKiB: Number((totalGzip / 1024).toFixed(1)),
    jsRawKiB: Number((jsRaw / 1024).toFixed(1)),
    jsGzipKiB: Number((jsGzip / 1024).toFixed(1)),
  };
}

test.describe('Phase 6 — Extra Edges E14–E20, Performance Budgets & Demo Drills 10A/10B', () => {
  test('Executes E14–E20, measures perf budgets into perf.json, and runs 5x Demo Drills', async ({ browser }) => {
    test.setTimeout(360000);
    fs.mkdirSync(PHASE6_DIR, { recursive: true });
    const logPath = path.join(PHASE6_DIR, 'phase6_backend.log');
    if (fs.existsSync(logPath)) fs.unlinkSync(logPath);

    const srcDb = path.join(REPO_ROOT, 'backend', 'data', 'aura.db');
    const qaDb = path.join(PHASE6_DIR, 'qa_phase6.db');
    fs.copyFileSync(srcDb, qaDb);
    const qaDbUrl = `sqlite+aiosqlite:///${qaDb.replace(/\\/g, '/')}`;

    const backend = new BackendController({
      port: 8000,
      logFilePath: logPath,
      envOverrides: { AURA_DATABASE_URL: qaDbUrl },
    });
    const frontend = new FrontendController({ mode: 'preview', port: 4173 });
    const oracle = new ApiOracle('http://127.0.0.1:8000');

    await backend.start();
    await frontend.start();

    const extraEdges = {};
    const perf = {
      measuredAt: new Date().toISOString(),
      bundle: measureDistBundle(),
      firstLoadMs: {},
      fpsFlood3dMap: {},
      apiLatencyMs: {},
      benchmarkRuntimeMs: 0,
      fallbackTransitionMs: 0,
    };
    const drills10A = [];

    try {
      await backend.resetSeed(202604);

      // E14: Time Machine & Counterfactual Fork
      await oracle.fetchJson('/v1/chaos/hindmata_flooded', { method: 'POST' });
      const tmState = await oracle.fetchJson('/v1/timemachine/state?seq=1');
      const tmFork = await oracle.fetchJson('/v1/timemachine/fork', {
        method: 'POST',
        role: 'judge',
        body: { seq: 1, case_id: 'case-demo-01', decision: 'go_nearest' },
      });
      extraEdges.E14 = {
        ok: tmState.ok && tmFork.ok && tmState.json?.reconstructed_seq >= 1,
        reconstructedSeq: tmState.json?.reconstructed_seq,
        forkKeys: Object.keys(tmFork.json || {}),
      };

      // E16: Privacy policy + role audit redaction
      const privRes = await oracle.fetchJson('/v1/trust/privacy', { role: 'judge' });
      const dispAudit = await oracle.getCaseAudit('case-demo-01', 'dispatcher');
      const famAudit = await oracle.getCaseAudit('case-demo-01', 'family');
      extraEdges.E16 = {
        ok:
          privRes.ok &&
          String(privRes.json?.alignment_statement || '').includes('Designed to align') &&
          !String(privRes.json?.alignment_statement || '').toLowerCase().includes('compliant') &&
          dispAudit.count === famAudit.count,
        retentionHours: privRes.json?.retention_hours,
        tiersCount: (privRes.json?.tiers || []).length,
      };

      // E17: Advisory green corridor request
      await backend.resetSeed(202604);
      const gcRes = await oracle.fetchJson('/v1/cases/case-demo-01/green-corridor', { method: 'POST' });
      extraEdges.E17 = {
        ok: gcRes.ok && gcRes.json?.advisory_only === true && gcRes.json?.green_corridor_status === 'requested',
        status: gcRes.json?.green_corridor_status,
        advisoryOnly: gcRes.json?.advisory_only,
      };

      // E18: Crew override always unblocked even on UNCONFIRMED hospital
      await backend.resetSeed(202604);
      await oracle.fetchJson('/v1/cases/case-demo-01/handshake/timeout', { method: 'POST' });
      const ovRes = await oracle.fetchJson('/v1/cases/case-demo-01/override', {
        method: 'POST',
        role: 'crew',
        body: { hospital_id: 'hosp-a', reason: 'E18 clinical judgement' },
      });
      extraEdges.E18 = {
        ok: ovRes.ok && ovRes.json?.case?.primary_hospital_id === 'hosp-a',
        primaryAfterOverride: ovRes.json?.case?.primary_hospital_id,
      };

      // E19: Benchmark seeded reproducibility + honest non-win display
      const benchT0 = performance.now();
      const b1 = await oracle.fetchJson('/v1/benchmark/run', {
        method: 'POST',
        role: 'judge',
        body: { total_cases: 1000 },
      });
      perf.benchmarkRuntimeMs = Number((performance.now() - benchT0).toFixed(1));
      const b2 = await oracle.fetchJson('/v1/benchmark/run', {
        method: 'POST',
        role: 'judge',
        body: { total_cases: 1000 },
      });
      const bLose = await oracle.fetchJson('/v1/benchmark/run', {
        method: 'POST',
        role: 'judge',
        body: { total_cases: 200, prealert_door_saving_min: -15.0, true_ready_live_prob: 0.2, true_ready_stale_prob: 0.62 },
      });
      extraEdges.E19 = {
        ok:
          b1.ok &&
          b2.ok &&
          bLose.ok &&
          b1.json?.auraDeltaVsNearestMin === b2.json?.auraDeltaVsNearestMin &&
          bLose.json?.auraWon === false,
        seededDeltaMin: b1.json?.auraDeltaVsNearestMin,
        adverseAuraWon: bLose.json?.auraWon,
        adverseDeltaMin: bLose.json?.auraDeltaVsNearestMin,
      };

      // E20: Deterministic Replay chain tip match & Playground HTML health
      const rp1 = await oracle.fetchJson('/v1/sim/replay?seed=202604', { method: 'POST', role: 'judge' });
      const rp2 = await oracle.fetchJson('/v1/sim/replay?seed=202604', { method: 'POST', role: 'judge' });
      const pgResp = await fetch('http://127.0.0.1:8000/playground');
      extraEdges.E20 = {
        ok: rp1.ok && rp2.ok && rp2.json?.matched === true && rp1.json?.chain_tip === rp2.json?.chain_tip && pgResp.status === 200,
        chainTip: rp2.json?.chain_tip,
        playgroundStatus: pgResp.status,
      };

      // Performance Benchmarks (Cold load, FPS with rain+3D map, API p50/p95)
      await backend.resetSeed(202604);
      const createLatencies = [];
      for (let k = 0; k < 10; k++) {
        const t0 = performance.now();
        await oracle.fetchJson('/v1/cases', {
          method: 'POST',
          body: { condition: 'cardiac', location_name: `Perf-${k}`, lat: 19.04, lng: 72.87, severity: 'critical' },
        });
        createLatencies.push(performance.now() - t0);
      }
      const recLatencies = [];
      for (let k = 0; k < 20; k++) {
        const t0 = performance.now();
        await oracle.getRecommend('case-demo-01');
        recLatencies.push(performance.now() - t0);
      }
      perf.apiLatencyMs = {
        createCaseP50: percentile(createLatencies, 50),
        createCaseP95: percentile(createLatencies, 95),
        recommendP50: percentile(recLatencies, 50),
        recommendP95: percentile(recLatencies, 95),
      };

      await backend.resetSeed(202604);
      const perfCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
      const perfPage = await perfCtx.newPage();

      for (const routeSpec of [
        { name: 'landing', path: '/', waitText: 'Trust Before Transport' },
        { name: 'command', path: '/command', waitText: 'Hospital B' },
        { name: 'analytics', path: '/analytics', waitText: 'Readiness' },
      ]) {
        const t0 = performance.now();
        await perfPage.goto(`${frontend.baseUrl}${routeSpec.path}`, { waitUntil: 'domcontentloaded' });
        await perfPage.waitForFunction((txt) => document.body.innerText.includes(txt), routeSpec.waitText, { timeout: 15000 });
        perf.firstLoadMs[routeSpec.name] = Number((performance.now() - t0).toFixed(1));
      }

      // Measure live FPS on /command with Heavy Rain Flood Alert + active WS events
      await perfPage.goto(`${frontend.baseUrl}/command`, { waitUntil: 'domcontentloaded' });
      await perfPage.waitForFunction(() => document.body.innerText.includes('Hospital B'), null, { timeout: 15000 });
      await oracle.fetchJson('/v1/chaos/hindmata_flooded', { method: 'POST' });
      await perfPage.waitForFunction(() => document.body.innerText.includes('49.2m'), null, { timeout: 8000 });
      const fpsMetric = await perfPage.evaluate(async () => {
        const frames = [];
        let start = 0;
        await new Promise((resolve) => {
          function tick(ts) {
            if (!start) start = ts;
            frames.push(ts);
            if (ts - start >= 3000) {
              resolve(null);
            } else {
              requestAnimationFrame(tick);
            }
          }
          requestAnimationFrame(tick);
        });
        const elapsed = (frames[frames.length - 1] - frames[0]) / 1000;
        const avgFps = elapsed > 0 ? Number(((frames.length - 1) / elapsed).toFixed(1)) : 0;
        const deltas = [];
        for (let i = 1; i < frames.length; i++) deltas.push(frames[i] - frames[i - 1]);
        const p95FrameMs = deltas.length ? Number(deltas.sort((a, b) => a - b)[Math.floor(deltas.length * 0.95)].toFixed(1)) : 0;
        return { frameCount: frames.length, elapsedSec: Number(elapsed.toFixed(2)), avgFps, p95FrameMs };
      });
      perf.fpsFlood3dMap = fpsMetric;
      await perfCtx.close();

      // Demo Drill 10A: 5 consecutive back-to-back runs of stage script without manual fixes
      for (let d = 1; d <= 5; d++) {
        const dT0 = performance.now();
        const dCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
        const page = await dCtx.newPage();
        const errs = [];
        page.on('pageerror', (e) => errs.push(e.message));
        try {
          await backend.resetSeed(202604);
          await page.goto(`${frontend.baseUrl}/command`, { waitUntil: 'domcontentloaded' });
          await page.waitForFunction(() => document.body.innerText.includes('Hospital B') && document.body.innerText.includes('42.2m'), null, { timeout: 15000 });

          // Hospital Accept + Cath Confirm via API (simulating Hospital console)
          await oracle.fetchJson('/v1/cases/case-demo-01/handshake', {
            method: 'POST',
            role: 'hospital',
            body: { hospital_id: 'hosp-b', state: 'ACCEPTED' },
          });
          await oracle.fetchJson('/v1/hospitals/hosp-b/resources/confirm', {
            method: 'POST',
            role: 'hospital',
            body: { resource: 'cathLab', available: true },
          });
          // Trigger Hindmata flood via UI Chaos button (with hosp-b cathLab fresh 96/100 -> E[T] = 48.6m)
          await page.getByRole('button', { name: /Hindmata flooded/i }).click();
          await page.waitForFunction(() => document.body.innerText.includes('48.6m'), null, { timeout: 10000 });
          // Trigger Hosp B cath unavailable -> divert to C
          await page.getByRole('button', { name: /Hospital B cath lab unavailable/i }).click();
          await page.waitForFunction(() => /Diverted|Hospital C/i.test(document.body.innerText), null, { timeout: 10000 });
          // Deterministic Replay check twice
          const rA = await oracle.fetchJson('/v1/sim/replay?seed=202604', { method: 'POST', role: 'judge' });
          const rB = await oracle.fetchJson('/v1/sim/replay?seed=202604', { method: 'POST', role: 'judge' });
          const audit = await oracle.getAuditVerify();

          drills10A.push({
            drill: d,
            ok: errs.length === 0 && rB.json?.matched === true && audit.ok === true,
            durationMs: Number((performance.now() - dT0).toFixed(0)),
            replayMatched: rB.json?.matched,
            auditOk: audit.ok,
            pageErrors: errs.length,
          });
        } finally {
          await dCtx.close();
        }
      }

      // Demo Drill 10B: Mid-kill fallback + SimBus pure check
      const d10bCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
      const d10bPage = await d10bCtx.newPage();
      await backend.resetSeed(202604);
      await d10bPage.goto(`${frontend.baseUrl}/command`, { waitUntil: 'domcontentloaded' });
      await d10bPage.waitForFunction(() => /Live/i.test(document.querySelector('[data-testid="connection-badge"]')?.textContent || ''), null, { timeout: 12000 });
      const killT0 = performance.now();
      await backend.kill();
      await d10bPage.waitForFunction(() => /Local simulation/i.test(document.querySelector('[data-testid="connection-badge"]')?.textContent || ''), null, { timeout: 18000 });
      perf.fallbackTransitionMs = Number((performance.now() - killT0).toFixed(1));
      const simFallbackAlive = await d10bPage.locator('main').innerText();
      await d10bCtx.close();

      // E15: Pune Demo city-pack startup check
      const puneDb = path.join(PHASE6_DIR, 'qa_pune.db');
      fs.copyFileSync(srcDb, puneDb);
      await backend.restart({
        AURA_CITY: 'pune_demo',
        AURA_DATABASE_URL: `sqlite+aiosqlite:///${puneDb.replace(/\\/g, '/')}`,
      });
      await backend.resetSeed(411001);
      const puneState = await oracle.getSimState();
      const puneFloods = puneState?.syncable_state?.payload?.floodSpots || [];
      extraEdges.E15 = {
        ok: puneFloods.some((f) => String(f.id || '').includes('pune-flood')),
        cityFloodSpotsCount: puneFloods.length,
        firstFloodSpot: puneFloods[0]?.name || null,
        notes: 'City-pack flood spots/hourly congestion swap via AURA_CITY=pune_demo; hospital dataset still uses osm_snapshot.json',
      };

      fs.writeFileSync(path.join(QA_EVIDENCE_ROOT, 'perf.json'), JSON.stringify(perf, null, 2), 'utf8');
      fs.writeFileSync(
        path.join(PHASE6_DIR, 'summary.json'),
        JSON.stringify(
          {
            phase: 'Phase 6 — Extra Edges E14–E20, Performance Budgets & Demo Drills',
            extraEdges,
            perf,
            drills10A,
            drill10B: {
              ok: perf.fallbackTransitionMs <= 16000 && simFallbackAlive.includes('Hospital B'),
              fallbackTransitionMs: perf.fallbackTransitionMs,
            },
          },
          null,
          2,
        ),
        'utf8',
      );
      console.log('PHASE6_EXTRAS_SUMMARY:', JSON.stringify({
        edgesOk: Object.entries(extraEdges).map(([k, v]) => `${k}:${v.ok}`),
        drillsOk: `${drills10A.filter((x) => x.ok).length}/5`,
        fps: perf.fpsFlood3dMap.avgFps,
        benchMs: perf.benchmarkRuntimeMs,
      }));
      expect(drills10A.filter((x) => x.ok).length).toBe(5);
    } finally {
      await frontend.stop();
      await backend.kill();
    }
  });
});
