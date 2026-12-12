import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { chromium } from '@playwright/test';
import { BackendController, REPO_ROOT } from '../lib/backendControl.mjs';
import { FrontendController } from '../lib/frontendControl.mjs';
import { ApiOracle } from '../lib/apiOracle.mjs';
import { QA_EVIDENCE_ROOT } from '../lib/evidence.mjs';

const SOAK_DIR = path.join(QA_EVIDENCE_ROOT, 'W9-soak');
const DURATION_MS = 30 * 60 * 1000; // Literal 30-minute wall-clock soak (1,800,000 ms)
const SAMPLE_INTERVAL_MS = 60 * 1000; // Check every 1 minute (30+ samples)

function checkCapacity(payload) {
  const hospitals = Array.isArray(payload?.hospitals) ? payload.hospitals : [];
  const holds = Array.isArray(payload?.holds) ? payload.holds : [];
  const viol = [];
  for (const h of hospitals) {
    const capMap = h.capacity ?? {};
    const useMap = h.confirmedUse ?? {};
    for (const [res, capVal] of Object.entries(capMap)) {
      const cap = Number(capVal ?? 0);
      const used = Number(useMap[res] ?? 0);
      const nonOverrideActive = holds.filter(
        (hd) =>
          hd.hospitalId === h.id &&
          hd.resource === res &&
          hd.status === 'active' &&
          !hd.override,
      ).length;
      if (used + nonOverrideActive > cap) {
        viol.push(`${h.id}.${res}: used=${used} + holds=${nonOverrideActive} > cap=${cap}`);
      }
    }
  }
  return viol;
}

