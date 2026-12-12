import { beforeEach, describe, expect, it } from 'vitest';
import { useSimStore } from '../store';
import { tryAcquireSoftHold } from '../softhold';
import { useConnectionStore } from '../../integration/connection/connectionStore';

describe('S1-01 crew arrival case closure regression (sim mode)', () => {
  beforeEach(() => {
    useConnectionStore.getState().setMeta({
      configuredMode: 'sim',
      state: 'FALLBACK_SIM',
      isLiveBackend: false,
    });
    useSimStore.getState().resetScenario();
  });

  it('closes case-demo-01 and releases its active holds when ok=true', () => {
    const beforeHolds = useSimStore
      .getState()
      .holds.filter((h) => h.caseId === 'case-demo-01' && h.status === 'active');
    expect(beforeHolds.length).toBeGreaterThan(0);

    useSimStore.getState().submitCrewArrivalReport('hosp-b', 'cathLab', true, 'case-demo-01');

    const nextState = useSimStore.getState();
    const targetCase = nextState.cases.find((c) => c.id === 'case-demo-01');
    expect(targetCase?.state).toBe('CLOSED');

    const remainingActive = nextState.holds.filter(
      (h) => h.caseId === 'case-demo-01' && h.status === 'active',
    );
    expect(remainingActive).toHaveLength(0);
  });

  it('marks case-demo-01 ARRIVED (without closing) when ok=false', () => {
    useSimStore.getState().submitCrewArrivalReport('hosp-b', 'cathLab', false, 'case-demo-01');

    const targetCase = useSimStore.getState().cases.find((c) => c.id === 'case-demo-01');
    expect(targetCase?.state).toBe('ARRIVED');
  });

  it('S1-01 releases active holds consistently in SIM mode even when ok=false', () => {
    useSimStore.getState().submitCrewArrivalReport('hosp-b', 'cathLab', false, 'case-demo-01');

    const next = useSimStore.getState();
    expect(next.cases.find((c) => c.id === 'case-demo-01')?.state).toBe('ARRIVED');
    expect(next.holds.filter((h) => h.caseId === 'case-demo-01' && h.status === 'active')).toHaveLength(0);
  });

  it('S0-01 SIM mode releases conflicting non-override holds before full confirmation while preserving override holds', () => {
    const s0 = useSimStore.getState();
    const hospA = s0.hospitals.find((h) => h.id === 'hosp-a')!;
    const icuNormal = tryAcquireSoftHold({
      holds: s0.holds,
      hospital: hospA,
      caseId: 'case-sim-icu-norm',
      ambulanceId: 'amb-icu-norm',
      resource: 'ICU',
      simTimeMin: s0.simTimeMin,
    });
    const icuOverrideNoReason = tryAcquireSoftHold({
      holds: icuNormal.nextHolds,
      hospital: hospA,
      caseId: 'case-sim-icu-ovr',
      ambulanceId: 'amb-icu-ovr',
      resource: 'ICU',
      simTimeMin: s0.simTimeMin,
      override: true,
      overrideReason: '',
    });
    expect(icuOverrideNoReason.hold?.override).toBe(true);
    expect(icuOverrideNoReason.hold?.releasedReason).toBe('dispatcher_override');
    useSimStore.setState({ holds: icuOverrideNoReason.nextHolds });

    useSimStore.getState().triggerChaos('hospital_a_icu_full');
    const afterIcu = useSimStore.getState().holds;
    expect(afterIcu.find((h) => h.caseId === 'case-sim-icu-norm')?.status).toBe('released');
    expect(afterIcu.find((h) => h.caseId === 'case-sim-icu-ovr')?.status).toBe('active');

    // confirmHospitalResource(..., false) also releases non-override holds on hosp-b while keeping override holds
    const hospB = useSimStore.getState().hospitals.find((h) => h.id === 'hosp-b')!;
    const ovrB = tryAcquireSoftHold({
      holds: useSimStore.getState().holds,
      hospital: hospB,
      caseId: 'case-sim-b-ovr',
      ambulanceId: 'amb-b-ovr',
      resource: 'cathLab',
      simTimeMin: useSimStore.getState().simTimeMin,
      override: true,
    });
    useSimStore.setState({ holds: ovrB.nextHolds });
    useSimStore.getState().confirmHospitalResource('hosp-b', 'cathLab', false);

    const afterB = useSimStore.getState().holds;
    expect(afterB.find((h) => h.caseId === 'case-demo-01' && h.hospitalId === 'hosp-b')?.status).toBe('released');
    expect(afterB.find((h) => h.caseId === 'case-sim-b-ovr')?.status).toBe('active');
    expect(afterB.find((h) => h.caseId === 'case-sim-b-ovr')?.override).toBe(true);
  });
});
