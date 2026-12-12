import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { BackendController, REPO_ROOT } from '../lib/backendControl.mjs';
import { FrontendController } from '../lib/frontendControl.mjs';
import { ApiOracle } from '../lib/apiOracle.mjs';
import { EvidenceCollector, QA_EVIDENCE_ROOT } from '../lib/evidence.mjs';
import { verifyGlobalInvariants } from '../lib/invariants.mjs';

const RUN_COUNT = 3;

function percentile(arr, p) {
  if (!arr.length) return null;
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return Number(sorted[idx].toFixed(1));
}

function checkStrictNonOverrideCapacity(simStatePayload) {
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

test.describe('Phase 3 — Average Case (A-series: 3 repeatability runs on working tree)', () => {
  test('Executes A1–A9 across 3 deterministic runs with full Three-Way Oracle & evidence capture', async ({ browser }) => {
    test.setTimeout(900000);

    const runEvidenceDir = path.join(QA_EVIDENCE_ROOT, 'A-series');
    fs.mkdirSync(runEvidenceDir, { recursive: true });
    const backendLogPath = path.join(runEvidenceDir, 'backend.log');
    if (fs.existsSync(backendLogPath)) fs.unlinkSync(backendLogPath);

    // Isolate SQLite into qa/ so backend/data/aura.db remains untouched on disk
    const srcDb = path.join(REPO_ROOT, 'backend', 'data', 'aura.db');
    const qaDb = path.join(runEvidenceDir, 'qa_average.db');
    fs.copyFileSync(srcDb, qaDb);
    const qaDbUrl = `sqlite+aiosqlite:///${qaDb.replace(/\\/g, '/')}`;

    const backend = new BackendController({
      port: 8000,
      logFilePath: backendLogPath,
      envOverrides: { AURA_DATABASE_URL: qaDbUrl },
    });
    const frontend = new FrontendController({ mode: 'preview', port: 4173 });
    const oracle = new ApiOracle('http://127.0.0.1:8000');

    await backend.start();
    await frontend.start();

    const perRunResults = [];
    const allDecisionLatenciesMs = [];
    const allEventToPaintLatenciesMs = [];
    const allWsRatesEps = [];

    try {
      for (let runIdx = 1; runIdx <= RUN_COUNT; runIdx++) {
        const scenarioId = `A-run-${String(runIdx).padStart(2, '0')}`;
        const evidence = new EvidenceCollector(scenarioId);
        const context = await browser.newContext({
          viewport: { width: 1440, height: 900 },
          colorScheme: 'dark',
          recordHar: { path: path.join(evidence.dir, 'network.har'), mode: 'minimal', urlFilter: /127\.0\.0\.1/ },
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
        const aChecks = {};
        const runT0 = Date.now();

        try {
          // Baseline Setup: seed=202604, evening rush (18:00), light rain
          await backend.resetSeed(202604);
          await oracle.fetchJson('/v1/sim/hour', {
            method: 'PUT',
            body: { hour_of_day: 18 },
          });
          await oracle.fetchJson('/v1/weather', {
            method: 'PUT',
            body: { weather_mode: 'lightRain', rainfall_mm_hr: 18.0 },
          });

          const hospitalsMeta = await oracle.getHospitals();
          const personasPresent = [...new Set((hospitalsMeta.hospitals || []).map((h) => h.persona || 'reliable'))];

          await cmdPage.goto(`${frontend.baseUrl}/command`, { waitUntil: 'domcontentloaded' });
          await hospPage.goto(`${frontend.baseUrl}/hospital`, { waitUntil: 'domcontentloaded' });
          await crewPage.goto(`${frontend.baseUrl}/crew`, { waitUntil: 'domcontentloaded' });
          await familyPage.goto(`${frontend.baseUrl}/track/demo-01`, { waitUntil: 'domcontentloaded' });

          await Promise.all([
            cmdPage.waitForFunction(() => /Live/i.test(document.querySelector('[data-testid="connection-badge"]')?.textContent || ''), null, { timeout: 15000 }),
            hospPage.waitForFunction(() => document.body.innerText.includes('Hospital B'), null, { timeout: 15000 }),
            crewPage.waitForFunction(() => document.body.innerText.includes('Go Now'), null, { timeout: 15000 }),
            familyPage.waitForFunction(() => document.body.innerText.includes('Hospital B'), null, { timeout: 15000 }),
          ]);

          // =========================================================================
          // A1: Run 5 concurrent mixed-condition emergencies (stroke, cardiac, trauma, obstetric, breathing)
          // =========================================================================
          const mixedCases = [
            { condition: 'stroke', location_name: 'Dadar TT', lat: 19.0176, lng: 72.8428, severity: 'critical' },
            { condition: 'cardiac', location_name: 'Kurla West', lat: 19.0728, lng: 72.8806, severity: 'critical' },
            { condition: 'trauma', location_name: 'Kurla West (Hospital A)', lat: 19.0764, lng: 72.8861, severity: 'critical' },
            { condition: 'obstetric', location_name: 'Chembur East', lat: 19.0522, lng: 72.9005, severity: 'urgent' },
            { condition: 'breathing', location_name: 'Wadala / Parel', lat: 19.002, lng: 72.841, severity: 'critical' },
          ];

          const a1Latencies = [];
          const createdResponses = await Promise.all(
            mixedCases.map(async (reqBody) => {
              const t0 = performance.now();
              const resp = await oracle.fetchJson('/v1/cases', { method: 'POST', body: reqBody });
              const dt = Number((performance.now() - t0).toFixed(1));
              a1Latencies.push(dt);
              allDecisionLatenciesMs.push(dt);
              return resp;
            }),
          );

          const createdCases = createdResponses.map((r) => r.json?.case).filter(Boolean);
          await cmdPage.waitForFunction(
            () => {
              const text = document.body.innerText;
              return (
                text.includes('Acute Stroke') &&
                text.includes('Major Trauma') &&
                text.includes('Obstetric Emergency') &&
                text.includes('Acute Respiratory Failure')
              );
            },
            null,
            { timeout: 10000 },
          );

          const recommendationsByCondition = {};
          const topHospitalByCondition = {};
          const ineligibleFilteredByCondition = {};
          for (const c of createdCases) {
            const rec = await oracle.getRecommend(c.id);
            const eligibleRows = (rec.ranked || []).filter((r) => r.eligible);
            const ineligibleRows = (rec.ranked || []).filter((r) => !r.eligible);
            recommendationsByCondition[c.condition] = {
              caseId: c.id,
              primaryHospitalId: c.primary_hospital_id,
              backupHospitalId: c.backup_hospital_id,
              eligibleIds: eligibleRows.map((r) => r.hospital_id),
              ineligibleIds: ineligibleRows.map((r) => r.hospital_id),
              topExpectedMin: rec.ranked?.[0]?.expected_time_min ?? null,
            };
            topHospitalByCondition[c.condition] = eligibleRows[0]?.hospital_id ?? null;
            ineligibleFilteredByCondition[c.condition] = ineligibleRows.map((r) => r.hospital_id);
          }

          const stateAfterA1 = await oracle.getSimState();
          const a1CapViolations = checkStrictNonOverrideCapacity(stateAfterA1?.syncable_state?.payload);
          const obstetricExcludesA = ineligibleFilteredByCondition.obstetric?.includes('hosp-a');
          const cardiacExcludesSaturatedB = ineligibleFilteredByCondition.cardiac?.includes('hosp-b');
          const distinctTopHospitals = new Set(Object.values(topHospitalByCondition).filter(Boolean)).size;
          const rankingsDifferSensibly = Boolean(obstetricExcludesA && distinctTopHospitals >= 2 && createdCases.length === 5);

          const a1Ok =
            createdCases.length === 5 &&
            createdCases.every((c) => Boolean(c.primary_hospital_id && c.backup_hospital_id)) &&
            a1CapViolations.length === 0 &&
            rankingsDifferSensibly;
          if (!a1Ok) {
            defects.push(`A1 failed (created=${createdCases.length}, capViol=${JSON.stringify(a1CapViolations)}, obsExclA=${obstetricExcludesA}, cardExclB=${cardiacExcludesSaturatedB}, distinctTop=${distinctTopHospitals})`);
          }
          aChecks.A1 = {
            ok: a1Ok,
            personasPresentFromListEndpoint: personasPresent,
            obstetricExcludesA,
            cardiacExcludesSaturatedB,
            distinctTopHospitals,
            decisionLatenciesMs: a1Latencies,
            a1CapViolations,
            recommendationsByCondition,
          };
          if (runIdx === 1) await evidence.screenshot(cmdPage, 'A1_concurrent_cases');

          // Re-select case-demo-01 cleanly on Command Center for A2-A4
          await cmdPage.getByRole('button', { name: /demo-01/i }).first().click();
          await cmdPage.waitForFunction(() => document.body.innerText.includes('Hospital B'), null, { timeout: 8000 });

          // =========================================================================
          // A2: Slow hospital (Hospital C) replies late; Silent hospital (Hospital A) times out -> UNCONFIRMED
          // =========================================================================
          const explainBeforeA2 = await oracle.getExplain('case-demo-01');
          const cBefore = (explainBeforeA2.explain?.alternatives || []).find((a) => a.hospital_id === 'hosp-c');
          const hospCTokenBefore = cBefore?.readiness_score ?? 80;

          // Wait ~2.2s before slow Hospital C replies NEED_5_MIN then ACCEPTED
          await hospPage.waitForTimeout(2200);
          const hsSlowT0 = performance.now();
          const slowReply1 = await oracle.fetchJson('/v1/cases/case-demo-01/handshake', {
            method: 'POST',
            role: 'hospital',
            body: { hospital_id: 'hosp-c', state: 'NEED_5_MIN' },
          });
          await hospPage.waitForTimeout(400);
          const slowReply2 = await oracle.fetchJson('/v1/cases/case-demo-01/handshake', {
            method: 'POST',
            role: 'hospital',
            body: { hospital_id: 'hosp-c', state: 'ACCEPTED' },
          });
          await cmdPage.waitForFunction(
            () => {
              const rows = document.body.innerText;
              return rows.includes('Hospital C') && rows.includes('Accepted ✅');
            },
            null,
            { timeout: 8000 },
          );
          const slowPaintMs = Number((performance.now() - hsSlowT0).toFixed(1));
          allEventToPaintLatenciesMs.push(slowPaintMs);

          const hospCDetail = await oracle.getHospital('hosp-c');
          const explainAfterSlow = await oracle.getExplain('case-demo-01');
          const cAfter = (explainAfterSlow.explain?.alternatives || []).find((a) => a.hospital_id === 'hosp-c');
          const cScoreUnchanged = (cAfter?.readiness_score ?? 80) === hospCTokenBefore;

          // Find a real PENDING handshake for silent Hospital A directly from A1 createdCases
          const hospACase = createdCases.find(
            (c) => c.primary_hospital_id === 'hosp-a' || c.backup_hospital_id === 'hosp-a',
          );
          let timeoutCaseId = hospACase?.id ?? null;
          if (!timeoutCaseId) {
            // Create a trauma case right on Hospital A coordinates (19.0764, 72.8861) so hosp-a is ranked #1 and gets PENDING handshake
            const silentProbeCase = await oracle.fetchJson('/v1/cases', {
              method: 'POST',
              body: { condition: 'trauma', location_name: 'Kurla West (Near Hosp A)', lat: 19.0764, lng: 72.8861, severity: 'critical' },
            });
            timeoutCaseId = silentProbeCase.json?.case?.id ?? null;
          }
          const wsBeforeTimeoutIdx = evidence.wsFrames.length;
          const timeoutRes = timeoutCaseId
            ? await oracle.fetchJson(`/v1/cases/${timeoutCaseId}/handshake/timeout`, { method: 'POST' })
            : { ok: false, json: {} };

          await cmdPage.waitForFunction(
            () => document.body.innerText.includes('Unconfirmed ⚠️'),
            null,
            { timeout: 8000 },
          );
          const postTimeoutFrames = evidence.wsFrames.slice(wsBeforeTimeoutIdx);
          const hospATimeoutEvent = postTimeoutFrames.find((f) => {
            const inner = f.payload?.payload?.payload ?? f.payload;
            return f.type === 'handshake.unconfirmed' && inner?.hospital_id === 'hosp-a';
          });
          const hospADispatcherAlert = Boolean(
            (hospATimeoutEvent?.payload?.payload?.payload ?? hospATimeoutEvent?.payload)?.dispatcherAlert,
          );
          const hospADetail = await oracle.getHospital('hosp-a');
          const recAfterSilence = await oracle.getRecommend('case-demo-01');
          const aStillSelectableInApi = (recAfterSilence.ranked || []).some((r) => r.hospital_id === 'hosp-a');
          const aOverrideOptionPresent = await cmdPage.locator('#override-hosp option[value="hosp-a"]').count();
          await cmdPage.locator('section[aria-label="Candidate Hospital Rankings & Explanation"]').getByText('Hospital A', { exact: true }).first().click();
          await cmdPage.waitForTimeout(200);
          const aSelectableInUi =
            aOverrideOptionPresent > 0 &&
            (await cmdPage.locator('section[aria-label="Candidate Hospital Rankings & Explanation"]').innerText()).includes('Hospital A');
          // Re-select Hospital B cleanly
          await cmdPage.locator('section[aria-label="Candidate Hospital Rankings & Explanation"]').getByText('Hospital B', { exact: true }).first().click();

          const a2Ok =
            slowReply1.ok &&
            slowReply2.ok &&
            cScoreUnchanged &&
            (hospCDetail.hospital?.responsiveness_stats?.total_n ?? 0) >= 1 &&
            timeoutRes.ok &&
            hospADispatcherAlert &&
            hospADetail.hospital?.responsiveness === 'unconfirmed' &&
            aStillSelectableInApi &&
            aSelectableInUi;
          if (!a2Ok) {
            defects.push(`A2 slow/silent failed (cUnchanged=${cScoreUnchanged}, timeoutCase=${timeoutCaseId}, hsEvt=${hospADispatcherAlert}, hospAResp=${hospADetail.hospital?.responsiveness}, selectable=${aSelectableInUi})`);
          }
          aChecks.A2 = {
            ok: a2Ok,
            slowPaintMs,
            hospCMedianReplyS: hospCDetail.hospital?.responsiveness_stats?.median_reply_s,
            cScoreBefore: hospCTokenBefore,
            cScoreAfter: cAfter?.readiness_score,
            timeoutCaseId,
            hospADispatcherAlertEmitted: hospADispatcherAlert,
            hospAResponsiveness: hospADetail.hospital?.responsiveness,
            aSelectableInUi,
          };
          if (runIdx === 1) await evidence.screenshot(cmdPage, 'A2_slow_and_silent');

          // Re-select case-demo-01 cleanly before A3 and verify its 42.2m baseline shows in ranking panel
          await cmdPage.getByRole('button', { name: /demo-01/i }).first().click();
          await cmdPage.waitForFunction(
            () => {
              const rankText = document.querySelector('[aria-label="Candidate Hospital Rankings & Explanation"]')?.textContent || '';
              return rankText.includes('42.2m');
            },
            null,
            { timeout: 8000 },
          );
          await cmdPage.locator('section[aria-label="Candidate Hospital Rankings & Explanation"]').getByText('Hospital B', { exact: true }).first().click();

          // =========================================================================
          // A3: Mid-run flood event ("Hindmata flooded") cascade across views (~1s)
          // =========================================================================
          const preKpis = await oracle.getKpis();
          const wsBeforeIdx = evidence.wsFrames.length;
          const floodT0 = performance.now();
          await cmdPage.getByRole('button', { name: /Hindmata flooded/i }).click();
          // Wait for flood event cascade to broadcast via WebSocket
          await cmdPage.waitForFunction(
            () => /Monsoon active/i.test(document.body.innerText) || /Flood-Affected Routes\s*\n?\s*[1-9]/i.test(document.body.innerText),
            null,
            { timeout: 8000 },
          );
          const floodEventToPaintMs = Number((performance.now() - floodT0).toFixed(1));
          allEventToPaintLatenciesMs.push(floodEventToPaintMs);
          await cmdPage.waitForTimeout(500);

          const postFloodFrames = evidence.wsFrames.slice(wsBeforeIdx);
          const chaosFrame = postFloodFrames.find((f) => f.type === 'chaos.triggered' && f.cause_id);
          const floodCauseId = chaosFrame?.cause_id ?? null;
          const sameCauseTypes = floodCauseId
            ? [...new Set(postFloodFrames.filter((f) => f.cause_id === floodCauseId).map((f) => f.type))]
            : [];

          // Honest check: did Command Center preserve case-demo-01 (49.2m) OR did hydrateFromSync overwrite selectedCaseId?
          const rankTextImmediate = await cmdPage.locator('section[aria-label="Candidate Hospital Rankings & Explanation"]').innerText();
          const selectedCasePreservedAfterFlood = rankTextImmediate.includes('49.2m');
          if (!selectedCasePreservedAfterFlood) {
            defects.push('S1-04 (Average Multi-Case): hydrateFromSync overwrote local selectedCaseId away from case-demo-01 back to backend world.selected_case_id after Hindmata flooded');
            await cmdPage.getByRole('button', { name: /demo-01/i }).first().click();
            await cmdPage.waitForTimeout(350);
          }

          const recDemoAfterFlood = await oracle.getRecommend('case-demo-01');
          const hospBDemoAfter = (recDemoAfterFlood.ranked || []).find((r) => r.hospital_id === 'hosp-b');
          const api49_2m = Math.abs((hospBDemoAfter?.expected_time_min ?? 0) - 49.2) <= 0.1;
          const rankTextReselected = await cmdPage.locator('section[aria-label="Candidate Hospital Rankings & Explanation"]').innerText();
          const ui49_2mVisibleAfterReselect = rankTextReselected.includes('49.2m');

          const cmdTextAfterFlood = await cmdPage.locator('main').innerText();
          const pnrVisibleAfterFlood = /PNR active|Confirm.*within 3 min|1\.6/i.test(cmdTextAfterFlood);
          const postKpis = await oracle.getKpis();
          const floodKpiDelta = {
            preMeanAura: preKpis.kpis?.find((k) => k.id === 'mean_time_to_treatment')?.value,
            postMeanAura: postKpis.kpis?.find((k) => k.id === 'mean_time_to_treatment')?.value,
            preFloodReroutes: preKpis.kpis?.find((k) => k.id === 'flood_affected_reroutes')?.value,
            postFloodReroutes: postKpis.kpis?.find((k) => k.id === 'flood_affected_reroutes')?.value,
          };
          // Honest check: Command KPI + route + ETA + PNR + timeline group update within ~1s; note whether global Analytics benchmark KPIs change
          const cmdFloodCardChanged = /Flood-Affected Routes\s*\n?\s*[1-9]/i.test(cmdTextAfterFlood) || cmdTextAfterFlood.includes('Monsoon active');
          const a3Ok =
            floodEventToPaintMs <= 1800 &&
            Boolean(floodCauseId) &&
            sameCauseTypes.includes('flood.zone_activated') &&
            sameCauseTypes.includes('ranking.changed') &&
            api49_2m &&
            ui49_2mVisibleAfterReselect &&
            selectedCasePreservedAfterFlood &&
            pnrVisibleAfterFlood &&
            cmdFloodCardChanged;
          if (!a3Ok && selectedCasePreservedAfterFlood) {
            defects.push(`A3 flood cascade issue (paintMs=${floodEventToPaintMs}, cause=${floodCauseId}, types=${sameCauseTypes.join(',')}, pnr=${pnrVisibleAfterFlood}, api49=${api49_2m})`);
          }
          aChecks.A3 = {
            ok: a3Ok,
            floodEventToPaintMs,
            floodCauseId,
            sameCauseTypes,
            apiHospBAfterFloodExpectedMin: hospBDemoAfter?.expected_time_min ?? null,
            selectedCasePreservedAfterFlood,
            ui49_2mVisibleAfterReselect,
            pnrVisibleAfterFlood,
            cmdFloodCardChanged,
            analyticsBenchmarkKpiDelta: floodKpiDelta,
          };
          if (runIdx === 1) await evidence.screenshot(cmdPage, 'A3_hindmata_cascade');

          // =========================================================================
          // A4: Crew goes offline 20s in a tunnel -> queues commands -> reconnects -> syncs once in order
          // =========================================================================
          await crewPage.bringToFront();
          let syncPostCount = 0;
          let syncPayloadCaptured = null;
          crewPage.on('request', (req) => {
            if (req.url().includes('/v1/crew/sync') && req.method() === 'POST') {
              syncPostCount += 1;
              try {
                syncPayloadCaptured = req.postDataJSON();
              } catch {
                // ignore
              }
            }
          });

          // Toggle crew tunnel mode ON
          await crewPage.getByRole('button', { name: /^Online$/i }).click();
          await crewPage.waitForFunction(() => document.body.innerText.includes('signal lost, estimated'), null, { timeout: 8000 });

          // Check whether MapLibre style/layers dynamically render a dashed trail for extrapolated/offline ambulance
          const dashedTrailCheck = await cmdPage.evaluate(() => {
            const offlineMarker = document.body.innerText.includes('📴');
            return { offlineMarkerVisible: offlineMarker };
          });

          // Queue 2 real crew actions while in tunnel offline mode:
          // 1) Go Now -> queues position confirm_go
          // 2) Choose another -> Hospital C -> queues handshake_override
          await crewPage.getByRole('button', { name: /Go Now/i }).click();
          await crewPage.waitForTimeout(250);
          await crewPage.getByRole('button', { name: /Choose another/i }).click();
          await crewPage.waitForTimeout(150);
          await crewPage.getByRole('button', { name: 'Hospital C', exact: true }).click();
          await crewPage.waitForFunction(
            () => {
              const outboxRaw = window.localStorage.getItem('aura-crew-outbox-v1');
              const items = outboxRaw ? JSON.parse(outboxRaw) : [];
              return Array.isArray(items) && items.length >= 2 && /queued \(\d+\)/i.test(document.body.innerText);
            },
            null,
            { timeout: 5000 },
          );

          const queuedBannerText = await crewPage.locator('main').innerText();
          const queuedMatch = queuedBannerText.match(/queued \((\d+)\)/i);
          const queuedDuringTunnel = queuedMatch ? Number(queuedMatch[1]) : 0;

          if (runIdx === 1) await evidence.screenshot(crewPage, 'A4_crew_offline_20s');

          // Hold tunnel outage for full 20 seconds as specified in Section 4 A4
          const offlineHoldStart = Date.now();
          await crewPage.waitForTimeout(20000);
          const offlineHoldDurationMs = Date.now() - offlineHoldStart;
          const ambDuringOffline = await oracle.fetchJson('/v1/ambulances');
          const amb1During = (ambDuringOffline.json?.ambulances || []).find((a) => a.id === 'amb-108-01');

          // Trigger reconnect sync
          const syncBeforePosts = syncPostCount;
          await crewPage.getByRole('button', { name: /^Sync$/i }).click();
          await crewPage.waitForFunction(() => document.body.innerText.includes('✅ synced'), null, { timeout: 10000 });
          await crewPage.waitForTimeout(400);

          const ambAfterSync = await oracle.fetchJson('/v1/ambulances');
          const amb1After = (ambAfterSync.json?.ambulances || []).find((a) => a.id === 'amb-108-01');
          const syncedEvents = syncPayloadCaptured?.events || [];
          const seqs = syncedEvents.map((e) => e.client_seq);
          const strictlyOrdered = seqs.every((v, i) => i === 0 || v > seqs[i - 1]);
          const uniqueKeys = new Set(syncedEvents.map((e) => e.idempotency_key)).size === syncedEvents.length;

          const a4Ok =
            offlineHoldDurationMs >= 19500 &&
            amb1During?.extrapolated === true &&
            queuedDuringTunnel >= 2 &&
            syncPostCount - syncBeforePosts === 1 &&
            strictlyOrdered &&
            uniqueKeys &&
            amb1After?.offline_mode === false;
          if (!a4Ok) {
            defects.push(`A4 tunnel offline/sync issue (holdMs=${offlineHoldDurationMs}, extrap=${amb1During?.extrapolated}, queued=${queuedDuringTunnel}, syncPosts=${syncPostCount - syncBeforePosts}, ordered=${strictlyOrdered})`);
          }
          aChecks.A4 = {
            ok: a4Ok,
            offlineHoldDurationMs,
            extrapolatedDuringTunnel: amb1During?.extrapolated,
            queuedDuringTunnel,
            syncPosts: syncPostCount - syncBeforePosts,
            syncedEventTypes: syncedEvents.map((e) => e.event_type),
            syncedSeqs: seqs,
            strictlyOrdered,
            uniqueKeys,
            dashedTrailCheck,
          };
          if (runIdx === 1) await evidence.screenshot(crewPage, 'A4_crew_synced');

          // =========================================================================
          // A5: Cross-filter: click hospital on map/Analytics & condition bar -> KPIs + grid + active_filters
          // =========================================================================
          // 1) Verify map hospital marker click on /command updates selected hospital
          await cmdPage.bringToFront();
          const mapHospBtn = cmdPage.locator('button[aria-label^="Hospital A, readiness estimate"]').first();
          let mapMarkerClicked = false;
          if (await mapHospBtn.count()) {
            await mapHospBtn.click();
            mapMarkerClicked = true;
          }

          // 2) Navigate to /analytics cleanly on a dedicated page (hospPage stays /hospital or open analyticsPage cleanly)
          const analyticsPage = await context.newPage();
          evidence.attachPage(analyticsPage, 'analytics');
          const apiFilterCalls = [];
          analyticsPage.on('response', async (res) => {
            const url = res.url();
            if (url.includes('/v1/kpis') || url.includes('/v1/analytics/cases') || url.includes('/v1/analytics/charts/')) {
              try {
                const body = await res.json();
                apiFilterCalls.push({ url, active_filters: body.active_filters });
              } catch {
                // ignore
              }
            }
          });

          await analyticsPage.goto(`${frontend.baseUrl}/analytics`, { waitUntil: 'domcontentloaded' });
          await analyticsPage.waitForFunction(() => document.body.innerText.includes('Excel Slicers'), null, { timeout: 15000 });
          await analyticsPage.waitForTimeout(800);

          const beforeFilterText = await analyticsPage.locator('main').innerText();
          // Click Hospital B button in Chart #7 radial gauges
          await analyticsPage.locator('main').getByRole('button', { name: /Hospital B/i }).first().click();
          // Click cardiac Condition slicer button (matches chart filter key `condition`)
          await analyticsPage.locator('main').getByRole('button', { name: /^cardiac$/i }).first().click();
          await analyticsPage.waitForFunction(
            () => {
              const t = document.body.innerText;
              return t.includes('Active filters:') && t.includes('hospitalLabel: Hospital B') && t.includes('condition: cardiac');
            },
            null,
            { timeout: 8000 },
          );
          await analyticsPage.waitForTimeout(500);

          const afterFilterCalls = apiFilterCalls.filter(
            (c) => c.active_filters?.hospital_label === 'Hospital B' && c.active_filters?.condition === 'cardiac',
          );
          const apiKpisFiltered = await oracle.getKpis({ hospital_label: 'Hospital B', condition: 'cardiac' });
          const analyticsMainAfterFilter = await analyticsPage.locator('main').innerText();
          const activeFilterTextMatchesAfterSettle =
            analyticsMainAfterFilter.includes('Active filters:') &&
            analyticsMainAfterFilter.includes('hospitalLabel: Hospital B') &&
            analyticsMainAfterFilter.includes('condition: cardiac');
          const gridRowsSample = await analyticsPage.evaluate(() => {
            const rows = Array.from(document.querySelectorAll('table tbody tr')).slice(0, 5);
            return rows.map((tr) => tr.textContent?.replace(/\s+/g, ' ').trim() || '');
          });
          const gridShowsMismatchedCondition = gridRowsSample.some((txt) => /TRAUMA|STROKE|OBSTETRIC|BREATHING/i.test(txt));
          const clearChipVisible = await analyticsPage.getByRole('button', { name: 'Clear all', exact: true }).isVisible().catch(() => false);
          if (runIdx === 1) await evidence.screenshot(analyticsPage, 'A5_analytics_crossfilter');

          if (clearChipVisible) {
            await analyticsPage.getByRole('button', { name: 'Clear all', exact: true }).click();
          } else {
            await analyticsPage.getByRole('button', { name: /Clear All Slicers/i }).click();
          }
          await analyticsPage.waitForFunction(() => !document.body.innerText.includes('Active filters:'), null, { timeout: 5000 });
          const activeFilterCleared = !(await analyticsPage.locator('main').innerText()).includes('Active filters:');

          if (!activeFilterTextMatchesAfterSettle || gridShowsMismatchedCondition) {
            defects.push(
              `S1-05 (Analytics Cross-Filter Stale Race): after 500ms settle, activeFiltersStillShown=${activeFilterTextMatchesAfterSettle}, gridMismatchedRows=${gridShowsMismatchedCondition} (sample=${gridRowsSample[0] ?? 'none'})`,
            );
          }

          const a5Ok =
            afterFilterCalls.length >= 2 &&
            apiKpisFiltered.active_filters?.hospital_label === 'Hospital B' &&
            apiKpisFiltered.active_filters?.condition === 'cardiac' &&
            activeFilterTextMatchesAfterSettle &&
            !gridShowsMismatchedCondition &&
            clearChipVisible &&
            activeFilterCleared &&
            beforeFilterText !== analyticsMainAfterFilter;
          if (!a5Ok && activeFilterTextMatchesAfterSettle && !gridShowsMismatchedCondition) {
            defects.push(`A5 cross-filter failed (calls=${afterFilterCalls.length}, clearVis=${clearChipVisible}, cleared=${activeFilterCleared})`);
          }
          aChecks.A5 = {
            ok: a5Ok,
            mapMarkerClicked,
            filteredApiResponsesSeen: afterFilterCalls.length,
            apiMatchedCases: apiKpisFiltered.matched_cases,
            activeFilterTextMatchesAfterSettle,
            gridShowsMismatchedCondition,
            gridRowsSample,
            clearChipVisible,
            activeFilterCleared,
          };

          // =========================================================================
          // A6: Benchmark 1,000 cases (3 states, 3 policies, 0/30/70% coverage) + honest adverse outcome
          // =========================================================================
          const benchPage = await context.newPage();
          evidence.attachPage(benchPage, 'benchmark');
          const benchT0 = performance.now();
          await benchPage.goto(`${frontend.baseUrl}/benchmark`, { waitUntil: 'domcontentloaded' });
          await benchPage.waitForFunction(() => document.body.innerText.includes('1000 synthetic cases'), null, { timeout: 15000 });
          const runBenchBtn = benchPage.getByRole('button', { name: /Run 1,000 simulated emergencies/i });
          await runBenchBtn.waitFor({ state: 'visible', timeout: 20000 });
          await benchPage.waitForTimeout(300);
          const benchDurationMs = Number((performance.now() - benchT0).toFixed(1));

          const benchUiText = await benchPage.locator('main').innerText();
          const directBenchRes = await oracle.fetchJson('/v1/benchmark/run', {
            method: 'POST',
            role: 'judge',
            body: { total_cases: 1000, prealert_door_saving_min: 3.0, true_ready_live_prob: 0.84, true_ready_stale_prob: 0.62 },
          });
          const directAuraMean = directBenchRes.json?.policies?.find((p) => p.policy === 'aura')?.meanTimeMin;
          const directNearestMean = directBenchRes.json?.policies?.find((p) => p.policy === 'nearest')?.meanTimeMin;
          const benchMatchesApi =
            Boolean(directAuraMean) &&
            benchUiText.includes(`${directAuraMean}m`) &&
            benchUiText.includes(`${directNearestMean}m`);
          const hasHonestDisclaimer =
            benchUiText.includes('Simulation results. Not real-world outcomes.') &&
            benchUiText.includes('Seed: 202604') &&
            benchUiText.includes('3 city states');

          // Adverse configuration where AURA loses must display unchanged
          await benchPage.getByLabel('Pre-alert door saving minutes').fill('-15');
          await benchPage.getByLabel('True live-feed readiness rate').fill('0.2');
          await benchPage.waitForFunction(() => {
            const t = document.body.innerText;
            return t.includes('-15') && t.includes('0.2');
          }, null, { timeout: 5000 });
          await runBenchBtn.click();
          await benchPage.waitForFunction(() => document.body.innerText.includes('Honest finding:'), null, { timeout: 20000 });
          const adverseShownHonest = (await benchPage.locator('main').innerText()).includes('Honest finding:');

          const a6Ok = benchMatchesApi && hasHonestDisclaimer && adverseShownHonest;
          if (!a6Ok) {
            defects.push(`A6 Benchmark mismatch (matchesApi=${benchMatchesApi}, disclaimer=${hasHonestDisclaimer}, adverse=${adverseShownHonest})`);
          }
          aChecks.A6 = {
            ok: a6Ok,
            benchDurationMs,
            directAuraMean,
            directNearestMean,
            coverageLevels: directBenchRes.json?.coverageStress?.map((c) => c.coveragePct),
            cityStates: directBenchRes.json?.byCityState?.map((b) => b.cityState),
            adverseShownHonest,
          };
          if (runIdx === 1) await evidence.screenshot(benchPage, 'A6_benchmark_1000');
          await analyticsPage.close();
          await benchPage.close();

          // =========================================================================
          // A7: Language (EN -> HI -> MR -> EN) and Theme (Dark -> Light -> Dark) mid-run
          // =========================================================================
          await cmdPage.bringToFront();
          const baselineCaseText = await cmdPage.locator('section[aria-label="Candidate Hospital Rankings & Explanation"]').innerText();
          const baselineEtMatch = baselineCaseText.match(/\d+\.\d+m/);
          const baselineEtSample = baselineEtMatch ? baselineEtMatch[0] : null;

          // Switch to Hindi
          await cmdPage.getByRole('button', { name: 'हि', exact: true }).click();
          await cmdPage.waitForFunction(() => document.body.innerText.includes('कमांड सेंटर'), null, { timeout: 5000 });
          const hiCheck = await cmdPage.evaluate((et) => ({
            overflowPx: document.documentElement.scrollWidth - window.innerWidth,
            hasRawKey: /\bnav\.|\bcontrols\.|\bsafety\./.test(document.body.innerText),
            etPreserved: !et || document.body.innerText.includes(et),
          }), baselineEtSample);

          // Switch to Marathi
          await cmdPage.getByRole('button', { name: 'म', exact: true }).click();
          await cmdPage.waitForFunction(() => document.body.innerText.includes('रुग्णालय कंसोल'), null, { timeout: 5000 });
          const mrCheck = await cmdPage.evaluate((et) => ({
            overflowPx: document.documentElement.scrollWidth - window.innerWidth,
            hasRawKey: /\bnav\.|\bcontrols\.|\bsafety\./.test(document.body.innerText),
            etPreserved: !et || document.body.innerText.includes(et),
          }), baselineEtSample);

          // Toggle Theme Dark -> Light while mid-case
          await cmdPage.locator('button[title*="थीम"], button[aria-label*="थीम"], button[aria-label="Toggle theme"]').first().click();
          await cmdPage.waitForFunction(() => document.documentElement.dataset.theme === 'light', null, { timeout: 5000 });
          const lightCheck = await cmdPage.evaluate((et) => ({
            theme: document.documentElement.dataset.theme,
            overflowPx: document.documentElement.scrollWidth - window.innerWidth,
            etPreserved: !et || document.body.innerText.includes(et),
          }), baselineEtSample);
          if (runIdx === 1) await evidence.screenshot(cmdPage, 'A7_marathi_light_theme');

          // Restore Light -> Dark and Marathi -> EN cleanly
          await cmdPage.locator('button[title*="थीम"], button[aria-label*="थीम"], button[aria-label="Toggle theme"]').first().click();
          await cmdPage.waitForFunction(() => document.documentElement.dataset.theme === 'dark', null, { timeout: 5000 });
          await cmdPage.getByRole('button', { name: 'EN', exact: true }).click();
          await cmdPage.waitForFunction(() => document.body.innerText.includes('Command Center'), null, { timeout: 5000 });

          const a7Ok =
            hiCheck.overflowPx <= 2 &&
            !hiCheck.hasRawKey &&
            hiCheck.etPreserved &&
            mrCheck.overflowPx <= 2 &&
            !mrCheck.hasRawKey &&
            mrCheck.etPreserved &&
            lightCheck.theme === 'light' &&
            lightCheck.overflowPx <= 2 &&
            lightCheck.etPreserved;
          if (!a7Ok) {
            defects.push(`A7 i18n/theme issue: hi=${JSON.stringify(hiCheck)}, mr=${JSON.stringify(mrCheck)}, light=${JSON.stringify(lightCheck)}`);
          }
          aChecks.A7 = { ok: a7Ok, baselineEtSample, hiCheck, mrCheck, lightCheck };

          // =========================================================================
          // A8: Browser reload mid-case on Command and Crew -> restores cleanly without duplicates
          // =========================================================================
          const casesBeforeReload = await oracle.getCases();
          await cmdPage.reload({ waitUntil: 'domcontentloaded' });
          await crewPage.reload({ waitUntil: 'domcontentloaded' });

          await Promise.all([
            cmdPage.waitForFunction(() => /Live/i.test(document.querySelector('[data-testid="connection-badge"]')?.textContent || ''), null, { timeout: 15000 }),
            cmdPage.waitForFunction(() => document.body.innerText.includes('Hospital C'), null, { timeout: 15000 }),
            crewPage.waitForFunction(() => /Live/i.test(document.querySelector('[data-testid="connection-badge"]')?.textContent || ''), null, { timeout: 15000 }),
            crewPage.waitForFunction(() => document.body.innerText.includes('Hospital'), null, { timeout: 15000 }),
          ]);

          const cmdReloadAudit = await cmdPage.evaluate(() => {
            const rankSection = document.querySelector('[aria-label="Candidate Hospital Rankings & Explanation"]');
            const rankText = rankSection?.textContent || '';
            const countOccurrences = (needle) => rankText.split(needle).length - 1;
            return {
              hospAOcc: countOccurrences('Hospital A'),
              hospBOcc: countOccurrences('Hospital B'),
              hospCOcc: countOccurrences('Hospital C'),
              badge: document.querySelector('[data-testid="connection-badge"]')?.textContent?.trim() || '',
            };
          });
          // Verify no hospital duplicated in ranking list (ranking cards are the rows containing 'E[T]')
          const cmdRowCounts = await cmdPage.evaluate(() => {
            const rankSection = document.querySelector('[aria-label="Candidate Hospital Rankings & Explanation"]');
            const rows = Array.from(rankSection?.querySelectorAll('.space-y-2 > div') || []).filter((el) =>
              (el.textContent || '').includes('E[T]'),
            );
            const names = rows.map((r) => (r.textContent?.match(/Hospital [A-Z]|KEM|Sion|Lilavati|Hinduja|Fortis/i) || [''])[0]);
            return {
              rowCount: rows.length,
              uniqueNames: new Set(names.filter(Boolean)).size,
            };
          });
          const casesAfterReload = await oracle.getCases();
          const stateMatchAfterReload = casesBeforeReload.count === casesAfterReload.count;

          const a8Ok =
            cmdRowCounts.rowCount >= 3 &&
            cmdRowCounts.rowCount === cmdRowCounts.uniqueNames &&
            stateMatchAfterReload &&
            /Live/i.test(cmdReloadAudit.badge);
          if (!a8Ok) {
            defects.push(`A8 reload restore issue: rows=${JSON.stringify(cmdRowCounts)}, stateMatch=${stateMatchAfterReload}`);
          }
          aChecks.A8 = { ok: a8Ok, cmdRowCounts, stateMatchAfterReload, cmdBadge: cmdReloadAudit.badge };
          if (runIdx === 1) await evidence.screenshot(cmdPage, 'A8_reloaded_command');

          // =========================================================================
          // A9: Audit chain verify, per-role field redaction scan, backend log PII scan + Invariants
          // =========================================================================
          const auditVerify = await oracle.getAuditVerify();
          const famTrackApi = await oracle.getFamilyTrack('demo-01');
          const famAuditApi = await oracle.getCaseAudit('case-demo-01', 'family');
          const hospAuditApi = await oracle.getCaseAudit('case-demo-01', 'hospital');

          const famStr = JSON.stringify(famTrackApi.json) + JSON.stringify(famAuditApi);
          const famHasForbidden = /(cardiac|stemi|cathLab|playbook|vitals|patient_name|aadhaar|\+91\d{5})/i.test(famStr);
          const backendLogSlice = backend.getLogs();
          const logHasPii = /(patient_name|aadhaar|\+91[\s-]?\d{6,}|rajesh|sharma)/i.test(backendLogSlice);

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

          const finalState = await oracle.getSimState();
          const finalCapViolations = checkStrictNonOverrideCapacity(finalState?.syncable_state?.payload);
          const a9Ok =
            auditVerify.ok === true &&
            auditVerify.first_break_seq === null &&
            !famHasForbidden &&
            !logHasPii &&
            invFam.ok &&
            invCmd.ok &&
            finalCapViolations.length === 0;
          if (!a9Ok) {
            defects.push(`A9 audit/privacy failed (auditOk=${auditVerify.ok}, famForbid=${famHasForbidden}, logPii=${logHasPii}, inv=${JSON.stringify([...invFam.violations, ...invCmd.violations])}, cap=${JSON.stringify(finalCapViolations)})`);
          }

          const runElapsedSec = Math.max(1, (Date.now() - runT0) / 1000);
          const statsEnd = await oracle.getAdminStats();
          const wsRate = Number(((statsEnd.events_total ?? evidence.wsFrames.length) / runElapsedSec).toFixed(2));
          allWsRatesEps.push(wsRate);

          aChecks.A9 = {
            ok: a9Ok,
            auditVerified: auditVerify.ok,
            auditChecked: auditVerify.checked,
            famHasForbidden,
            logHasPii,
            hospAuditEntryCount: hospAuditApi?.entries?.length ?? 0,
            finalCapViolations,
            wsRateEventsPerSec: wsRate,
            globalInvariantsOk: invFam.ok && invCmd.ok,
          };

          perRunResults.push({
            runIdx,
            scenarioId,
            passedAllChecks: defects.length === 0,
            defects,
            checks: aChecks,
          });
          console.log(`[${scenarioId}] completed: passedAll=${defects.length === 0}, defects=${JSON.stringify(defects)}`);

          await evidence.finalize({
            context,
            oracle,
            backendLog: runIdx === RUN_COUNT ? backend.getLogs() : '',
            metrics: { runIdx, defects, checks: aChecks },
          });
        } finally {
          await context.close();
        }
      }

      const passCount = perRunResults.filter((r) => r.passedAllChecks).length;
      const perfSummary = {
        decisionLatencyMs: {
          samples: allDecisionLatenciesMs,
          p50: percentile(allDecisionLatenciesMs, 0.5),
          p95: percentile(allDecisionLatenciesMs, 0.95),
        },
        eventToPaintMs: {
          samples: allEventToPaintLatenciesMs,
          p50: percentile(allEventToPaintLatenciesMs, 0.5),
          p95: percentile(allEventToPaintLatenciesMs, 0.95),
        },
        wsEventRateEventsPerSec: allWsRatesEps,
      };

      fs.writeFileSync(
        path.join(runEvidenceDir, 'summary.json'),
        JSON.stringify(
          {
            phase: 'Phase 3 — Average Case (A1–A9)',
            totalRuns: RUN_COUNT,
            passedRuns: passCount,
            perfSummary,
            runs: perRunResults,
          },
          null,
          2,
        ),
        'utf8',
      );
      console.log(`AVERAGE_SERIES_RESULT: ${passCount}/${RUN_COUNT} | decision_p50=${perfSummary.decisionLatencyMs.p50}ms decision_p95=${perfSummary.decisionLatencyMs.p95}ms | e2p_p50=${perfSummary.eventToPaintMs.p50}ms e2p_p95=${perfSummary.eventToPaintMs.p95}ms`);
    } finally {
      await frontend.stop();
      await backend.kill();
    }
  });
});
