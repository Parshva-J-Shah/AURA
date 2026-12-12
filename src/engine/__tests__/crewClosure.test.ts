import { beforeEach, describe, expect, it } from 'vitest';
import { useSimStore } from '../store';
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
});
