import { describe, expect, it } from 'vitest';
import { createInitialSimState } from '../src/engine/scenarios';
import { rankHospitalsForCase } from '../src/engine/router';
import { evaluateTwinLock } from '../src/engine/twinlock';
import { mapBackendRecommendToSnapshot } from '../src/integration/mappers';
import type { CaseRecommendResponse } from '../src/integration/guards/schemas';

const BACKEND_URL = process.env.AURA_BACKEND_URL || 'http://127.0.0.1:8000';

describe('Section 9B: Golden Scenario Parity (Sim Mode vs Live Backend)', () => {
  it('matches Golden Ghatkopar 6 pm numbers (0.79/92, 0.13/37, 50.8/42.2/53.0, and flood 49.2 / 1.6m margin) across sim and live modes', async () => {
    // 1. Local Sim Mode Computation
    const sim = createInitialSimState();
    const demoCase = sim.cases.find((c) => c.id === 'case-demo-01')!;

    const localBaseline = rankHospitalsForCase({
      hospitals: sim.hospitals,
      condition: demoCase.condition,
      originArea: 'Ghatkopar',
      originLat: demoCase.lat,
      originLng: demoCase.lng,
      hourOfDay: 18,
      weatherMode: 'overcast',
      rainfallMmHr: 0,
      floodSpots: sim.floodSpots,
      holds: sim.holds,
      simTimeMin: sim.simTimeMin,
      caseId: demoCase.id,
      isGoldenScenario: true,
      assumptions: sim.assumptions,
    });
    const localB = localBaseline.find((r) => r.hospital.id === 'hosp-b')!;
    const localA = localBaseline.find((r) => r.hospital.id === 'hosp-a')!;
    const localC = localBaseline.find((r) => r.hospital.id === 'hosp-c')!;

    expect(localB.evaluation.confidence).toBeCloseTo(0.79, 2);
    expect(localB.evaluation.readinessScore).toBe(92);
    expect(localB.expectedTimeMin).toBeCloseTo(42.2, 1);

    expect(localA.evaluation.confidence).toBeCloseTo(0.13, 2);
    expect(localA.evaluation.readinessScore).toBe(37);
    expect(localA.expectedTimeMin).toBeCloseTo(50.8, 1);

    expect(localC.expectedTimeMin).toBeCloseTo(53.0, 1);

    const floodSpotsAfter = sim.floodSpots.map((f) =>
      f.id === 'flood-hindmata' ? { ...f, flooded: true } : f,
    );
    const localFloodRanked = rankHospitalsForCase({
      hospitals: sim.hospitals,
      condition: demoCase.condition,
      originArea: 'Ghatkopar',
      originLat: demoCase.lat,
      originLng: demoCase.lng,
      hourOfDay: 18,
      weatherMode: 'floodAlert',
      rainfallMmHr: 86,
      floodSpots: floodSpotsAfter,
      holds: sim.holds,
      simTimeMin: sim.simTimeMin,
      caseId: demoCase.id,
      isGoldenScenario: true,
      assumptions: sim.assumptions,
    });
    const localFloodB = localFloodRanked.find((r) => r.hospital.id === 'hosp-b')!;
    const localFloodLock = evaluateTwinLock({
      ranked: localFloodRanked,
      pnrThresholdMin: sim.assumptions.pnrThresholdMin,
      pnrJunctionName: demoCase.pnrJunctionName,
      overridePrimaryId: 'hosp-b',
    });

    expect(localFloodB.expectedTimeMin).toBeCloseTo(49.2, 1);
    expect(localFloodLock.marginToNextBestMin).toBeCloseTo(1.6, 1);

    // 2. Live Backend Mode Verification
    const resetRes = await fetch(`${BACKEND_URL}/v1/sim/reset?seed=202604`, { method: 'POST' });
    expect(resetRes.ok).toBe(true);

    const recRes = await fetch(`${BACKEND_URL}/v1/cases/case-demo-01/recommend`, { method: 'POST' });
    expect(recRes.ok).toBe(true);
    const recJson = (await recRes.json()) as CaseRecommendResponse;

    const liveBaseline = mapBackendRecommendToSnapshot({
      recommend: recJson,
      targetCase: demoCase,
      hospitals: sim.hospitals,
      holds: sim.holds,
      floodSpots: sim.floodSpots,
      simTimeMin: recJson.sim_ts,
      bottleneckResource: 'cathLab',
      pnrThresholdMin: sim.assumptions.pnrThresholdMin,
    });

    const liveB = liveBaseline.ranked.find((r) => r.hospital.id === 'hosp-b')!;
    const liveA = liveBaseline.ranked.find((r) => r.hospital.id === 'hosp-a')!;
    const liveC = liveBaseline.ranked.find((r) => r.hospital.id === 'hosp-c')!;

    expect(Math.abs(liveB.expectedTimeMin - localB.expectedTimeMin)).toBeLessThanOrEqual(0.1);
    expect(Math.abs(liveA.expectedTimeMin - localA.expectedTimeMin)).toBeLessThanOrEqual(0.1);
    expect(Math.abs(liveC.expectedTimeMin - localC.expectedTimeMin)).toBeLessThanOrEqual(0.1);
    expect(liveB.evaluation.readinessScore).toBe(localB.evaluation.readinessScore);
    expect(liveA.evaluation.readinessScore).toBe(localA.evaluation.readinessScore);
    expect(liveB.evaluation.confidence).toBeCloseTo(0.79, 2);
    expect(liveA.evaluation.confidence).toBeCloseTo(0.13, 2);

    // Trigger Hindmata flooded on backend & compare post-flood parity
    const chaosRes = await fetch(`${BACKEND_URL}/v1/chaos/hindmata_flooded`, { method: 'POST' });
    expect(chaosRes.ok).toBe(true);

    const floodRecRes = await fetch(`${BACKEND_URL}/v1/cases/case-demo-01/recommend`, { method: 'POST' });
    expect(floodRecRes.ok).toBe(true);
    const floodRecJson = (await floodRecRes.json()) as CaseRecommendResponse;

    const liveFlood = mapBackendRecommendToSnapshot({
      recommend: floodRecJson,
      targetCase: demoCase,
      hospitals: sim.hospitals,
      holds: sim.holds,
      floodSpots: floodSpotsAfter,
      simTimeMin: floodRecJson.sim_ts,
      bottleneckResource: 'cathLab',
      pnrThresholdMin: sim.assumptions.pnrThresholdMin,
    });
    const liveFloodB = liveFlood.ranked.find((r) => r.hospital.id === 'hosp-b')!;

    expect(liveFloodB.expectedTimeMin).toBeCloseTo(49.2, 1);
    expect(Math.abs(liveFloodB.expectedTimeMin - localFloodB.expectedTimeMin)).toBeLessThanOrEqual(0.1);
    expect(liveFlood.twinLock.marginToNextBestMin).toBeCloseTo(1.6, 1);
    expect(Math.abs(liveFlood.twinLock.marginToNextBestMin - localFloodLock.marginToNextBestMin)).toBeLessThanOrEqual(0.1);

    // Cleanly reset backend back to baseline after test
    await fetch(`${BACKEND_URL}/v1/sim/reset?seed=202604`, { method: 'POST' });
  });
});
