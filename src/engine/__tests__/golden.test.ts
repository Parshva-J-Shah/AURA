import { beforeEach, describe, expect, it } from 'vitest';
import { useSimStore } from '../store';
import { useUiStore } from '../../design/themes';
import { tryAcquireSoftHold } from '../softhold';
import { evaluateTwinLock } from '../twinlock';

describe('AURA Golden Test — Ghatkopar 6pm Cardiac Scenario & Safety Invariants', () => {
  beforeEach(() => {
    useSimStore.getState().resetScenario();
    useUiStore.getState().setWeatherMode('overcast');
  });

  it('reproduces exact readiness estimates and expected time to treatment E[T]', () => {
    const snap = useSimStore.getState().evaluateCase('case-demo-01');
    const byId = new Map(snap.ranked.map((r) => [r.hospital.id, r]));

    const hospA = byId.get('hosp-a')!;
    const hospB = byId.get('hosp-b')!;
    const hospC = byId.get('hosp-c')!;

    expect(hospB.evaluation.readinessProbabilityEquivalent).toBeCloseTo(0.92, 2);
    expect(hospB.evaluation.readinessScore).toBe(92);
    expect(hospB.evaluation.confidence).toBeCloseTo(0.79, 2);

    expect(hospA.evaluation.readinessProbabilityEquivalent).toBeCloseTo(0.37, 2);
    expect(hospA.evaluation.readinessScore).toBe(37);
    expect(hospA.evaluation.confidence).toBeCloseTo(0.13, 2);

    expect(hospC.evaluation.readinessProbabilityEquivalent).toBeCloseTo(0.8, 2);

    expect(hospA.expectedTimeMin).toBeCloseTo(50.8, 1);
    expect(hospB.expectedTimeMin).toBeCloseTo(42.2, 1);
    expect(hospC.expectedTimeMin).toBeCloseTo(53.0, 1);

    // Nearest-first picks A; AURA picks B (~8.6 min better) with C as confirmed backup
    expect(snap.twinLock.primary?.hospital.id).toBe('hosp-b');
    expect(snap.twinLock.backup?.hospital.id).toBe('hosp-c');
    expect(snap.twinLock.backupConfirmed).toBe(true);
    expect(snap.timeSavedVsNearestMin).toBeCloseTo(8.6, 1);
  });

  it('keeps Accept responsiveness strictly separate from P_ready and treats silence as Unconfirmed', () => {
    const store = useSimStore.getState();
    const before = store.evaluateCase('case-demo-01');
    const scoreBefore = before.ranked.find((r) => r.hospital.id === 'hosp-b')!.evaluation.readinessScore;

    store.acceptPreAlert('hosp-b', 'case-demo-01');

    const after = useSimStore.getState().evaluateCase('case-demo-01');
    const hospB = useSimStore.getState().hospitals.find((h) => h.id === 'hosp-b')!;
    const scoreAfter = after.ranked.find((r) => r.hospital.id === 'hosp-b')!.evaluation.readinessScore;

    expect(hospB.responsiveness).toBe('accepted');
    expect(scoreAfter).toBe(scoreBefore);
    expect(scoreAfter).toBe(92);

    // Silence timeout -> Unconfirmed while remaining selectable
    store.triggerSilenceTimeout('hosp-c', 'case-demo-01');
    const hospC = useSimStore.getState().hospitals.find((h) => h.id === 'hosp-c')!;
    expect(hospC.responsiveness).toBe('unconfirmed');
    const afterTimeout = useSimStore.getState().evaluateCase('case-demo-01');
    expect(afterTimeout.ranked.some((r) => r.hospital.id === 'hosp-c')).toBe(true);
  });

  it('reproduces the full Chaos chain: Hindmata flood -> PNR 1.6m -> Soft-Hold conflict -> B unavailable -> C failover', () => {
    const store = useSimStore.getState();

    // 1) Hindmata floods
    store.triggerChaos('hindmata_flooded');
    const afterFlood = useSimStore.getState().evaluateCase('case-demo-01');
    const bFlood = afterFlood.ranked.find((r) => r.hospital.id === 'hosp-b')!;

    expect(bFlood.eta.rangeMin).toEqual([29, 40]);
    expect(bFlood.eta.midMin).toBe(33);
    expect(bFlood.expectedTimeMin).toBeCloseTo(49.2, 1);
    expect(afterFlood.twinLock.primary?.hospital.id).toBe('hosp-b');
    expect(afterFlood.twinLock.marginToNextBestMin).toBeCloseTo(1.6, 1);
    expect(afterFlood.twinLock.pnrPromptActive).toBe(true);

    // 2) Second ambulance requests Hospital B cathLab -> Soft-Hold detects conflict & routes to C
    store.triggerChaos('second_emergency');
    const afterSecond = useSimStore.getState();
    const conflictHold = afterSecond.holds.find(
      (h) => h.hospitalId === 'hosp-b' && h.status === 'conflict',
    );
    expect(conflictHold).toBeDefined();
    const secondCase = afterSecond.cases.find((c) => c.id === 'case-cardiac-second');
    expect(secondCase?.primaryHospitalId).toBe('hosp-c');

    // Direct soft-hold check blocks double-booking
    const hospB = afterSecond.hospitals.find((h) => h.id === 'hosp-b')!;
    const directAttempt = tryAcquireSoftHold({
      holds: afterSecond.holds,
      hospital: hospB,
      caseId: 'case-third-test',
      ambulanceId: 'amb-test',
      resource: 'cathLab',
      simTimeMin: afterSecond.simTimeMin,
    });
    expect(directAttempt.acquired).toBe(false);
    expect(directAttempt.conflict).toBe(true);

    // 3) Hospital B reports cath lab unavailable -> switches demo-01 to Hospital C
    store.triggerChaos('hospital_b_cath_unavailable');
    const afterFailover = useSimStore.getState();
    const demoCase = afterFailover.cases.find((c) => c.id === 'case-demo-01')!;
    expect(demoCase.primaryHospitalId).toBe('hosp-c');
    expect(afterFailover.auditLog.some((a) => a.action === 'TWINLOCK_FAILOVER_TO_BACKUP')).toBe(true);
  });

  it('flags Unconfirmed backup when backup hospital lacks fresh resource confirmation', () => {
    const store = useSimStore.getState();
    // Remove C's cathLab confirmation
    store.confirmHospitalResource('hosp-c', 'cathLab', true);
    // Age simTime past stale threshold (e.g. simulate stale C claim by overriding claims)
    useSimStore.setState((s) => ({
      hospitals: s.hospitals.map((h) =>
        h.id === 'hosp-c'
          ? {
              ...h,
              claims: h.claims.map((cl) => ({ ...cl, timestampMin: s.simTimeMin - 45 })),
            }
          : h,
      ),
    }));

    const snap = useSimStore.getState().evaluateCase('case-demo-01');
    const lock = evaluateTwinLock({
      ranked: snap.ranked,
      pnrThresholdMin: 3,
      pnrJunctionName: 'Dadar TT',
      overridePrimaryId: 'hosp-b',
    });
    expect(lock.backupConfirmed).toBe(false);
    expect(lock.backupWarning).toContain('Unconfirmed backup');
  });
});
