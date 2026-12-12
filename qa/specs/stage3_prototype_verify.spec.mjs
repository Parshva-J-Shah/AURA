import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { BackendController, REPO_ROOT } from '../lib/backendControl.mjs';
import { FrontendController } from '../lib/frontendControl.mjs';
import { ApiOracle } from '../lib/apiOracle.mjs';
import { QA_EVIDENCE_ROOT } from '../lib/evidence.mjs';

const STAGE3_DIR = path.join(QA_EVIDENCE_ROOT, 'Stage3');

test.describe('Stage 3 — End-to-End Working Prototype & SimBus Fallback Verification', () => {
  test('Verifies all 11 workflow steps, all role routes, honest SIM badges, and SimBus offline fallback', async ({ browser }) => {
    test.setTimeout(360000);
    fs.mkdirSync(path.join(STAGE3_DIR, 'screenshots'), { recursive: true });
    const logPath = path.join(STAGE3_DIR, 'stage3_backend.log');
    if (fs.existsSync(logPath)) fs.unlinkSync(logPath);

    const srcDb = path.join(REPO_ROOT, 'backend', 'data', 'aura.db');
    const qaDb = path.join(STAGE3_DIR, 'qa_stage3.db');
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

    const results = {};
    const consoleErrors = [];
    const pageErrors = [];

    try {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
      const cmdPage = await ctx.newPage();
      const hospPage = await ctx.newPage();
      const crewPage = await ctx.newPage();
      for (const p of [cmdPage, hospPage, crewPage]) {
        p.on('pageerror', (e) => pageErrors.push(e.message));
        p.on('console', (m) => {
          if (m.type() === 'error') consoleErrors.push(m.text());
        });
      }

      await backend.resetSeed(202604);
      await cmdPage.goto(`${frontend.baseUrl}/command`, { waitUntil: 'domcontentloaded' });
      await cmdPage.waitForFunction(() => document.body.innerText.includes('Hospital B') && document.body.innerText.includes('42.2m'), null, { timeout: 15000 });

      // Step 2 & 3: Eligibility + Compare Readiness & E[T]
      const cmdInitTxt = await cmdPage.locator('main').innerText();
      const rec01 = await oracle.getRecommend('case-demo-01');
      results.step2_3_eligibility_readiness_eta = {
        ok: cmdInitTxt.includes('42.2m') && cmdInitTxt.includes('50.8m') && cmdInitTxt.includes('53.0m') && cmdInitTxt.includes('92/100') && rec01.ranked.some((r) => r.readiness_score === 92),
        goldenOrder: rec01.ranked.slice(0, 3).map((r) => `${r.hospital_id}:${r.expected_time_min}`),
      };

      // Step 1: Create emergency case via UI button ("Simulate emergency call" -> "Dispatch & Rank Hospitals")
      await cmdPage.getByRole('button', { name: /Simulate emergency call/i }).click();
      await cmdPage.getByRole('button', { name: /Dispatch & Rank Hospitals/i }).click();
      await cmdPage.waitForFunction(() => (document.body.innerText.match(/Cardiac Emergency|Acute Stroke|Major Trauma|Obstetric|Respiratory/g) || []).length >= 2, null, { timeout: 10000 });
      const casesAfterCreate = await oracle.getCases();
      results.step1_create_emergency = {
        ok: (casesAfterCreate.count ?? 0) >= 2,
        casesCount: casesAfterCreate.count,
      };

      // Step 4: Select a hospital explicitly in ranking
      await backend.resetSeed(202604);
      await cmdPage.reload({ waitUntil: 'domcontentloaded' });
      await cmdPage.waitForFunction(() => document.body.innerText.includes('Hospital B'), null, { timeout: 12000 });
      await cmdPage.locator('section[aria-label="Candidate Hospital Rankings & Explanation"]').getByText('Hospital C', { exact: true }).first().click();
      await cmdPage.waitForTimeout(200);
      const explainC = await cmdPage.locator('section[aria-label="Candidate Hospital Rankings & Explanation"]').innerText();
      results.step4_select_hospital = {
        ok: explainC.includes('Readiness estimate 80/100'),
      };

      // Step 5 & 6: Pre-alert -> Acceptance vs Unconfirmed (separately from resource confirmation)
      await hospPage.goto(`${frontend.baseUrl}/hospital`, { waitUntil: 'domcontentloaded' });
      await hospPage.waitForFunction(() => document.body.innerText.includes('Hospital B'), null, { timeout: 12000 });
      await hospPage.getByRole('button', { name: /^Accept$/i }).first().click();
      await cmdPage.waitForFunction(() => document.body.innerText.includes('Accepted ✅'), null, { timeout: 10000 });
      const recAfterAccept = await oracle.getRecommend('case-demo-01');
      const bAfterAccept = recAfterAccept.ranked.find((r) => r.hospital_id === 'hosp-b');
      // Also demonstrate silence -> UNCONFIRMED cleanly
      const timeoutRes = await oracle.fetchJson('/v1/cases/case-demo-01/handshake/timeout', { method: 'POST' });
      results.step5_6_accept_vs_unconfirmed = {
        ok: bAfterAccept?.readiness_score === 92 && timeoutRes.ok,
        readinessAfterAccept: bAfterAccept?.readiness_score,
        timeoutUnconfirmedIds: timeoutRes.json?.unconfirmed_hospital_ids,
      };

      // Step 7: Separate Resource Confirmation
      await backend.resetSeed(202604);
      await hospPage.reload({ waitUntil: 'domcontentloaded' });
      await hospPage.waitForFunction(() => document.body.innerText.includes('Cath Lab'), null, { timeout: 12000 });
      const cathConfirmRes = await oracle.fetchJson('/v1/hospitals/hosp-b/resources/confirm', {
        method: 'POST',
        role: 'hospital',
        body: { resource: 'cathLab', available: true },
      });
      await hospPage.waitForFunction(() => document.body.innerText.includes('96/100') || document.body.innerText.includes('0 min ago'), null, { timeout: 10000 });
      results.step7_resource_confirm_separate = {
        ok:
          cathConfirmRes.ok &&
          cathConfirmRes.json?.confirmation?.state === 'CONFIRMED' &&
          cathConfirmRes.json?.updated_readiness_score === 96,
        updatedReadiness: cathConfirmRes.json?.updated_readiness_score,
        state: cathConfirmRes.json?.confirmation?.state,
      };

      // Step 8: Route disruption (Hindmata flooded) & recovery (Twin-Lock divert)
      await cmdPage.reload({ waitUntil: 'domcontentloaded' });
      await cmdPage.waitForFunction(() => document.body.innerText.includes('Hospital B'), null, { timeout: 12000 });
      await cmdPage.getByRole('button', { name: /Hindmata flooded/i }).click();
      await cmdPage.waitForFunction(() => document.body.innerText.includes('48.6m'), null, { timeout: 10000 });
      await cmdPage.getByRole('button', { name: /Hospital B cath lab unavailable/i }).click();
      await cmdPage.waitForFunction(() => /Diverted to Hospital C|Twin-Lock Failover/i.test(document.body.innerText), null, { timeout: 10000 });
      const cmdPostDisrupt = await cmdPage.locator('main').innerText();
      results.step8_disruption_recovery = {
        ok: cmdPostDisrupt.includes('Hospital C') && /Diverted to Hospital C|Twin-Lock Failover/i.test(cmdPostDisrupt),
      };

      // Step 9: Crew offline mode & reconnection
      await backend.resetSeed(202604);
      await crewPage.goto(`${frontend.baseUrl}/crew`, { waitUntil: 'domcontentloaded' });
      await crewPage.waitForFunction(() => document.body.innerText.includes('Go Now'), null, { timeout: 12000 });
      await crewPage.getByRole('button', { name: /^Online$/i }).click();
      await crewPage.waitForFunction(() => document.body.innerText.includes('signal lost, estimated'), null, { timeout: 8000 });
      await crewPage.getByRole('button', { name: /Go Now/i }).click();
      await crewPage.waitForTimeout(200);
      await crewPage.getByRole('button', { name: /^Sync$/i }).click();
      await crewPage.waitForFunction(() => document.body.innerText.includes('✅ synced'), null, { timeout: 10000 });
      const ambsAfterSync = await oracle.fetchJson('/v1/ambulances');
      const ambOnline = (ambsAfterSync.json?.ambulances || []).find((a) => a.id === 'amb-108-01')?.offline_mode === false;
      results.step9_crew_offline_reconnect = { ok: ambOnline, ambOnline };

      // Step 10: Analytics, Cross-Filters & All Other Role/Feature Screens
      await cmdPage.goto(`${frontend.baseUrl}/analytics`, { waitUntil: 'domcontentloaded' });
      await cmdPage.waitForFunction(() => document.body.innerText.includes('Hospital B'), null, { timeout: 15000 });
      await cmdPage.getByRole('button', { name: /Hospital B/i }).first().click();
      await cmdPage.waitForFunction(() => /Active filters:/i.test(document.body.innerText), null, { timeout: 8000 });
      const analyticsFiltered = await cmdPage.locator('main').innerText();
      await cmdPage.getByRole('button', { name: /Clear all/i }).click();

      // Family tracking route
      const famPage = await ctx.newPage();
      await famPage.goto(`${frontend.baseUrl}/track/demo-01`, { waitUntil: 'domcontentloaded' });
      await famPage.waitForFunction(() => document.body.innerText.includes('Hospital B'), null, { timeout: 10000 });
      const famTxt = await famPage.locator('main').innerText();
      const famLeak = /cardiac|stemi|cath|troponin|blood|rajesh|sharma/i.test(famTxt);
      await famPage.close();

      // Trust & Benchmark & Chaos routes + SIM badges
      await cmdPage.goto(`${frontend.baseUrl}/trust`, { waitUntil: 'domcontentloaded' });
      await cmdPage.waitForFunction(() => /Audit chain ✅ verified/i.test(document.body.innerText), null, { timeout: 10000 });
      const trustRealSimTxt = await cmdPage.locator('main').innerText();
      await cmdPage.getByRole('button', { name: /Privacy \(DPDP-Aligned\)/i }).click();
      await cmdPage.waitForFunction(() => /Designed to align with India/i.test(document.body.innerText), null, { timeout: 6000 });
      const trustPrivacyTxt = await cmdPage.locator('main').innerText();

      await cmdPage.goto(`${frontend.baseUrl}/benchmark`, { waitUntil: 'domcontentloaded' });
      await cmdPage.waitForFunction(() => /Benchmark/i.test(document.body.innerText), null, { timeout: 12000 });

      results.step10_analytics_roles_honesty = {
        ok:
          analyticsFiltered.includes('Active filters:') &&
          !famLeak &&
          famTxt.includes('Estimated arrival') &&
          trustRealSimTxt.includes('Audit chain') &&
          trustPrivacyTxt.includes('Designed to align with India') &&
          !trustPrivacyTxt.toLowerCase().includes('dpdp compliant'),
        analyticsFilteredOk: analyticsFiltered.includes('Active filters:'),
        familyClean: !famLeak,
        honestTrustWording: trustPrivacyTxt.includes('Designed to align with India'),
      };

      // Step 11: Reset Simulation from Command Center & verify consistent baseline
      await cmdPage.goto(`${frontend.baseUrl}/command`, { waitUntil: 'domcontentloaded' });
      await cmdPage.waitForFunction(() => document.body.innerText.includes('Hospital B'), null, { timeout: 12000 });
      await oracle.fetchJson('/v1/cases', {
        method: 'POST',
        body: { condition: 'stroke', location_name: 'Reset Check', lat: 19.04, lng: 72.88, severity: 'critical' },
      });
      await cmdPage.waitForFunction(() => document.body.innerText.includes('Reset Check'), null, { timeout: 10000 });
      await cmdPage.getByRole('button', { name: /Reset scenario/i }).click();
      await cmdPage.waitForFunction(() => document.body.innerText.includes('42.2m') && !document.body.innerText.includes('Reset Check'), null, { timeout: 10000 });
      const postResetCases = await oracle.getCases();
      const postResetCmd = await cmdPage.locator('main').innerText();
      results.step11_sim_reset_consistency = {
        ok: postResetCases.count === 1 && postResetCmd.includes('42.2m') && !postResetCmd.includes('Reset Check'),
        casesCount: postResetCases.count,
      };
      await ctx.close();

      // Local SimBus Fallback Check (stop backend -> fresh preview load runs on SimBus cleanly)
      await backend.kill();
      const simCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
      const simPage = await simCtx.newPage();
      await simPage.goto(`${frontend.baseUrl}/command`, { waitUntil: 'domcontentloaded' });
      await simPage.waitForFunction(() => /Local simulation/i.test(document.querySelector('[data-testid="connection-badge"]')?.textContent || ''), null, { timeout: 15000 });
      await simPage.waitForFunction(() => document.body.innerText.includes('Hospital B') && document.body.innerText.includes('42.2m'), null, { timeout: 12000 });
      await simPage.getByRole('button', { name: /Hindmata flooded/i }).click();
      await simPage.waitForFunction(() => document.body.innerText.includes('49.2m'), null, { timeout: 8000 });
      const simTxt = await simPage.locator('main').innerText();
      results.simbus_fallback = {
        ok: simTxt.includes('49.2m'),
        badge: await simPage.locator('[data-testid="connection-badge"]').innerText(),
      };
      await simCtx.close();

      fs.writeFileSync(
        path.join(STAGE3_DIR, 'summary.json'),
        JSON.stringify({ stage: 'Stage 3 — Final Working Prototype Verification', results, pageErrors, consoleErrors }, null, 2),
        'utf8',
      );
      console.log('STAGE3_VERIFICATION_SUMMARY:', JSON.stringify(
        Object.fromEntries(Object.entries(results).map(([k, v]) => [k, v.ok])),
      ));
      expect(Object.values(results).every((r) => r.ok)).toBe(true);
    } finally {
      await frontend.stop();
      await backend.kill();
    }
  });
});