function getBackendRssMb(pid) {
  if (!pid) return null;
  try {
    if (process.platform === 'win32') {
      const out = execSync(
        `powershell -NoProfile -Command "(Get-Process -Id ${pid} -ErrorAction SilentlyContinue).WorkingSet64"`,
        { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
      ).trim();
      const bytes = Number(out);
      return Number.isFinite(bytes) && bytes > 0 ? Number((bytes / (1024 * 1024)).toFixed(2)) : null;
    }
  } catch {
    return null;
  }
  return null;
}

async function main() {
  fs.mkdirSync(SOAK_DIR, { recursive: true });
  const logPath = path.join(SOAK_DIR, 'w9_backend.log');
  if (fs.existsSync(logPath)) fs.unlinkSync(logPath);
  const samplesPath = path.join(SOAK_DIR, 'samples.jsonl');
  if (fs.existsSync(samplesPath)) fs.unlinkSync(samplesPath);

  const srcDb = path.join(REPO_ROOT, 'backend', 'data', 'aura.db');
  const qaDb = path.join(SOAK_DIR, 'qa_w9_soak.db');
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

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark' });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');

  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });

  const samples = [];
  const invariantViolations = [];
  const startedAtMs = Date.now();
  const chaosActions = ['hindmata_flooded', 'second_emergency', 'hospital_b_cath_unavailable', 'all_silent'];

  try {
    await backend.resetSeed(202604);
    await page.goto(`${frontend.baseUrl}/command`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => document.body.innerText.includes('Hospital B'), null, { timeout: 15000 });

    let step = 0;
    while (true) {
      const now = Date.now();
      const elapsedMs = now - startedAtMs;

      // Trigger varied traffic + chaos perturbations each minute cleanly
      if (step > 0) {
        if (step % 5 === 0) {
          await backend.resetSeed(202604 + step);
        } else {
          const ev = chaosActions[step % chaosActions.length];
          await oracle.fetchJson(`/v1/chaos/${ev}`, { method: 'POST' });
          await oracle.fetchJson('/v1/cases', {
            method: 'POST',
            body: {
              condition: step % 2 === 0 ? 'stroke' : 'cardiac',
              location_name: `Soak-${step}`,
              lat: 19.017 + (step % 5) * 0.01,
              lng: 72.842 + (step % 4) * 0.01,
              severity: 'critical',
            },
          });
          await oracle.getRecommend('case-demo-01');
        }
        await new Promise((r) => setTimeout(r, 400));
      }

      const [stats, audit, simState, perfMetrics] = await Promise.all([
        oracle.getAdminStats(),
        oracle.getAuditVerify(),
        oracle.getSimState(),
        cdp.send('Performance.getMetrics'),
      ]);

      const jsHeapMetric = perfMetrics.metrics.find((m) => m.name === 'JSHeapUsedSize');
      const jsHeapMb = jsHeapMetric ? Number((jsHeapMetric.value / (1024 * 1024)).toFixed(2)) : null;
      const backendRssMb = getBackendRssMb(backend.proc?.pid);
      const capViol = checkCapacity(simState?.syncable_state?.payload);
      const auditOk = audit?.ok === true && audit?.first_break_seq === null;

      if (!auditOk) invariantViolations.push(`min=${step}: audit chain failed ${JSON.stringify(audit)}`);
      if (capViol.length > 0) invariantViolations.push(`min=${step}: ${capViol.join('; ')}`);

      const sample = {
        minute: step,
        elapsedSec: Math.round(elapsedMs / 1000),
        timestamp: new Date().toISOString(),
        auditOk,
        checkedEvents: audit?.checked ?? null,
        capViolations: capViol,
        activeCases: simState?.syncable_state?.payload?.cases?.length ?? null,
        backendRssMb,
        browserJsHeapMb: jsHeapMb,
        pageErrorsCount: pageErrors.length,
        decisionsTotal: stats?.total_cases ?? null,
      };
      samples.push(sample);
      fs.appendFileSync(samplesPath, `${JSON.stringify(sample)}\n`, 'utf8');
      console.log(
        `[W9 t=${sample.minute}m/${Math.round(elapsedMs / 1000)}s] audit=${auditOk} capViol=${capViol.length} rss=${backendRssMb}MB heap=${jsHeapMb}MB pageErrs=${pageErrors.length}`,
      );

      if (elapsedMs >= DURATION_MS) {
        break;
      }

      step += 1;
      const nextTarget = startedAtMs + step * SAMPLE_INTERVAL_MS;
      const sleepMs = Math.max(1000, Math.min(nextTarget, startedAtMs + DURATION_MS) - Date.now());
      await new Promise((r) => setTimeout(r, sleepMs));
    }

    const totalWallMs = Date.now() - startedAtMs;
    const rssVals = samples.map((s) => s.backendRssMb).filter((x) => typeof x === 'number');
    const heapVals = samples.map((s) => s.browserJsHeapMb).filter((x) => typeof x === 'number');
    const rssGrowthMb = rssVals.length >= 2 ? Number((rssVals[rssVals.length - 1] - rssVals[0]).toFixed(2)) : null;
    const heapGrowthMb = heapVals.length >= 2 ? Number((heapVals[heapVals.length - 1] - heapVals[0]).toFixed(2)) : null;

    const summary = {
      scenario: 'W9 — 30-Minute Wall-Clock Chaos Soak',
      ok:
        totalWallMs >= DURATION_MS &&
        invariantViolations.length === 0 &&
        pageErrors.length === 0 &&
        samples.every((s) => s.auditOk),
      startedAt: new Date(startedAtMs).toISOString(),
      finishedAt: new Date().toISOString(),
      totalWallMs,
      totalMinutes: Number((totalWallMs / 60000).toFixed(2)),
      sampleCount: samples.length,
      invariantViolations,
      pageErrorsCount: pageErrors.length,
      consoleErrorsCount: consoleErrors.length,
      memorySummary: {
        backendRssStartMb: rssVals[0] ?? null,
        backendRssEndMb: rssVals[rssVals.length - 1] ?? null,
        backendRssPeakMb: rssVals.length ? Math.max(...rssVals) : null,
        backendRssGrowthMb: rssGrowthMb,
        browserJsHeapStartMb: heapVals[0] ?? null,
        browserJsHeapEndMb: heapVals[heapVals.length - 1] ?? null,
        browserJsHeapPeakMb: heapVals.length ? Math.max(...heapVals) : null,
        browserJsHeapGrowthMb: heapGrowthMb,
      },
      samples,
    };
    fs.writeFileSync(path.join(SOAK_DIR, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');
    console.log(`W9_SOAK_COMPLETE: ok=${summary.ok} wallMin=${summary.totalMinutes} samples=${samples.length} viols=${invariantViolations.length}`);
    if (!summary.ok) process.exitCode = 1;
  } finally {
    await context.close();
    await browser.close();
    await frontend.stop();
    await backend.kill();
  }
}

main().catch((err) => {
  console.error('W9 soak crashed:', err);
  process.exit(1);
});
