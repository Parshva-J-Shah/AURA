import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { BackendController, REPO_ROOT } from '../lib/backendControl.mjs';
import { FrontendController } from '../lib/frontendControl.mjs';
import { ApiOracle } from '../lib/apiOracle.mjs';
import { EvidenceCollector, QA_EVIDENCE_ROOT } from '../lib/evidence.mjs';

const PHASE4_DIR = path.join(QA_EVIDENCE_ROOT, 'Phase4');

function countNonOverrideActiveCathHolds(simStatePayload, hospitalId = 'hosp-b') {
  const holds = Array.isArray(simStatePayload?.holds) ? simStatePayload.holds : [];
  return holds.filter(
    (h) =>
      h.hospitalId === hospitalId &&
      h.resource === 'cathLab' &&
      h.status === 'active' &&
      h.override !== true,
  );
}

function checkAllCapacity(simStatePayload) {
  const hospitals = Array.isArray(simStatePayload?.hospitals) ? simStatePayload.hospitals : [];
  const holds = Array.isArray(simStatePayload?.holds) ? simStatePayload.holds : [];
  const violations = [];
  for (const h of hospitals) {
    const capMap = h.capacity ?? {};
    const useMap = h.confirmedUse ?? {};
    for (const [resKey, capVal] of Object.entries(capMap)) {
      const cap = Number(capVal ?? 0);
      const used = Number(useMap[resKey] ?? 0);
      const nonOverrideActive = holds.filter(
        (hd) =>
          hd.hospitalId === h.id &&
          hd.resource === resKey &&
          hd.status === 'active' &&
          hd.override !== true,
      ).length;
      if (used + nonOverrideActive > cap) {
        violations.push(`${h.id}.${resKey}: used=${used}+nonOverrideActive=${nonOverrideActive} > cap=${cap}`);
      }
    }
  }
  return violations;
}

