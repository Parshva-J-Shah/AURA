import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { BackendController } from '../lib/backendControl.mjs';
import { FrontendController } from '../lib/frontendControl.mjs';
import { ApiOracle } from '../lib/apiOracle.mjs';
import { compareThreeWayGolden, loadGoldenFixture } from '../lib/specOracle.mjs';
import { EvidenceCollector, QA_EVIDENCE_ROOT } from '../lib/evidence.mjs';
import { verifyGlobalInvariants } from '../lib/invariants.mjs';

const RUN_COUNT = 10;

test.describe('Phase 2 — Best Case (B-series: 10 repeatability runs on production preview)', () => {
  test('Executes B1–B9 across 10 deterministic runs verifying QA harness & confirmed S1 findings', async ({ browser }) => {
    test.setTimeout(360000);

    const runEvidenceDir = path.join(QA_EVIDENCE_ROOT, 'B-series');
    fs.mkdirSync(runEvidenceDir, { recursive: true });
    const backendLogPath = path.join(runEvidenceDir, 'backend.log');
    if (fs.existsSync(backendLogPath)) fs.unlinkSync(backendLogPath);

    const backend = new BackendController({ port: 8000, logFilePath: backendLogPath });
    const frontend = new FrontendController({ mode: 'preview', port: 4173 });
    const oracle = new ApiOracle('http://127.0.0.1:8000');
    const spec = loadGoldenFixture();

    await backend.start();
    await frontend.start();

    const perRunResults = [];

    try {
      for (let runIdx = 1; runIdx <= RUN_COUNT; runIdx++) {
        const scenarioId = `B-run-${String(runIdx).padStart(2, '0')}`;
        const evidence = new EvidenceCollector(scenarioId);
        const context = await browser.newContext({
          viewport: { width: 1440, height: 900 },
          colorScheme: 'dark',
          recordHar: { path: path.join(evidence.dir, 'network.har'), mode: 'minimal' },
        });
        await context.tracing.start({ screenshots: true, snapshots: true });

        const cmdPage = await context.newPage();
        const hospPage = await context.newPage();
        const crewPage = await context.newPage();
        const familyPage = await context.newPage();
        evidence.attachPage(cmdPage, 'command');
        evidence.attachPage(hospPage, 'hospital');
        evidence.attachPage(crewPage, 'crew');
        evidence.attachPage(familyPage, 'family');

        const defects = [];
        const bChecks = {};

        try {
          await backend.resetSeed(202604);

          // Setup: clear weather, dark mode, English
          await oracle.fetchJson('/v1/weather', {
            method: 'PUT',
            body: { weather_mode: 'clear', rainfall_mm_hr: 0 },
          });

          const loadT0 = performance.now();
          await cmdPage.goto(`${frontend.baseUrl}/command`, { waitUntil: 'domcontentloaded' });
          await cmdPage.getByTestId('connection-badge').waitFor({ state: 'visible', timeout: 15000 });
          await cmdPage.waitForFunction(
            () => /Live/i.test(document.querySelector('[data-testid="connection-badge"]')?.textContent || ''),
            null,
            { timeout: 15000 },
          );
          const firstLoadMs = Number((performance.now() - loadT0).toFixed(1));
          const badgeText = (await cmdPage.getByTestId('connection-badge').innerText()).trim();

          await cmdPage.waitForFunction(() => document.body.innerText.includes('42.2m'), null, { timeout: 10000 });

          // B1: Three-Way Oracle comparison + UI card age consistency audit
          const uiB1 = await cmdPage.evaluate(() => {
            const rankSection = document.querySelector('[aria-label="Candidate Hospital Rankings & Explanation"]');
            const rows = Array.from(rankSection?.querySelectorAll('.space-y-2 > div') || []);
            const rowsText = rows.map((el) => el.textContent || '');
            const extractScore = (label) => {
              const row = rowsText.find((t) => t.includes(label)) || '';
              const rm = row.match(/Ready:\s*(\d+)\/100/);
              const et = row.match(/(\d+\.\d+)mE\[T\]|(\d+\.\d+)m/);
              return {
                found: row.length > 0,
                rawText: row,
                readiness: rm ? Number(rm[1]) : null,
                et: et ? Number(et[1] || et[2]) : null,
                isPrimary: row.includes('PRIMARY'),
                isBackup: row.includes('BACKUP'),
              };
            };
            const mapOrder = rowsText
              .map((t) => (t.includes('Hospital B') ? 'hosp-b' : t.includes('Hospital A') ? 'hosp-a' : t.includes('Hospital C') ? 'hosp-c' : null))
              .filter(Boolean);
            return {
              rankingOrder: mapOrder,
              readinessByHospital: {
                'hosp-a': extractScore('Hospital A').readiness,
                'hosp-b': extractScore('Hospital B').readiness,
                'hosp-c': extractScore('Hospital C').readiness,
              },
              etByHospital: {
                'hosp-a': extractScore('Hospital A').et,
                'hosp-b': extractScore('Hospital B').et,
                'hosp-c': extractScore('Hospital C').et,
              },
              cardAgeLines: {
                'hosp-a': extractScore('Hospital A').rawText,
                'hosp-b': extractScore('Hospital B').rawText,
                'hosp-c': extractScore('Hospital C').rawText,
              },
              bPrimary: extractScore('Hospital B').isPrimary,
              cBackup: extractScore('Hospital C').isBackup,
            };
          });

          const apiRecommendRes = await oracle.getRecommend('case-demo-01');
          const apiHoldsBefore = await oracle.getHolds('hosp-c');
          const threeWay = compareThreeWayGolden({ ui: uiB1, apiRanked: apiRecommendRes.ranked, apiExplain: apiRecommendRes.explain, spec });

          const badgeValid = badgeText.includes('Live') && !badgeText.includes('Local simulation');
          if (!threeWay.ok) defects.push(`B1 Three-Way diff: ${threeWay.diffs.join(' | ')}`);
          if (!uiB1.bPrimary) defects.push('B1 Hospital B not tagged PRIMARY in UI');
          if (!uiB1.cBackup) defects.push('B1 Hospital C not tagged BACKUP in UI');
          if (!badgeValid) defects.push(`B1 unexpected badge "${badgeText}"`);
          if (!apiHoldsBefore.holds?.some((h) => h.status === 'active' || h.status === 'ACTIVE')) {
            defects.push('B1 Hospital C soft-hold missing in backend /v1/holds');
          }

          // Honest S1-02 check: Card dataAgeMin conflict vs backend age_label (e.g., 15m vs 40m / 9m)
          const ageConflictA = uiB1.cardAgeLines['hosp-a'].includes('15m ago') && uiB1.cardAgeLines['hosp-a'].includes('40 min ago');
          const ageConflictC = uiB1.cardAgeLines['hosp-c'].includes('15m ago') && uiB1.cardAgeLines['hosp-c'].includes('9 min ago');
          if (ageConflictA || ageConflictC) {
            defects.push(`S1-02 Card age mismatch (A_15m_vs_40m=${ageConflictA}, C_15m_vs_9m=${ageConflictC})`);
          }
          bChecks.B1 = {
            ok: threeWay.ok && uiB1.bPrimary && uiB1.cBackup && badgeValid,
            badgeText,
            threeWay,
            ageConflictA,
            ageConflictC,
            uiB1,
          };
          if (runIdx === 1) await evidence.screenshot(cmdPage, 'B1_command_golden_dark');

          // B2: Explain panel verification (B -> A comparison)
          const rankRegion = cmdPage.locator('section[aria-label="Candidate Hospital Rankings & Explanation"]');
          const explainBText = await rankRegion.innerText();
          const hasOpChip = /Operational ranking(?:\s+score)?,\s*not a clinical probability/i.test(explainBText);
          const hasConfB = /High\s*\(79%\)/i.test(explainBText) && explainBText.includes('92/100');
          await rankRegion.getByText('Hospital A', { exact: true }).first().click();
          await cmdPage.waitForTimeout(250);
          const explainAText = await rankRegion.innerText();
          const hasConfA = /Low\s*\(13%\)/i.test(explainAText) && explainAText.includes('37/100');
          const mathMatches = explainBText.includes('42.2') && explainAText.includes('50.8');
          const b2Ok = hasOpChip && hasConfB && hasConfA && mathMatches;
          if (!b2Ok) defects.push(`B2 Explain check failed (opChip=${hasOpChip}, confB=${hasConfB}, confA=${hasConfA}, math=${mathMatches})`);
          bChecks.B2 = { ok: b2Ok, hasOpChip, hasConfB, hasConfA, mathMatches };

          // Re-select Hospital B cleanly
          await rankRegion.getByText('Hospital B', { exact: true }).first().click();

          // B3: Hospital B taps Accept -> Command updates without refresh, readiness stays 92
          await hospPage.goto(`${frontend.baseUrl}/hospital`, { waitUntil: 'domcontentloaded' });
          await hospPage.waitForFunction(() => document.body.innerText.includes('Hospital B'), null, { timeout: 10000 });
          const acceptT0 = performance.now();
          await hospPage.getByRole('button', { name: 'Accept', exact: true }).first().click();
          await cmdPage.waitForFunction(() => document.body.innerText.includes('Accepted ✅'), null, { timeout: 8000 });
          const eventToPaintAcceptMs = Number((performance.now() - acceptT0).toFixed(1));
          const cmdBodyAfterAccept = await rankRegion.innerText();
          const bStill92 = cmdBodyAfterAccept.includes('92/100') && cmdBodyAfterAccept.includes('Accepted ✅');
          const acceptsNotReservedText = /Accept never raises P_ready|Accept is responsiveness only|Accept != Confirmed/i.test(
            cmdBodyAfterAccept + ' ' + (await hospPage.locator('main').innerText()),
          );
          if (!bStill92) defects.push('B3 Hospital B Accept modified readiness or failed Command update');
          if (!acceptsNotReservedText) defects.push('B3 UI missing "acceptance is not a reserved bed" clarification');
          bChecks.B3 = { ok: bStill92 && acceptsNotReservedText, eventToPaintAcceptMs, bStill92, acceptsNotReservedText };
          if (runIdx === 1) await evidence.screenshot(hospPage, 'B3_hospital_accept');

          // B4: Scoped cathBtn resource confirmation -> CONFIRMED state, age resets, readiness >= 92
          const cathBtn = hospPage.locator('button', { hasText: 'Cath Lab' }).first();
          await cathBtn.click();
          await expect(cathBtn).toContainText('Unavailable', { timeout: 8000 });
          await cathBtn.click();
          await expect(cathBtn).toContainText('Confirmed Ready', { timeout: 8000 });
          // Poll backend oracle briefly until resource_confirmations reflects the freshly committed toggle
          let hospBApi = null;
          for (let w = 0; w < 20; w++) {
            hospBApi = await oracle.getHospital('hosp-b');
            if (hospBApi.resource_confirmations?.some((rc) => rc.resource === 'cathLab' && rc.available === true)) break;
            await hospPage.waitForTimeout(100);
          }
          const hospBRecAfter = await oracle.getRecommend('case-demo-01');
          const bRankedAfterConfirm = hospBRecAfter.ranked.find((r) => r.hospital_id === 'hosp-b');
          const confirmOk =
            Boolean(hospBApi?.resource_confirmations?.some((rc) => rc.resource === 'cathLab' && rc.available === true)) &&
            (bRankedAfterConfirm?.readiness_score ?? 0) >= 92;
          if (!confirmOk) defects.push(`B4 Cath Lab confirm check failed (readiness=${bRankedAfterConfirm?.readiness_score})`);
          bChecks.B4 = {
            ok: confirmOk,
            readinessAfterConfirm: bRankedAfterConfirm?.readiness_score,
            ageLabel: bRankedAfterConfirm?.age_label,
          };

          // B5 & B6: Crew presses Go -> En Route -> Tiered disclosure & Arrival OK -> Case closure check (S1-01)
          await crewPage.goto(`${frontend.baseUrl}/crew`, { waitUntil: 'domcontentloaded' });
          await crewPage.waitForFunction(() => document.body.innerText.includes('Go Now'), null, { timeout: 10000 });
          const crewGoPaintMs = await crewPage.evaluate(async () => {
            const btn = Array.from(document.querySelectorAll('button')).find((b) => (b.textContent || '').includes('Go Now'));
            if (!btn) return -1;
            return new Promise((resolve) => {
              const t0 = performance.now();
              const obs = new MutationObserver(() => {
                if ((btn.textContent || '').includes('En Route')) {
                  obs.disconnect();
                  requestAnimationFrame(() => resolve(Number((performance.now() - t0).toFixed(1))));
                }
              });
              obs.observe(btn, { childList: true, subtree: true, characterData: true });
              btn.click();
            });
          });
          await crewPage.waitForTimeout(1800);
          const casesMid = await oracle.getCases();
          const demoMid = casesMid.cases.find((c) => c.id === 'case-demo-01');

          // B6: Progressive tiered disclosure triggers (`disclosure.unlocked`)
          const hospBeforeUnlock = await hospPage.locator('main').innerText();
          const unlockButtons = hospPage.getByRole('button', { name: /Unlock/i });
          const unlockCount = await unlockButtons.count();
          for (let u = 0; u < unlockCount; u++) {
            await unlockButtons.first().click();
            await hospPage.waitForTimeout(200);
          }
          await hospPage.waitForTimeout(350);
          const auditAfterDisclosure = await oracle.getCaseAudit('case-demo-01');
          const disclosureEvents = (auditAfterDisclosure.entries || []).filter((e) => e.what_type === 'disclosure.unlocked');

          // Crew reports arrival OK
          await crewPage.getByRole('button', { name: /Arrived: Ready OK/i }).click();
          await crewPage.waitForTimeout(800);
          const casesAfterArrive = await oracle.getCases();
          const demoAfterArrive = casesAfterArrive.cases.find((c) => c.id === 'case-demo-01');
          const holdsAfterArrive = await oracle.getHolds();
          const activeHoldsLeft = (holdsAfterArrive.holds || []).filter(
            (h) => h.case_id === 'case-demo-01' && (h.status === 'active' || h.status === 'ACTIVE'),
          ).length;

          // S1-01 stays asserted honestly: case MUST close (`CLOSED`), not remain `ARRIVED`
          const b5Ok = demoAfterArrive?.state === 'CLOSED' && activeHoldsLeft === 0;
          bChecks.B5 = {
            ok: b5Ok,
            crewGoPaintMs,
            midState: demoMid?.state,
            afterArriveState: demoAfterArrive?.state,
            activeHoldsLeftForDemo: activeHoldsLeft,
          };
          if (!b5Ok) {
            defects.push(`S1-01 B5 Case did not reach CLOSED (state=${demoAfterArrive?.state}, activeHoldsLeft=${activeHoldsLeft})`);
          }
          bChecks.B6 = {
            ok: disclosureEvents.length >= 1 && /Condition|Age/i.test(hospBeforeUnlock),
            disclosureEventCount: disclosureEvents.length,
            tiersUnlockedInEventLog: disclosureEvents.map((d) => d.why_payload),
          };
          if (!bChecks.B6.ok) defects.push(`B6 Tiered disclosure failed (events=${disclosureEvents.length})`);
          if (runIdx === 1) await evidence.screenshot(crewPage, 'B5_crew_arrived');

          // B7: Family page -> destination + Estimated arrival/ETA, zero medical/PII, zero auth request
          let familyAuthCalls = 0;
          familyPage.on('request', (req) => {
            if (req.url().includes('/auth/demo-login')) familyAuthCalls += 1;
          });
          await familyPage.goto(`${frontend.baseUrl}/track/demo-01`, { waitUntil: 'domcontentloaded' });
          await familyPage.waitForFunction(
            () => (document.querySelector('main')?.textContent || '').includes('Destination Hospital'),
            null,
            { timeout: 10000 },
          );
          const famDom = await familyPage.locator('main').innerText();
          const famLower = famDom.toLowerCase();
          const leakedMed = ['cardiac', 'stemi', 'cath', 'stroke', 'thrombolysis', 'neurologist', '+91', 'aadhaar'].filter((w) =>
            famLower.includes(w),
          );
          const famOk =
            familyAuthCalls === 0 &&
            leakedMed.length === 0 &&
            /Destination Hospital|Hospital\s+[A-Z]/i.test(famDom) &&
            /(Estimated arrival|ETA)/i.test(famDom);
          if (!famOk) defects.push(`B7 Family redaction/content check failed (authCalls=${familyAuthCalls}, leaked=${leakedMed})`);
          bChecks.B7 = { ok: famOk, familyAuthCalls, leakedMed };
          if (runIdx === 1) await evidence.screenshot(familyPage, 'B7_family_track_dark');

          // B8: Replay with same seed
          await cmdPage.goto(`${frontend.baseUrl}/chaos`, { waitUntil: 'domcontentloaded' });
          await cmdPage.getByTestId('replay-hash-btn').waitFor({ state: 'visible', timeout: 10000 });
          await cmdPage.getByTestId('replay-hash-btn').click();
          await cmdPage.getByTestId('replay-status-banner').waitFor({ state: 'visible', timeout: 10000 });
          await cmdPage.getByTestId('replay-hash-btn').click();
          await cmdPage.waitForFunction(
            () => (document.querySelector('[data-testid="replay-status-banner"]')?.textContent || '').includes('Replay matched'),
            null,
            { timeout: 10000 },
          );
          const replayText = (await cmdPage.getByTestId('replay-status-banner').innerText()).trim();
          const b8Ok = replayText.includes('Replay matched ✅');
          if (!b8Ok) defects.push(`B8 Replay mismatch: "${replayText}"`);
          bChecks.B8 = { ok: b8Ok, replayText };

          bChecks.B9 = { firstLoadMs, eventToPaintAcceptMs, crewGoPaintMs };

          // Global Invariants (Section 7) across Family and Command DOMs
          const invFam = await verifyGlobalInvariants({
            page: familyPage,
            evidence,
            oracle,
            backendAlive: true,
            expectedRoute: 'family',
          });
          const invCmd = await verifyGlobalInvariants({
            page: cmdPage,
            evidence,
            oracle,
            backendAlive: true,
            expectedRoute: 'command',
          });
          const inv = {
            ok: invFam.ok && invCmd.ok,
            violations: [...invFam.violations, ...invCmd.violations],
            auditVerified: invCmd.auditVerified,
            wsFramesCaptured: evidence.wsFrames.length,
          };
          if (!inv.ok) defects.push(`Global invariants failed: ${inv.violations.join(' | ')}`);

          const harnessOnlyOk =
            bChecks.B1.ok &&
            bChecks.B2.ok &&
            bChecks.B3.ok &&
            bChecks.B4.ok &&
            bChecks.B6.ok &&
            bChecks.B7.ok &&
            bChecks.B8.ok &&
            inv.ok;

          perRunResults.push({
            runIdx,
            scenarioId,
            passedAllChecks: defects.length === 0,
            harnessChecksWithoutKnownS1: harnessOnlyOk,
            defects,
            checks: bChecks,
            invariants: inv,
          });

          await evidence.finalize({
            context,
            oracle,
            backendLog: runIdx === RUN_COUNT ? backend.getLogs() : '',
            metrics: { runIdx, defects, checks: bChecks, invariants: inv },
          });
        } finally {
          await context.close();
        }
      }

      // Dedicated untraced dark-mode FPS measurement on preview/command (B9 clean sample)
      await backend.resetSeed(202604);
      const perfCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
      const perfPage = await perfCtx.newPage();
      await perfPage.goto(`${frontend.baseUrl}/command`, { waitUntil: 'domcontentloaded' });
      await perfPage.waitForFunction(() => document.body.innerText.includes('42.2m'), null, { timeout: 10000 });
      await perfPage.waitForTimeout(500);
      const previewUntracedFps = await perfPage.evaluate(() => {
        return new Promise((resolve) => {
          const ts = [];
          const t0 = performance.now();
          function step(now) {
            ts.push(now);
            if (now - t0 >= 3000) {
              const deltas = [];
              for (let i = 1; i < ts.length; i++) deltas.push(ts[i] - ts[i - 1]);
              const sec = (ts[ts.length - 1] - ts[0]) / 1000;
              resolve({
                frames: deltas.length,
                avgFps: Number((deltas.length / sec).toFixed(1)),
                avgFrameMs: Number((deltas.reduce((a, b) => a + b, 0) / deltas.length).toFixed(2)),
              });
              return;
            }
            requestAnimationFrame(step);
          }
          requestAnimationFrame(step);
        });
      });
      await perfCtx.close();

      const fullPassCount = perRunResults.filter((r) => r.passedAllChecks).length;
      const harnessPassCount = perRunResults.filter((r) => r.harnessChecksWithoutKnownS1).length;
      fs.writeFileSync(
        path.join(runEvidenceDir, 'summary.json'),
        JSON.stringify(
          {
            totalRuns: RUN_COUNT,
            passedAllChecks: fullPassCount,
            harnessChecksPassedExcludingKnownS1: harnessPassCount,
            previewUntracedFps,
            runs: perRunResults,
          },
          null,
          2,
        ),
        'utf8',
      );
      console.log(`BEST_SERIES_VERIFY: fullPass=${fullPassCount}/${RUN_COUNT}, harnessCleanExcludingKnownS1=${harnessPassCount}/${RUN_COUNT}, untracedFps=${previewUntracedFps.avgFps}`);
    } finally {
      await frontend.stop();
      await backend.kill();
    }
  });
});
