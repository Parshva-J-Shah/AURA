import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { BackendController } from '../lib/backendControl.mjs';
import { ApiOracle } from '../lib/apiOracle.mjs';
import { QA_EVIDENCE_ROOT } from '../lib/evidence.mjs';

function inspectCapacity(simStatePayload) {
  const payload = simStatePayload?.syncable_state?.payload ?? {};
  const hospitals = Array.isArray(payload.hospitals) ? payload.hospitals : [];
  const holds = Array.isArray(payload.holds) ? payload.holds : [];
  const b = hospitals.find((h) => h.id === 'hosp-b');
  const cap = Number(b?.capacity?.cathLab ?? 0);
  const used = Number(b?.confirmedUse?.cathLab ?? 0);
  const activeHolds = holds.filter(
    (h) => h.hospitalId === 'hosp-b' && h.resource === 'cathLab' && h.status === 'active',
  );
  return {
    cap,
    used,
    activeHoldsCount: activeHolds.length,
    totalCommitted: used + activeHolds.length,
    overbooked: used + activeHolds.length > cap,
    holdIds: activeHolds.map((h) => h.id),
    demoCasePrimary: (payload.cases || []).find((c) => c.id === 'case-demo-01')?.primaryHospitalId ?? null,
    eventsCount: simStatePayload?.events_count ?? null,
  };
}