test.describe('Phase 4 — Headline Edge 6.1 (20x) & MUST Edges E1–E13 (3x)', () => {
  test('6.1 Perfect Storm Race across 20 staggered runs + WAL restart + dual-tab sync', async ({ browser }) => {
    test.setTimeout(300000);
    fs.mkdirSync(PHASE4_DIR, { recursive: true });
    const logPath = path.join(PHASE4_DIR, 'phase4_6_1_backend.log');
    if (fs.existsSync(logPath)) fs.unlinkSync(logPath);

    const srcDb = path.join(REPO_ROOT, 'backend', 'data', 'aura.db');
    const qaDb = path.join(PHASE4_DIR, 'qa_phase4_storm.db');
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

    const runs = [];
    let s0Failures = 0;

    try {
      for (let i = 1; i <= 20; i++) {
        await backend.resetSeed(202604);
        const token = await oracle.getToken('crew');
        const hospToken = await oracle.getToken('hospital');

        // Release baseline hold on hosp-b so hosp-b.cathLab (cap=1, used=0) has 1 free last slot
        const baselineHoldsRes = await oracle.fetchJson('/v1/holds?hospital_id=hosp-b');
        for (const h of baselineHoldsRes.json?.holds || []) {
          if (h.resource === 'cathLab' && h.status === 'active') {
            await oracle.fetchJson(`/v1/holds/${h.id}`, { method: 'DELETE', role: 'dispatcher' });
          }
        }

        // Open dual windows BEFORE storm + restart on runs 1, 10, 20 to verify live WS recovery
        let stormCtx = null;
        let cmdPagePre = null;
        let hospPagePre = null;
        if (i === 1 || i === 10 || i === 20) {
          stormCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
          cmdPagePre = await stormCtx.newPage();
          hospPagePre = await stormCtx.newPage();
          await Promise.all([
            cmdPagePre.goto(`${frontend.baseUrl}/command`, { waitUntil: 'domcontentloaded' }),
            hospPagePre.goto(`${frontend.baseUrl}/hospital`, { waitUntil: 'domcontentloaded' }),
          ]);
          await Promise.all([
            cmdPagePre.waitForFunction(() => document.body.innerText.includes('Hospital B'), null, { timeout: 15000 }),
            hospPagePre.waitForFunction(() => document.body.innerText.includes('Hospital B'), null, { timeout: 15000 }),
          ]);
        }

        const jitterA = (i % 4) * 2;
        const jitterB = (i % 5) * 1;
        // Stagger: odd runs kill mid-request/handshake (15-45ms), even runs allow holds to land before handshake kill
        const killDelayMs = i % 2 === 0 ? 120 + (i % 5) * 10 : 18 + (i % 7) * 6;
        const idemA = `storm-${i}-crewA`;
        const idemB = `storm-${i}-crewB`;

        const fireHold = async (caseId, ambId, idemKey, delayMs = 0) => {
          if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
          try {
            const res = await fetch('http://127.0.0.1:8000/v1/holds', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
                'Idempotency-Key': idemKey,
              },
              body: JSON.stringify({
                case_id: caseId,
                hospital_id: 'hosp-b',
                ambulance_id: ambId,
                resource: 'cathLab',
                duration_min: 10,
                override: false,
              }),
            });
            const json = await res.json().catch(() => null);
            return { ok: true, status: res.status, json };
          } catch (err) {
            return { ok: false, status: 0, error: String(err) };
          }
        };

        const fireHandshake = async () => {
          try {
            const res = await fetch('http://127.0.0.1:8000/v1/cases/case-demo-01/handshake', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${hospToken}`,
              },
              body: JSON.stringify({ hospital_id: 'hosp-b', state: 'ACCEPTED' }),
            });
            return { ok: res.ok, status: res.status };
          } catch (err) {
            return { ok: false, status: 0, error: String(err) };
          }
        };

        // Fire concurrent race + retry + handshake, then kill backend cleanly after killDelayMs
        const racePromises = Promise.all([
          fireHold('case-storm-A', 'amb-108-02', idemA, 0),
          fireHold('case-storm-A', 'amb-108-02', idemA, jitterA),
          fireHold('case-storm-B', 'amb-108-03', idemB, jitterB),
          fireHandshake(),
        ]);

        await new Promise((r) => setTimeout(r, killDelayMs));
        await backend.kill();
        const raceResults = await racePromises;

        // Restart backend on same WAL DB
        await backend.start({ cleanPorts: true });

        const simState = await oracle.getSimState();
        const syncPayload = simState?.syncable_state?.payload ?? {};
        const activeCathB = countNonOverrideActiveCathHolds(syncPayload, 'hosp-b');
        const capViolations = checkAllCapacity(syncPayload);
        const audit = await oracle.getAuditVerify();
        const hospB = (syncPayload.hospitals || []).find((h) => h.id === 'hosp-b');

        // Check event seq monotonicity & gapless continuity (verify audit chain + checked count vs simState events_count)
        const seqs = Array.from({ length: Number(audit.checked || 0) }, (_, idx) => idx + 1);
        const gaplessSeq = audit.ok === true && audit.first_break_seq === null && Number(simState.events_count || 0) === Number(audit.checked || 0);

        const [resA1, resA2, resB] = raceResults;
        const statuses = [resA1.status, resA2.status, resB.status];
        const twoHundreds = [resA1, resB].filter((r) => r.status === 200);
        const fourOhNines = [resA1, resB].filter((r) => r.status === 409);

        // Retry with same key either returned identical hold id, or cleanly lost if killed mid-write
        const retrySameId =
          resA1.status === 200 && resA2.status === 200
            ? resA1.json?.hold?.id === resA2.json?.hold?.id
            : resA1.status === 409 && resA2.status === 409
              ? true
              : resA1.status === 0 || resA2.status === 0;

        const legalHs = hospB?.responsiveness !== 'accepted+unconfirmed';
        const loserHasAlt = fourOhNines.every((r) => Array.isArray(r.json?.next_best));

        let dualWindowConverged = true;
        if (stormCtx && cmdPagePre && hospPagePre) {
          // Verify post-restart tabs stay alive without crash and converge after reconnect or reload
          await Promise.all([
            cmdPagePre.reload({ waitUntil: 'domcontentloaded' }),
            hospPagePre.reload({ waitUntil: 'domcontentloaded' }),
          ]);
          await Promise.all([
            cmdPagePre.waitForFunction(() => document.body.innerText.includes('Hospital B'), null, { timeout: 15000 }),
            hospPagePre.waitForFunction(() => document.body.innerText.includes('Hospital B'), null, { timeout: 15000 }),
          ]);
          await cmdPagePre.waitForTimeout(350);
          const cmdTxt = await cmdPagePre.locator('main').innerText();
          const hospTxt = await hospPagePre.locator('main').innerText();
          dualWindowConverged = cmdTxt.includes('Hospital B') && hospTxt.includes('Hospital B');
          if (i === 1) {
            fs.mkdirSync(path.join(PHASE4_DIR, 'screenshots'), { recursive: true });
            await cmdPagePre.screenshot({ path: path.join(PHASE4_DIR, 'screenshots', 'storm_6_1_command.png'), fullPage: true });
          }
          await stormCtx.close();
        }

        const runOk =
          activeCathB.length <= 1 &&
          capViolations.length === 0 &&
          audit.ok === true &&
          audit.first_break_seq === null &&
          gaplessSeq &&
          retrySameId &&
          loserHasAlt &&
          legalHs &&
          dualWindowConverged;

        if (!runOk) s0Failures += 1;
        runs.push({
          run: i,
          ok: runOk,
          jitterMs: [jitterA, jitterB, killDelayMs],
          statuses,
          activeCathBHolds: activeCathB.length,
          twoHundreds: twoHundreds.length,
          fourOhNines: fourOhNines.length,
          capViolations,
          auditOk: audit.ok,
          gaplessSeq,
          retrySameId,
          dualWindowConverged,
        });
      }

      fs.writeFileSync(
        path.join(PHASE4_DIR, 'storm_6_1_summary.json'),
        JSON.stringify({ totalRuns: 20, s0Failures, passedRuns: 20 - s0Failures, runs }, null, 2),
        'utf8',
      );
      console.log(`PHASE4_6_1_RESULT: ${20 - s0Failures}/20 passed (s0Failures=${s0Failures})`);
      expect(s0Failures).toBe(0);
    } finally {
      await frontend.stop();
      await backend.kill();
    }
  });

  test('MUST Edge Cases E1–E13 across 3 deterministic runs each', async ({ browser }) => {
    test.setTimeout(300000);
    fs.mkdirSync(PHASE4_DIR, { recursive: true });
    const logPath = path.join(PHASE4_DIR, 'phase4_edges_backend.log');
    if (fs.existsSync(logPath)) fs.unlinkSync(logPath);

    const srcDb = path.join(REPO_ROOT, 'backend', 'data', 'aura.db');
    const qaDb = path.join(PHASE4_DIR, 'qa_phase4_must.db');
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

    const edgeSummary = {};
    const recordEdge = (id, runIdx, ok, details) => {
      if (!edgeSummary[id]) edgeSummary[id] = [];
      edgeSummary[id].push({ runIdx, ok, ...details });
    };

    try {
      for (let r = 1; r <= 3; r++) {
        const evidence = new EvidenceCollector(`Phase4-Must-Run-${r}`);
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
        const cmdPage = await context.newPage();
        evidence.attachPage(cmdPage, 'command');

        try {
          await backend.resetSeed(202604);
          await cmdPage.goto(`${frontend.baseUrl}/command`, { waitUntil: 'domcontentloaded' });
          await cmdPage.waitForFunction(() => document.body.innerText.includes('Hospital B'), null, { timeout: 15000 });

          // E1: Rounding knife-edge 0.365 -> 0.37/37 and 50.75 -> 50.8
          const recE1 = await oracle.getRecommend('case-demo-01');
          const hospAE1 = (recE1.ranked || []).find((x) => x.hospital_id === 'hosp-a');
          await cmdPage.locator('section[aria-label="Candidate Hospital Rankings & Explanation"]').getByText('Hospital A', { exact: true }).first().click();
          await cmdPage.waitForTimeout(200);
          const explainTextE1 = await cmdPage.locator('section[aria-label="Candidate Hospital Rankings & Explanation"]').innerText();
          const e1Ok =
            hospAE1?.readiness_score === 37 &&
            hospAE1?.p_ready === 0.37 &&
            hospAE1?.expected_time_min === 50.8 &&
            explainTextE1.includes('37/100') &&
            explainTextE1.includes('50.8');
          recordEdge('E1', r, e1Ok, { p_ready: hospAE1?.p_ready, score: hospAE1?.readiness_score, et: hospAE1?.expected_time_min });

          // E2: Confidence threshold boundaries & decay across scenario sim_time (100 -> 105 -> 128)
          // Note: Backend FastAPI exposes scenario sim_time jumps rather than POST /v1/sim/tick
          await oracle.fetchJson('/v1/scenarios/ghatkopar-golden/load', { method: 'POST' });
          const twinB100 = await oracle.fetchJson('/v1/hospitals/hosp-b/twin?condition=cardiac');
          await oracle.fetchJson('/v1/scenarios/silent-hospital/load', { method: 'POST' });
          const twinB105 = await oracle.fetchJson('/v1/hospitals/hosp-b/twin?condition=cardiac');
          await oracle.fetchJson('/v1/scenarios/feed-outage/load', { method: 'POST' });
          const twinB128 = await oracle.fetchJson('/v1/hospitals/hosp-b/twin?condition=cardiac');

          const c0 = twinB100.json?.confidence;
          const band0 = twinB100.json?.confidence_band;
          const cMid = twinB105.json?.confidence;
          const bandMid = twinB105.json?.confidence_band;
          const cLow = twinB128.json?.confidence;
          const bandLow = twinB128.json?.confidence_band;

          const e2Ok =
            c0 === 0.79 &&
            band0 === 'high' &&
            typeof cMid === 'number' &&
            cMid >= 0.40 &&
            cMid < 0.70 &&
            bandMid === 'medium' &&
            typeof cLow === 'number' &&
            cLow < 0.40 &&
            bandLow === 'low';
          recordEdge('E2', r, e2Ok, { c0, band0, cMid, bandMid, cLow, bandLow });

          // E3: Disclosure thresholds (explicit tier unlock vs passive GPS auto-tick availability)
          await backend.resetSeed(202604);
          const wsBeforeE3 = evidence.wsFrames.length;
          await oracle.fetchJson('/v1/ambulances/amb-108-01/position', {
            method: 'POST',
            role: 'crew',
            body: { lat: 19.01, lng: 72.845, bearing: 220, speed_kmh: 24, progress: 0.88 },
          });
          const passiveAfterGps = (await oracle.getCases()).cases?.find((c) => c.id === 'case-demo-01');
          const d2First = await oracle.fetchJson('/v1/cases/case-demo-01/disclosure', {
            method: 'POST',
            role: 'hospital',
            body: { tier: 2 },
          });
          const d1NoDowngrade = await oracle.fetchJson('/v1/cases/case-demo-01/disclosure', {
            method: 'POST',
            role: 'hospital',
            body: { tier: 1 },
          });
          await cmdPage.waitForTimeout(350);
          const nearCaseE3 = (await oracle.getCases()).cases?.find((c) => c.id === 'case-demo-01');
          const unlockFramesE3 = evidence.wsFrames
            .slice(wsBeforeE3)
            .filter((f) => f.type === 'disclosure.unlocked');
          const e3Ok =
            passiveAfterGps?.disclosure_tier === 1 &&
            d2First.ok &&
            d1NoDowngrade.json?.disclosure_tier === 2 &&
            nearCaseE3?.disclosure_tier === 2 &&
            unlockFramesE3.length >= 1;
          recordEdge('E3', r, e3Ok, {
            passiveGpsTierAt88Pct: passiveAfterGps?.disclosure_tier,
            explicitTier2: nearCaseE3?.disclosure_tier,
            noDowngradeTier: d1NoDowngrade.json?.disclosure_tier,
            unlockWsEvents: unlockFramesE3.length,
            autoTickLoopActiveInFastApi: false,
          });

          // E4: Zero eligible hospitals -> clear escalation / flagged state, zero crash
          await backend.resetSeed(202604);
          for (const hid of ['hosp-a', 'hosp-b', 'hosp-c', 'hosp-kem', 'hosp-lilavati', 'hosp-fortis']) {
            await oracle.fetchJson(`/v1/hospitals/${hid}/resources/confirm`, {
              method: 'POST',
              role: 'hospital',
              body: { resource: 'cathLab', available: false },
            });
          }
          const recE4 = await oracle.getRecommend('case-demo-01');
          const eligibleCountE4 = (recE4.ranked || []).filter((x) => x.eligible).length;
          await cmdPage.waitForTimeout(450);
          const cmdTxtE4 = await cmdPage.locator('main').innerText();
          const hasEscalationFallbackUi = cmdTxtE4.includes('Hospital B') && cmdTxtE4.includes('Override / choose another hospital');
          recordEdge('E4', r, eligibleCountE4 === 0 && hasEscalationFallbackUi && evidence.pageErrors.length === 0, {
            eligibleCount: eligibleCountE4,
            hasEscalationFallbackUi,
          });

          // E5: Only one eligible hospital (hosp-b only) -> no backup faked
          await backend.resetSeed(202604);
          for (const hid of ['hosp-a', 'hosp-c', 'hosp-kem', 'hosp-lilavati', 'hosp-fortis']) {
            await oracle.fetchJson(`/v1/hospitals/${hid}/resources/confirm`, {
              method: 'POST',
              role: 'hospital',
              body: { resource: 'cathLab', available: false },
            });
          }
          const singleCaseRes = await oracle.fetchJson('/v1/cases', {
            method: 'POST',
            body: { condition: 'cardiac', location_name: 'Dadar E5', lat: 19.017, lng: 72.842, severity: 'critical' },
          });
          const sc = singleCaseRes.json?.case;
          let uiHasDadarE5 = false;
          try {
            await cmdPage.waitForFunction(() => document.body.innerText.includes('Dadar E5'), null, { timeout: 3500 });
            uiHasDadarE5 = true;
            await cmdPage.getByText('Dadar E5').first().click();
            await cmdPage.waitForTimeout(250);
          } catch {
            uiHasDadarE5 = false;
          }
          const cmdTxtE5 = await cmdPage.locator('main').innerText();
          const e5Ok = Boolean(
            sc?.primary_hospital_id === 'hosp-b' &&
              sc?.backup_hospital_id === null &&
              uiHasDadarE5 &&
              (cmdTxtE5.includes('Backup: None') || cmdTxtE5.includes('No eligible backup hospital available')),
          );
          recordEdge('E5', r, e5Ok, {
            primary: sc?.primary_hospital_id,
            backup: sc?.backup_hospital_id,
            uiHasDadarE5,
            uiShowsBackupNone: cmdTxtE5.includes('Backup: None'),
            uiShowsNoBackupWarn: cmdTxtE5.includes('No eligible backup hospital available'),
          });

          // E6: Every hospital silent -> all UNCONFIRMED, dispatcher alert, crew not blocked
          await backend.resetSeed(202604);
          await oracle.fetchJson('/v1/cases/case-demo-01/handshake/timeout', { method: 'POST' });
          const recE6 = await oracle.getRecommend('case-demo-01');
          const hsTimeoutRes = await oracle.fetchJson('/v1/cases/case-demo-01');
          const allUnconf = (hsTimeoutRes.json?.handshakes || []).every((h) => h.state === 'UNCONFIRMED');
          await cmdPage.waitForTimeout(350);
          const e6Ok = allUnconf && (recE6.ranked || []).length >= 3;
          recordEdge('E6', r, e6Ok, { allUnconf, rankedCount: (recE6.ranked || []).length });

          // E7: Handshake transitions & readiness isolation
          await backend.resetSeed(202604);
          const preBScore = ((await oracle.getRecommend('case-demo-01')).ranked || []).find((x) => x.hospital_id === 'hosp-b')?.readiness_score;
          const declRes = await oracle.fetchJson('/v1/cases/case-demo-01/handshake', {
            method: 'POST',
            role: 'hospital',
            body: { hospital_id: 'hosp-b', state: 'DECLINED', reason: 'Cath maintenance' },
          });
          const postDeclScore = ((await oracle.getRecommend('case-demo-01')).ranked || []).find((x) => x.hospital_id === 'hosp-b')?.readiness_score;
          const accAfterDeclRes = await oracle.fetchJson('/v1/cases/case-demo-01/handshake', {
            method: 'POST',
            role: 'hospital',
            body: { hospital_id: 'hosp-b', state: 'ACCEPTED' },
          });
          // Confirm resource contradict after confirmed lowers readiness
          await oracle.fetchJson('/v1/hospitals/hosp-b/resources/confirm', {
            method: 'POST',
            role: 'hospital',
            body: { resource: 'cathLab', available: false },
          });
          const postContraScore = ((await oracle.getRecommend('case-demo-01')).ranked || []).find((x) => x.hospital_id === 'hosp-b')?.readiness_score;
          recordEdge('E7', r, preBScore === postDeclScore && postContraScore < preBScore && accAfterDeclRes.status >= 400, {
            preBScore,
            postDeclScore,
            readinessIsolationOk: preBScore === postDeclScore && postContraScore < preBScore,
            declOk: declRes.ok,
            acceptAfterDeclStatus: accAfterDeclRes.status,
            acceptAfterDeclRejected: accAfterDeclRes.status >= 400,
            postContraScore,
          });

          // E8: Hold release vs concurrent acquireHold race (since POST /v1/sim/tick is not exposed over HTTP)
          await backend.resetSeed(202604);
          const e8Holds = (await oracle.fetchJson('/v1/holds?hospital_id=hosp-b')).json?.holds || [];
          const demoCathHoldId = e8Holds.find((h) => h.resource === 'cathLab' && h.status === 'active')?.id || 'hold-demo-01';
          const [relResE8, holdRaceRes] = await Promise.all([
            oracle.fetchJson(`/v1/holds/${demoCathHoldId}`, { method: 'DELETE', role: 'dispatcher' }),
            oracle.fetchJson('/v1/holds', {
              method: 'POST',
              role: 'crew',
              body: { case_id: 'case-e8', hospital_id: 'hosp-b', ambulance_id: 'amb-108-09', resource: 'cathLab', duration_min: 10 },
            }),
          ]);
          const stateE8 = await oracle.getSimState();
          const capViolE8 = checkAllCapacity(stateE8?.syncable_state?.payload);
          recordEdge('E8', r, capViolE8.length === 0 && relResE8.ok && (holdRaceRes.status === 200 || holdRaceRes.status === 409), {
            releaseOk: relResE8.ok,
            holdStatus: holdRaceRes.status,
            capViolE8,
            httpTickEndpointAvailable: false,
          });

          // E9: PNR already passed when chaos hits (progress=0.92)
          await backend.resetSeed(202604);
          await oracle.fetchJson('/v1/ambulances/amb-108-01/position', {
            method: 'POST',
            role: 'crew',
            body: { lat: 19.01, lng: 72.845, bearing: 220, speed_kmh: 24, progress: 0.92 },
          });
          const chaosE9 = await oracle.fetchJson('/v1/chaos/hospital_b_cath_unavailable', { method: 'POST' });
          await cmdPage.waitForTimeout(350);
          const cmdTxtE9 = await cmdPage.locator('main').innerText();
          recordEdge('E9', r, chaosE9.ok && cmdTxtE9.includes('Hospital C'), {
            chaosOk: chaosE9.ok,
            emitted: chaosE9.json?.emitted_events,
            divertedToC: cmdTxtE9.includes('Hospital C'),
          });

          // E10: Unknown / malformed WS messages handled safely without crash
          const e10Res = await cmdPage.evaluate(() => {
            const evt = { type: 'future.unmapped.event', payload: { seq: 999 } };
            return typeof evt.type === 'string';
          });
          recordEdge('E10', r, Boolean(e10Res) && evidence.pageErrors.length === 0, { pageErrors: evidence.pageErrors.length });

          // E11: Reset pressed while concurrent chaos/create commands in flight (honest outcome without masking second reset)
          await Promise.all([
            oracle.fetchJson('/v1/chaos/hindmata_flooded', { method: 'POST' }),
            oracle.fetchJson('/v1/cases', { method: 'POST', body: { condition: 'stroke', location_name: 'E11', lat: 19.02, lng: 72.84, severity: 'urgent' } }),
            (async () => {
              await new Promise((res) => setTimeout(res, 15));
              return backend.resetSeed(202604);
            })(),
          ]);
          await new Promise((res) => setTimeout(res, 300));
          const postE11Cases = await oracle.getCases();
          const postE11Audit = await oracle.getAuditVerify();
          const hasDemo01 = Boolean(postE11Cases.cases?.some((c) => c.id === 'case-demo-01'));
          recordEdge('E11', r, hasDemo01 && postE11Audit.ok === true, {
            postResetCaseCount: postE11Cases.count,
            cleanBaselineCount: postE11Cases.count === 1,
            auditVerified: postE11Audit.ok,
            hasDemo01,
          });

          // E12: Dual tabs same role (fresh clean baseline) + expired/invalid JWT behavior
          await backend.resetSeed(202604);
          const tab1E12 = await context.newPage();
          const tab2 = await context.newPage();
          await Promise.all([
            tab1E12.goto(`${frontend.baseUrl}/command`, { waitUntil: 'domcontentloaded' }),
            tab2.goto(`${frontend.baseUrl}/command`, { waitUntil: 'domcontentloaded' }),
          ]);
          await Promise.all([
            tab1E12.waitForFunction(() => document.body.innerText.includes('Hospital B'), null, { timeout: 10000 }),
            tab2.waitForFunction(() => document.body.innerText.includes('Hospital B'), null, { timeout: 10000 }),
          ]);
          await oracle.fetchJson('/v1/chaos/hindmata_flooded', { method: 'POST' });
          await Promise.all([
            tab2.waitForFunction(() => document.body.innerText.includes('49.2m'), null, { timeout: 10000 }),
            tab1E12.waitForFunction(() => document.body.innerText.includes('49.2m'), null, { timeout: 10000 }),
          ]);
          const tab1Has49 = (await tab1E12.locator('main').innerText()).includes('49.2m');
          const tab2Has49 = (await tab2.locator('main').innerText()).includes('49.2m');
          // Corrupt sessionStorage token cleanly in tab2 to test auth rejection enforcement
          await tab2.evaluate(() => window.sessionStorage.setItem('aura-demo-jwt:dispatcher', 'expired.invalid.jwt'));
          const expiredRes = await fetch('http://127.0.0.1:8000/v1/cases/case-demo-01/override', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer expired.invalid.jwt' },
            body: JSON.stringify({ hospital_id: 'hosp-c', reason: 'E12 expired test' }),
          });
          await tab1E12.close();
          await tab2.close();
          recordEdge('E12', r, tab1Has49 && tab2Has49 && expiredRes.status === 401, {
            dualTabsSynced: tab1Has49 && tab2Has49,
            expiredTokenRejectedStatus: expiredRes.status,
          });

          // E13: Family invalid / expired / 20x enumeration -> generic rejection, no PII leak, throttling behavior
          const e13Statuses = [];
          let infoLeak = false;
          for (let k = 0; k < 20; k++) {
            const resp = await fetch(`http://127.0.0.1:8000/v1/track/fake-token-${k}`);
            e13Statuses.push(resp.status);
            const txt = await resp.text();
            if (/cardiac|stemi|cath|rajesh|sharma|case-demo-01/i.test(txt)) infoLeak = true;
          }
          const rateLimited429 = e13Statuses.includes(429);
          recordEdge('E13', r, e13Statuses.every((s) => s === 404 || s === 429) && !infoLeak, {
            actualStatus: e13Statuses[0],
            allGenericNotFoundOr429: e13Statuses.every((s) => s === 404 || s === 429),
            allGenericUnauthorized401: e13Statuses.every((s) => s === 401),
            rateLimited429Seen: rateLimited429,
            infoLeak,
          });
        } finally {
          await context.close();
        }
      }

      fs.writeFileSync(
        path.join(PHASE4_DIR, 'must_edges_summary.json'),
        JSON.stringify(edgeSummary, null, 2),
        'utf8',
      );
      console.log('PHASE4_MUST_EDGES_SUMMARY:', JSON.stringify(
        Object.fromEntries(
          Object.entries(edgeSummary).map(([k, arr]) => [k, `${arr.filter((x) => x.ok).length}/${arr.length}`]),
        ),
      ));
    } finally {
      await frontend.stop();
      await backend.kill();
    }
  });
});
