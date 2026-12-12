import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { BackendController, REPO_ROOT } from '../../lib/backendControl.mjs';
import { FrontendController } from '../../lib/frontendControl.mjs';
import { ApiOracle } from '../../lib/apiOracle.mjs';

const PPT_DIR = path.resolve(import.meta.dirname, '..');
const SHOTS_DIR = path.join(PPT_DIR, 'screenshots');
const EVID_DIR = path.join(PPT_DIR, 'evidence');

async function main() {
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  fs.mkdirSync(EVID_DIR, { recursive: true });

  const logPath = path.join(EVID_DIR, 'ppt_capture_backend.log');
  if (fs.existsSync(logPath)) fs.unlinkSync(logPath);

  const srcDb = path.join(REPO_ROOT, 'backend', 'data', 'aura.db');
  const qaDb = path.join(EVID_DIR, 'qa_ppt.db');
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
  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    colorScheme: 'dark',
    deviceScaleFactor: 1,
  });

  const verified = {};
  const reproductions = [];

  try {
    // 1. Collect exact API oracle outputs at Golden Baseline + Post-Flood + 1000-case Benchmark
    await backend.resetSeed(202604);
    const goldenRec = await oracle.getRecommend('case-demo-01');
    const goldenExplain = await oracle.getExplain('case-demo-01');
    const trustProv = (await oracle.fetchJson('/v1/trust/provenance', { role: 'judge' })).json;
    const trustPriv = (await oracle.fetchJson('/v1/trust/privacy', { role: 'judge' })).json;
    const kpisBaseline = await oracle.getKpis();

    const floodResp = (await oracle.fetchJson('/v1/chaos/hindmata_flooded', { method: 'POST' })).json;
    const postFloodRec = await oracle.getRecommend('case-demo-01');
    const postFloodExplain = await oracle.getExplain('case-demo-01');

    await backend.resetSeed(202604);
    const bench1000 = (
      await oracle.fetchJson('/v1/benchmark/run', {
        method: 'POST',
        role: 'judge',
        body: { total_cases: 1000 },
      })
    ).json;
    const benchAdverse = (
      await oracle.fetchJson('/v1/benchmark/run', {
        method: 'POST',
        role: 'judge',
        body: {
          total_cases: 200,
          prealert_door_saving_min: -15.0,
          true_ready_live_prob: 0.2,
          true_ready_stale_prob: 0.62,
        },
      })
    ).json;

    verified.goldenBaseline = {
      seed: 202604,
      ranked: goldenRec.ranked,
      marginToNextBestMin: goldenExplain.explain?.margin_to_next_best_min,
      timeSavedVsNearestMin: goldenExplain.explain?.time_saved_vs_nearest_min,
      formula: goldenExplain.explain?.formula,
      substitutedMath: goldenExplain.explain?.substituted_math,
    };
    verified.hindmataFlooded = {
      seed: 202604,
      emittedEvents: floodResp?.emitted_events,
      ranked: postFloodRec.ranked,
      marginToNextBestMin: postFloodExplain.explain?.margin_to_next_best_min,
      timeSavedVsNearestMin: postFloodExplain.explain?.time_saved_vs_nearest_min,
      substitutedMath: postFloodExplain.explain?.substituted_math,
    };
    verified.benchmark1000 = {
      seed: bench1000.seed,
      totalCases: bench1000.totalCases,
      auraWon: bench1000.auraWon,
      auraDeltaVsNearestMin: bench1000.auraDeltaVsNearestMin,
      policies: bench1000.policies,
      coverageStress: bench1000.coverageStress,
      ablation: bench1000.ablation,
      byCityState: bench1000.byCityState,
      generatorAssumptions: bench1000.generator_assumptions,
    };
    verified.benchmarkAdverse = {
      seed: benchAdverse.seed,
      totalCases: benchAdverse.totalCases,
      auraWon: benchAdverse.auraWon,
      auraDeltaVsNearestMin: benchAdverse.auraDeltaVsNearestMin,
      policies: benchAdverse.policies,
    };
    verified.trustProvenance = trustProv;
    verified.trustPrivacy = trustPriv;
    verified.kpisBaseline = kpisBaseline;

    // 2. Capture Screenshot 1: /command (1920x1080 dark English, Golden + Hindmata flood active, PNR + Explain)
    await backend.resetSeed(202604);
    const page1 = await context.newPage();
    await page1.goto(`${frontend.baseUrl}/command`, { waitUntil: 'domcontentloaded' });
    await page1.waitForFunction(() => document.body.innerText.includes('Hospital B') && document.body.innerText.includes('42.2m'), null, { timeout: 15000 });
    await page1.getByRole('button', { name: /Hindmata flooded/i }).click();
    await page1.waitForFunction(() => document.body.innerText.includes('49.2m') && document.body.innerText.includes('1.6 min'), null, { timeout: 10000 });
    await page1.waitForTimeout(900);
    // Dismiss transient bottom-right toast popups if overlapping UI cards, keeping real app panels clean
    await page1.evaluate(() => {
      document.querySelectorAll('[aria-label="Close notification"], button[title="Dismiss"]').forEach((b) => b.click());
      window.scrollTo(0, 0);
    });
    await page1.waitForTimeout(350);
    const shot1 = path.join(SHOTS_DIR, '01_command_center_flood_pnr_explain.png');
    await page1.screenshot({ path: shot1, fullPage: false });
    reproductions.push({
      file: '01_command_center_flood_pnr_explain.png',
      route: '/command',
      viewport: '1920x1080',
      theme: 'dark',
      language: 'en',
      steps: [
        'Reset seed=202604 (ghatkopar-golden baseline)',
        'Open /command at 1920x1080 dark theme in English',
        'Click "Hindmata flooded" chaos trigger -> Flood Alert 86 mm/h, E[T]=49.2m, PNR active (1.6m margin), Explain Panel visible',
      ],
    });
    await page1.close();

    // 3. Capture Screenshot 2: /hospital (1920x1080 dark English, Accept + separate cathLab resource + Soft-Hold grid + Tiered Privacy)
    await backend.resetSeed(202604);
    const page2 = await context.newPage();
    await page2.goto(`${frontend.baseUrl}/hospital`, { waitUntil: 'domcontentloaded' });
    await page2.waitForFunction(() => document.body.innerText.includes('Hospital B') && document.body.innerText.includes('Cath Lab'), null, { timeout: 15000 });
    await page2.getByRole('button', { name: /^Accept$/i }).first().click();
    await page2.waitForFunction(() => document.body.innerText.includes('Accepted ✅') || document.body.innerText.includes('ACCEPTED'), null, { timeout: 10000 });
    await page2.waitForTimeout(500);
    const shot2 = path.join(SHOTS_DIR, '02_hospital_console_accept_vs_resource.png');
    await page2.screenshot({ path: shot2, fullPage: false });
    reproductions.push({
      file: '02_hospital_console_accept_and_resources.png',
      actualFile: '02_hospital_console_accept_vs_resource.png',
      route: '/hospital',
      viewport: '1920x1080',
      theme: 'dark',
      language: 'en',
      steps: [
        'Reset seed=202604 (Hospital B golden cardiac pre-alert)',
        'Open /hospital at 1920x1080 dark theme in English',
        'Click "Accept" on primary incoming pre-alert -> demonstrates Accept willingness separate from Resource Confirmation & Soft-Hold grid + Tiered Disclosure',
      ],
    });
    await page2.close();

    // 4. Capture Screenshot 3: /benchmark (1920x1080 dark English, 1000-case seeded simulation results)
    await backend.resetSeed(202604);
    const page3 = await context.newPage();
    await page3.goto(`${frontend.baseUrl}/benchmark`, { waitUntil: 'domcontentloaded' });
    await page3.waitForFunction(() => /AURA|Nearest/i.test(document.body.innerText) && document.body.innerText.includes('1,000'), null, { timeout: 15000 });
    await page3.waitForTimeout(900);
    const shot3 = path.join(SHOTS_DIR, '03_benchmark_1000_cases_simulation.png');
    await page3.screenshot({ path: shot3, fullPage: false });
    reproductions.push({
      file: '03_benchmark_1000_cases_simulation.png',
      route: '/benchmark',
      viewport: '1920x1080',
      theme: 'dark',
      language: 'en',
      steps: [
        'Reset seed=202604',
        'Open /benchmark at 1920x1080 dark theme in English',
        'Wait for automatic 1,000-case backend ProcessPool benchmark completion & ECharts rendering',
      ],
    });
    await page3.close();

    verified.screenshots = reproductions;
    verified.finalAuditVerify = await oracle.getAuditVerify();
    fs.writeFileSync(path.join(EVID_DIR, 'verified_runs.json'), JSON.stringify(verified, null, 2), 'utf8');
    console.log('PPT_CAPTURE_OK:', reproductions.map((r) => r.actualFile || r.file));
  } finally {
    await context.close();
    await browser.close();
    await frontend.stop();
    await backend.kill();
  }
}

main().catch((err) => {
  console.error('PPT capture failed:', err);
  process.exit(1);
});