test.describe('S0-01 Independent Reproduction & Root-Cause Isolation', () => {
  test('Experiments A/B/C: Direct chaos WS-triggered state vs concurrent GET vs serialized replay', async () => {
    test.setTimeout(120000);
    const evidenceDir = path.join(QA_EVIDENCE_ROOT, 'S0-01-repro');
    fs.mkdirSync(evidenceDir, { recursive: true });
    const logPath = path.join(evidenceDir, 'backend.log');
    if (fs.existsSync(logPath)) fs.unlinkSync(logPath);

    const backend = new BackendController({ port: 8000, logFilePath: logPath });
    const oracle = new ApiOracle('http://127.0.0.1:8000');
    await backend.start();

    const expResults = {
      experimentA_wsReactiveOnResourceContradicted: [],
      experimentB_serializedReplayPostState: [],
      experimentC_concurrentPollDuringSingleChaos: [],
    };

    try {
      // =========================================================================
      // EXPERIMENT A: Realistic reactive client (NO Replay UI involved)
      // Open WS listening for `resource.contradicted` or `hospital.twin_updated`
      // Trigger ONE `POST /v1/chaos/hospital_b_cath_unavailable`
      // Immediately fetch `GET /v1/sim/state` upon WS event (exact frontend sync pattern)
      // Repeat 10 times.
      // =========================================================================
      for (let i = 1; i <= 10; i++) {
        await backend.resetSeed(202604);

        const wsObservedSnapshots = [];
        await new Promise((resolve) => {
          const ws = new WebSocket('ws://127.0.0.1:8000/ws?role=dispatcher&format=bus&since_seq=1');
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            try { ws.close(); } catch {}
            resolve();
          };
          const timer = setTimeout(finish, 4000);

          ws.addEventListener('message', async (ev) => {
            const parsed = JSON.parse(String(ev.data));
            const inner = parsed?.payload ?? parsed;
            if (inner?.type === 'resource.contradicted' || inner?.type === 'hospital.twin_updated') {
              const snap = await oracle.getSimState();
              wsObservedSnapshots.push({
                triggerEventType: inner.type,
                triggerSeq: inner.seq,
                ...inspectCapacity(snap),
              });
            }
            if (inner?.type === 'case.diverted') {
              const postSnap = await oracle.getSimState();
              wsObservedSnapshots.push({
                triggerEventType: 'post_case_diverted',
                triggerSeq: inner.seq,
                ...inspectCapacity(postSnap),
              });
              clearTimeout(timer);
              finish();
            }
          });

          ws.addEventListener('open', async () => {
            await fetch('http://127.0.0.1:8000/v1/chaos/hospital_b_cath_unavailable', { method: 'POST' });
          });
        });

        expResults.experimentA_wsReactiveOnResourceContradicted.push({
          trial: i,
          overbookedDuringCascade: wsObservedSnapshots.some((s) => s.overbooked),
          snapshots: wsObservedSnapshots,
        });
      }

      // =========================================================================
      // EXPERIMENT B: Strictly serialized `POST /v1/sim/replay?seed=202604`
      // Tests whether overbooking persists AFTER replay finishes cleanly.
      // Also checks if sim/reset fails to clear `last_replay_chain_tip` (S1-03).
      // =========================================================================
      for (let i = 1; i <= 10; i++) {
        await backend.resetSeed(202604);
        const r1 = await (await fetch('http://127.0.0.1:8000/v1/sim/replay?seed=202604', { method: 'POST' })).json();
        const postR1 = inspectCapacity(await oracle.getSimState());
        const r2 = await (await fetch('http://127.0.0.1:8000/v1/sim/replay?seed=202604', { method: 'POST' })).json();
        const postR2 = inspectCapacity(await oracle.getSimState());

        expResults.experimentB_serializedReplayPostState.push({
          trial: i,
          r1MatchedAfterReset: r1.matched,
          r2Matched: r2.matched,
          postR1Overbooked: postR1.overbooked,
          postR2Overbooked: postR2.overbooked,
          postR1,
          postR2,
        });
      }

      // =========================================================================
      // EXPERIMENT C: Tight concurrent HTTP `GET /v1/sim/state` burst during ONE chaos call
      // Tests in-flight backend invariant violation under normal concurrent API load.
      // =========================================================================
      for (let i = 1; i <= 10; i++) {
        await backend.resetSeed(202604);
        const chaosPromise = fetch('http://127.0.0.1:8000/v1/chaos/hospital_b_cath_unavailable', {
          method: 'POST',
        }).then((r) => r.json());

        const polled = [];
        for (let p = 0; p < 8; p++) {
          polled.push(
            oracle.getSimState().then((st) => ({
              pollIdx: p,
              ...inspectCapacity(st),
            })),
          );
        }
        const [chaosRes, pollStates] = await Promise.all([chaosPromise, Promise.all(polled)]);
        const postSettled = inspectCapacity(await oracle.getSimState());

        expResults.experimentC_concurrentPollDuringSingleChaos.push({
          trial: i,
          causeId: chaosRes.cause_id,
          overbookedInFlightCount: pollStates.filter((s) => s.overbooked).length,
          firstOverbookedSample: pollStates.find((s) => s.overbooked) ?? null,
          postSettledOverbooked: postSettled.overbooked,
        });
      }

      const expAOverbooked = expResults.experimentA_wsReactiveOnResourceContradicted.filter(
        (x) => x.overbookedDuringCascade,
      ).length;
      const expBPostOverbooked = expResults.experimentB_serializedReplayPostState.filter(
        (x) => x.postR1Overbooked || x.postR2Overbooked,
      ).length;
      const expBLeakedMatched = expResults.experimentB_serializedReplayPostState.filter(
        (x) => x.r1MatchedAfterReset === true,
      ).length;
      const expCOverbooked = expResults.experimentC_concurrentPollDuringSingleChaos.filter(
        (x) => x.overbookedInFlightCount > 0,
      ).length;

      const summary = {
        verdict:
          expAOverbooked > 0 || expCOverbooked > 0
            ? 'GENUINE_IN_FLIGHT_BACKEND_INVARIANT_VIOLATION_EXPOSED_BY_REPLAY_TIMING'
            : 'TEST_ARTIFACT_ONLY',
        experimentA_wsReactiveTrials: 10,
        experimentA_overbookedTrials: expAOverbooked,
        experimentB_serializedReplayTrials: 10,
        experimentB_postSettledOverbookedTrials: expBPostOverbooked,
        experimentB_resetLeakedLastReplayMatchCount: expBLeakedMatched,
        experimentC_concurrentPollTrials: 10,
        experimentC_overbookedInFlightTrials: expCOverbooked,
        details: expResults,
      };

      fs.writeFileSync(path.join(evidenceDir, 'metrics.json'), JSON.stringify(summary, null, 2), 'utf8');
      console.log('S0_REPRO_SUMMARY:', JSON.stringify({
        verdict: summary.verdict,
        expA_wsReactiveOverbooked: `${expAOverbooked}/10`,
        expB_postReplayOverbooked: `${expBPostOverbooked}/10`,
        expB_resetLeakedMatched: `${expBLeakedMatched}/10`,
        expC_concurrentPollOverbooked: `${expCOverbooked}/10`,
      }));

      expect(summary.experimentB_serializedReplayTrials).toBe(10);
    } finally {
      await backend.kill();
    }
  });
});
