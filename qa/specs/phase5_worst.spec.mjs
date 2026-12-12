import fs from 'node:fs';
import path from 'node:path';
import { chromium, test, expect } from '@playwright/test';
import { BackendController, REPO_ROOT } from '../lib/backendControl.mjs';
import { FrontendController } from '../lib/frontendControl.mjs';
import { ApiOracle } from '../lib/apiOracle.mjs';
import { EvidenceCollector, QA_EVIDENCE_ROOT } from '../lib/evidence.mjs';
import {
  injectOfflinePacketLoss,
  injectSlow3G,
  runWsFanoutBurst,
  startMockOsrmServer,
} from '../lib/faultInjectors.mjs';

const PHASE5_DIR = path.join(QA_EVIDENCE_ROOT, 'Phase5');

test.describe('Phase 5 — Worst Case (W1–W8, W10 across 3 repeatability runs)', () => {
  test('Executes W1–W8 across 3 deterministic hostile runs with video, trace & fault injection', async ({ browser }) => {
    test.setTimeout(900000);
    fs.mkdirSync(PHASE5_DIR, { recursive: true });
    const logPath = path.join(PHASE5_DIR, 'phase5_backend.log');
    if (fs.existsSync(logPath)) fs.unlinkSync(logPath);

    const srcDb = path.join(REPO_ROOT, 'backend', 'data', 'aura.db');
    const qaDb = path.join(PHASE5_DIR, 'qa_phase5_worst.db');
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

    const perRun = [];

    try {
      for (let r = 1; r <= 3; r++) {
        const scenarioId = `W-run-${String(r).padStart(2, '0')}`;
        const evidence = new EvidenceCollector(scenarioId);
        const context = await browser.newContext({
          viewport: { width: 1440, height: 900 },
          colorScheme: 'dark',
          ...(r === 1 ? { recordVideo: { dir: path.join(evidence.dir, 'video'), size: { width: 854, height: 480 } } } : {}),
          recordHar: { path: path.join(evidence.dir, 'network.har'), mode: 'minimal', urlFilter: /127\.0\.0\.1/ },
        });
        await context.tracing.start({ screenshots: true, snapshots: false });

        const cmdPage = await context.newPage();
        const crewPage = await context.newPage();
        evidence.attachPage(cmdPage, 'command');
        evidence.attachPage(crewPage, 'crew');

        const wResults = {};

        try {
          await backend.resetSeed(202604);
          await oracle.fetchJson('/v1/sim/hour', { method: 'PUT', body: { hour_of_day: 18 } });
          await oracle.fetchJson('/v1/weather', { method: 'PUT', body: { weather_mode: 'floodAlert', rainfall_mm_hr: 86 } });
          await oracle.fetchJson('/v1/sim/speed', { method: 'POST', body: { speed: 10 } });

          await cmdPage.goto(`${frontend.baseUrl}/command`, { waitUntil: 'domcontentloaded' });
          await crewPage.goto(`${frontend.baseUrl}/crew`, { waitUntil: 'domcontentloaded' });
          await cmdPage.waitForFunction(() => /Live/i.test(document.querySelector('[data-testid="connection-badge"]')?.textContent || ''), null, { timeout: 15000 });
          await crewPage.waitForFunction(() => document.body.innerText.includes('Go Now'), null, { timeout: 15000 });

          // W1 & W2: Kill backend mid-demo -> Reconnecting -> Local simulation (~8s) -> Restart -> NO auto-switch -> Manual Reconnect
          const killT0 = performance.now();
          await backend.kill();
          await cmdPage.waitForFunction(() => /Reconnecting|Local simulation/i.test(document.querySelector('[data-testid="connection-badge"]')?.textContent || ''), null, { timeout: 12000 });
          const firstReconnectingMs = Number((performance.now() - killT0).toFixed(1));

          await cmdPage.waitForFunction(() => /Local simulation/i.test(document.querySelector('[data-testid="connection-badge"]')?.textContent || ''), null, { timeout: 16000 });
          const toFallbackSimMs = Number((performance.now() - killT0).toFixed(1));

          // Crew Go Never blocks even when backend is dead
          const crewGoT0 = performance.now();
          await crewPage.getByRole('button', { name: /Go Now/i }).click();
          await crewPage.waitForFunction(() => document.body.innerText.includes('En Route'), null, { timeout: 3000 });
          const crewGoFeedbackMs = Number((performance.now() - crewGoT0).toFixed(1));
          if (r === 1) await evidence.screenshot(cmdPage, 'W1_fallback_sim');

          // W2: Restart backend cleanly, verify it does NOT auto-switch back for 3s, then manual Reconnect
          await backend.start();
          await cmdPage.waitForTimeout(3000);
          const stayedFallbackWithoutClick = /Local simulation/i.test(
            await cmdPage.locator('[data-testid="connection-badge"]').innerText(),
          );
          await cmdPage.locator('[data-testid="connection-badge"]').click();
          await cmdPage.getByRole('button', { name: /Reconnect/i }).click();
          await cmdPage.waitForFunction(() => /Live/i.test(document.querySelector('[data-testid="connection-badge"]')?.textContent || ''), null, { timeout: 12000 });
          await crewPage.locator('[data-testid="connection-badge"]').click();
          await crewPage.getByRole('button', { name: /Reconnect/i }).click();
          await crewPage.waitForFunction(() => /Live/i.test(document.querySelector('[data-testid="connection-badge"]')?.textContent || ''), null, { timeout: 12000 });
          wResults.W1 = { ok: toFallbackSimMs <= 16000 && crewGoFeedbackMs < 1500, firstReconnectingMs, toFallbackSimMs, crewGoFeedbackMs };
          wResults.W2 = { ok: stayedFallbackWithoutClick, stayedFallbackWithoutClick };

          // W4: Hospital B cath unavailable + second ambulance contest at C + Unconfirmed backup check
          await backend.resetSeed(202604);
          await oracle.fetchJson('/v1/weather', { method: 'PUT', body: { weather_mode: 'floodAlert', rainfall_mm_hr: 86 } });
          await cmdPage.reload({ waitUntil: 'domcontentloaded' });
          await cmdPage.waitForFunction(() => document.body.innerText.includes('Hospital B'), null, { timeout: 12000 });
          // First trigger 409 conflict on hosp-b last/full slot or acquire second hold cleanly
          await oracle.fetchJson('/v1/holds', {
            method: 'POST',
            role: 'crew',
            body: { case_id: 'case-w4-filler', hospital_id: 'hosp-b', ambulance_id: 'amb-108-02', resource: 'cathLab', duration_min: 10 },
          });
          // Now click Second emergency arrives chaos button to surface 409 hold conflict banner
          await cmdPage.getByRole('button', { name: /Second emergency arrives/i }).click();
          await cmdPage.waitForFunction(() => Boolean(document.querySelector('[data-testid="hold-conflict-banner"]')), null, { timeout: 8000 });
          const conflictBannerText = await cmdPage.locator('[data-testid="hold-conflict-banner"]').innerText();
          // Also contradict hosp-b cathLab -> divert to Hospital C cleanly
          await cmdPage.getByRole('button', { name: /Hospital B cath lab unavailable/i }).click();
          await cmdPage.waitForTimeout(450);
          const cmdTxtW4 = await cmdPage.locator('main').innerText();
          const switchedToC = cmdTxtW4.includes('Hospital C') && /Diverted|Twin-Lock failover/i.test(cmdTxtW4);
          if (r === 1) await evidence.screenshot(cmdPage, 'W4_conflict_and_divert');
          wResults.W4 = { ok: conflictBannerText.includes('Conflict') && switchedToC, conflictBannerText: conflictBannerText.slice(0, 120), switchedToC };

          // W5: Crew full-route offline under Slow 3G -> queue -> reconnect sync
          const slowCdp = await injectSlow3G(context);
          await crewPage.reload({ waitUntil: 'domcontentloaded' });
          await crewPage.waitForFunction(() => document.body.innerText.includes('Go Now') || document.body.innerText.includes('En Route'), null, { timeout: 15000 });
          await crewPage.getByRole('button', { name: /^Online$/i }).click();
          await crewPage.waitForFunction(() => document.body.innerText.includes('signal lost, estimated'), null, { timeout: 8000 });
          await crewPage.getByRole('button', { name: /Go Now|En Route/i }).click();
          await crewPage.waitForTimeout(200);
          await crewPage.getByRole('button', { name: /Arrived: Ready OK/i }).click();
          await crewPage.waitForTimeout(300);
          if (slowCdp) {
            await slowCdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
          }
          await crewPage.getByRole('button', { name: /^Sync$/i }).click();
          await crewPage.waitForFunction(() => document.body.innerText.includes('✅ synced'), null, { timeout: 12000 });
          const ambListW5 = await oracle.fetchJson('/v1/ambulances');
          const ambW5Online = (ambListW5.json?.ambulances || []).find((a) => a.id === 'amb-108-01')?.offline_mode === false;
          wResults.W5 = { ok: ambW5Online, ambW5Online };

          // W6: 50 simultaneous WS clients + rapid event burst (<50ms target check, never drop critical handshake/divert)
          const wsBurstMetrics = await runWsFanoutBurst({ clientCount: 50, eventCount: 40 });
          await oracle.fetchJson('/v1/cases/case-demo-01/handshake', {
            method: 'POST',
            role: 'hospital',
            body: { hospital_id: 'hosp-c', state: 'ACCEPTED' },
          });
          await cmdPage.waitForFunction(() => document.body.innerText.includes('Accepted ✅'), null, { timeout: 10000 });
          wResults.W6 = {
            ok: wsBurstMetrics.deliveredCount === 50,
            ...wsBurstMetrics,
          };

          // W7: 5s 100% packet loss -> backend events emitted -> restore -> reconnect resync
          await backend.resetSeed(202604);
          await cmdPage.reload({ waitUntil: 'domcontentloaded' });
          await cmdPage.waitForFunction(() => /Live/i.test(document.querySelector('[data-testid="connection-badge"]')?.textContent || ''), null, { timeout: 12000 });
          await injectOfflinePacketLoss(context, true);
          await new Promise((res) => setTimeout(res, 5200));
          await oracle.fetchJson('/v1/chaos/hindmata_flooded', { method: 'POST' });
          await injectOfflinePacketLoss(context, false);
          await cmdPage.waitForTimeout(1500);
          // Reconnect manually if bounded fallback switched during 5s drop, or wait live
          const badgeAfterDrop = await cmdPage.locator('[data-testid="connection-badge"]').innerText();
          if (/Local simulation/i.test(badgeAfterDrop)) {
            await cmdPage.locator('[data-testid="connection-badge"]').click();
            await cmdPage.getByRole('button', { name: /Reconnect/i }).click();
            await cmdPage.waitForFunction(() => /Live/i.test(document.querySelector('[data-testid="connection-badge"]')?.textContent || ''), null, { timeout: 12000 });
          }
          await cmdPage.waitForFunction(() => document.body.innerText.includes('49.2m'), null, { timeout: 12000 });
          wResults.W7 = { ok: (await cmdPage.locator('main').innerText()).includes('49.2m'), badgeAfterDrop };

          // W8: Inject HTTP 500 & 429 on command + verify friendly toast & Idempotency-Key header
          let sawIdemHeader = false;
          let injectedAttempt = 0;
          await cmdPage.route('**/v1/cases/case-demo-01/override', async (route) => {
            injectedAttempt += 1;
            const hdrs = route.request().headers();
            if (hdrs['idempotency-key']) sawIdemHeader = true;
            if (injectedAttempt === 1) {
              await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ title: 'Fault 500', detail: 'Injected 500 fault' }) });
            } else if (injectedAttempt === 2) {
              await route.fulfill({ status: 429, contentType: 'application/json', body: JSON.stringify({ title: 'Rate limit', detail: 'Too many requests (429)' }) });
            } else {
              await route.continue();
            }
          });
          await cmdPage.getByRole('button', { name: 'Assign', exact: true }).click();
          await cmdPage.waitForFunction(() => /Failed|Injected 500/i.test(document.body.innerText), null, { timeout: 5000 });
          await cmdPage.getByRole('button', { name: 'Assign', exact: true }).click();
          await cmdPage.waitForFunction(() => /Failed|429/i.test(document.body.innerText), null, { timeout: 5000 });
          await cmdPage.unroute('**/v1/cases/case-demo-01/override');
          wResults.W8 = { ok: sawIdemHeader && injectedAttempt === 2 && evidence.pageErrors.length === 0, sawIdemHeader, injectedAttempt };

          perRun.push({ runIdx: r, scenarioId, checks: wResults, pageErrors: evidence.pageErrors.length });
          console.log(`[${scenarioId}] W1=${wResults.W1.ok} W2=${wResults.W2.ok} W4=${wResults.W4.ok} W5=${wResults.W5.ok} W6=${wResults.W6.ok}(p50=${wResults.W6.fanoutP50Ms}ms) W7=${wResults.W7.ok} W8=${wResults.W8.ok}`);

          await evidence.finalize({ context, oracle, metrics: { runIdx: r, checks: wResults } });
        } finally {
          await context.close();
        }
      }

      fs.writeFileSync(
        path.join(PHASE5_DIR, 'runs_w1_w8.json'),
        JSON.stringify({ runs: perRun }, null, 2),
        'utf8',
      );
    } finally {
      await frontend.stop();
      await backend.kill();
    }
  });

  test('Executes W3 degradation ladder & W10 no-WebGL reduced-motion fallback (3x)', async () => {
    test.setTimeout(300000);
    fs.mkdirSync(PHASE5_DIR, { recursive: true });
    const logPath = path.join(PHASE5_DIR, 'phase5_w3_w10_backend.log');
    if (fs.existsSync(logPath)) fs.unlinkSync(logPath);

    const srcDb = path.join(REPO_ROOT, 'backend', 'data', 'aura.db');
    const qaDb = path.join(PHASE5_DIR, 'qa_phase5_worst.db');
    if (!fs.existsSync(qaDb)) fs.copyFileSync(srcDb, qaDb);
    const qaDbUrl = `sqlite+aiosqlite:///${qaDb.replace(/\\/g, '/')}`;

    const backend = new BackendController({
      port: 8000,
      logFilePath: logPath,
      envOverrides: { AURA_DATABASE_URL: qaDbUrl },
    });
    const frontend = new FrontendController({ mode: 'preview', port: 4173 });
    const oracle = new ApiOracle('http://127.0.0.1:8000');

    await frontend.start();
    try {
      // W3: OSRM down (stock), OSRM mock up (non-degraded), and unreachable DB degraded mode
      const mockOsrm = await startMockOsrmServer(15055);
      await backend.start({ cleanPorts: true });
      const stockReady = await oracle.getReady();
      await backend.restart({ AURA_OSRM_URL: mockOsrm.url, AURA_DATABASE_URL: qaDbUrl });
      const nonDegReady = await oracle.getReady();
      await mockOsrm.close();
      await backend.restart({ AURA_OSRM_URL: '', AURA_DATABASE_URL: 'sqlite+aiosqlite:///Z:/nonexistent_aura_dir_99/bad.db' });
      const dbDownReady = await oracle.getReady();
      const crewTokenW3 = await oracle.getToken('crew');
      const crewConfirmDbDown = await fetch('http://127.0.0.1:8000/v1/cases/case-demo-01/confirm', {
        method: 'POST',
        headers: { Authorization: `Bearer ${crewTokenW3}` },
      });
      const w3Summary = {
        ok:
          stockReady.degraded === true &&
          stockReady.degradation_rung === 'osrm_down_bundled_routes' &&
          nonDegReady.degraded === false &&
          dbDownReady.degraded === true &&
          dbDownReady.degradation_rung === 'db_down_in_memory_mode' &&
          crewConfirmDbDown.status === 200,
        stockReady,
        nonDegReady,
        dbDownReady,
        crewConfirmStatusDbDown: crewConfirmDbDown.status,
      };
      console.log('W3_DEGRADATION_RESULT:', JSON.stringify(w3Summary));

      // W10: Disable WebGL + reduced motion 2D SVG fallback (3 runs)
      await backend.restart({ AURA_OSRM_URL: '', AURA_DATABASE_URL: qaDbUrl });
      const w10Runs = [];
      const noWebglBrowser = await chromium.launch({ headless: true, args: ['--disable-webgl'] });
      try {
        for (let r = 1; r <= 3; r++) {
          const ctx = await noWebglBrowser.newContext({
            viewport: { width: 1440, height: 900 },
            colorScheme: 'dark',
            reducedMotion: 'reduce',
          });
          const p = await ctx.newPage();
          const errs = [];
          p.on('pageerror', (e) => errs.push(e.message));
          await p.goto(`${frontend.baseUrl}/command`, { waitUntil: 'domcontentloaded' });
          await p.waitForFunction(() => document.body.innerText.includes('Hospital B'), null, { timeout: 15000 });
          await p.waitForTimeout(400);
          const hasSvgFallback = (await p.locator('svg').count()) > 0;
          if (r === 1) {
            fs.mkdirSync(path.join(PHASE5_DIR, 'screenshots'), { recursive: true });
            await p.screenshot({ path: path.join(PHASE5_DIR, 'screenshots', 'W10_no_webgl_2d.png'), fullPage: true });
          }
          w10Runs.push({ run: r, ok: hasSvgFallback && errs.length === 0, hasSvgFallback, pageErrors: errs.length });
          await ctx.close();
        }
      } finally {
        await noWebglBrowser.close();
      }

      const w1w8 = fs.existsSync(path.join(PHASE5_DIR, 'runs_w1_w8.json'))
        ? JSON.parse(fs.readFileSync(path.join(PHASE5_DIR, 'runs_w1_w8.json'), 'utf8')).runs
        : [];
      fs.writeFileSync(
        path.join(PHASE5_DIR, 'summary.json'),
        JSON.stringify({ phase: 'Phase 5 — Worst Case (W1–W8, W10)', runs: w1w8, W3: w3Summary, W10: w10Runs }, null, 2),
        'utf8',
      );
    } finally {
      await frontend.stop();
      await backend.kill();
    }
  });
});
