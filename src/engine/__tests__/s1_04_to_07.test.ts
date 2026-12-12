import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSimStore } from '../store';
import { useLiveReadStore } from '../../integration/store/liveReadStore';
import { useConnectionStore } from '../../integration/connection/connectionStore';
import { auraClient } from '../../integration/api/client';
import { liveCommands } from '../../integration/commands/liveCommands';
import * as outbox from '../../integration/offline/crewOutbox';

function deferred<T>() {
  let resolve!: (val: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('S1-04..S1-07 integration regression checks', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useConnectionStore.getState().setMeta({
      configuredMode: 'live',
      state: 'LIVE',
      isLiveBackend: true,
    });
    useSimStore.setState({
      selectedCaseId: 'case-demo-01',
      selectedHospitalId: 'hosp-b',
    });
    useLiveReadStore.getState().clearReadCaches();
  });

  it('S1-04: hydrateFromSync preserves user selectedCaseId when preserveSelection=true and case exists', () => {
    const baseCases = useSimStore.getState().cases;
    const secondCase = {
      ...baseCases[0],
      id: 'case-100-second',
      tokenId: 'trk-second',
      locationName: 'Kurla West',
    };

    // Multi-case sync arrives where backend selectedCaseId points to second case
    useSimStore.getState().hydrateFromSync(
      {
        cases: [...baseCases, secondCase],
        selectedCaseId: 'case-100-second',
        selectedHospitalId: 'hosp-c',
      },
      { preserveSelection: true },
    );

    expect(useSimStore.getState().selectedCaseId).toBe('case-demo-01');
    expect(useSimStore.getState().selectedHospitalId).toBe('hosp-b');

    // Explicit initial hydration / reset (preserveSelection=false) adopts backend selection
    useSimStore.getState().hydrateFromSync(
      {
        cases: [...baseCases, secondCase],
        selectedCaseId: 'case-100-second',
        selectedHospitalId: 'hosp-c',
      },
      { preserveSelection: false },
    );
    expect(useSimStore.getState().selectedCaseId).toBe('case-100-second');
    expect(useSimStore.getState().selectedHospitalId).toBe('hosp-c');

    // If user's previously selected case no longer exists (post-reset), falls back cleanly even when preserveSelection=true
    useSimStore.getState().hydrateFromSync(
      {
        cases: [baseCases[0]],
        selectedCaseId: 'case-demo-01',
        selectedHospitalId: 'hosp-b',
      },
      { preserveSelection: true },
    );
    expect(useSimStore.getState().selectedCaseId).toBe('case-demo-01');
  });

  it('S1-05: fetchAnalyticsBundle drops slower earlier response so newer filtered response wins', async () => {
    const slowKpis = deferred<Record<string, unknown>>();
    const slowCases = deferred<Record<string, unknown>>();
    const fastKpis = {
      matched_cases: 12,
      kpis: [],
    };
    const fastCases = {
      total: 12,
      active_filters: { condition: 'cardiac', hospital_label: 'Hospital B' },
      summary_stats: { count: 12, aura_sum_min: 480, aura_avg_min: 40, aura_min: 27, aura_max: 53 },
      rows: [{ id: 'SIM-0009', condition: 'cardiac', hospitalLabel: 'Hospital B' }],
    };

    vi.spyOn(auraClient, 'getKpis').mockImplementation((params) => {
      if (!params?.condition) return slowKpis.promise as never;
      return Promise.resolve(fastKpis as never);
    });
    vi.spyOn(auraClient, 'getAnalyticsCases').mockImplementation((params) => {
      if (!params?.condition) return slowCases.promise as never;
      return Promise.resolve(fastCases as never);
    });
    vi.spyOn(auraClient, 'getChart').mockResolvedValue({ chart_id: 1, payload: {} } as never);
    useLiveReadStore.setState({
      liveBenchmark: {
        seed: 202604,
        totalCases: 240,
        policies: [],
        byCityState: [],
        coverageStress: [],
        ablation: [],
        records: [],
        auraWon: true,
        auraDeltaVsNearestMin: 12,
      },
    });

    // Launch slow unfiltered fetch first, then rapid filtered fetch
    const p1 = useLiveReadStore.getState().fetchAnalyticsBundle({});
    const p2 = useLiveReadStore.getState().fetchAnalyticsBundle({ condition: 'cardiac', hospitalLabel: 'Hospital B' });
    await p2;

    expect(useLiveReadStore.getState().liveCasesGrid?.total).toBe(12);
    expect(useLiveReadStore.getState().liveCasesGrid?.activeFilters).toEqual({
      condition: 'cardiac',
      hospital_label: 'Hospital B',
    });

    // Resolve slow earlier response AFTER p2 completed — must be ignored
    slowKpis.resolve({ matched_cases: 300, kpis: [] });
    slowCases.resolve({
      total: 300,
      active_filters: {},
      rows: [{ id: 'SIM-0001', condition: 'trauma', hospitalLabel: 'Hospital A' }],
    });
    await p1;

    expect(useLiveReadStore.getState().liveCasesGrid?.total).toBe(12);
    expect(useLiveReadStore.getState().liveCasesGrid?.activeFilters).toEqual({
      condition: 'cardiac',
      hospital_label: 'Hospital B',
    });
  });

  it('S1-07: syncOfflineOutbox leaves ambulance online in store when backend confirms offline_mode=false', async () => {
    useSimStore.setState((s) => ({
      ambulances: s.ambulances.map((a) =>
        a.id === 'amb-108-01' ? { ...a, offlineMode: true, queuedSyncCount: 2 } : a,
      ),
    }));
    vi.spyOn(outbox, 'flushCrewOutbox').mockResolvedValue({ syncedCount: 2, ok: true });
    const toggleSpy = vi.spyOn(auraClient, 'toggleAmbulanceOffline').mockResolvedValue({
      ambulance: { id: 'amb-108-01', offline_mode: false, extrapolated: false, queued_sync_count: 0 },
    });
    vi.spyOn(auraClient, 'getSimState').mockResolvedValue({
      seed: 202604,
      chain_tip: 'abc',
      events_count: 10,
      weather_mode: 'overcast',
      syncable_state: {
        payload: {
          ambulances: useSimStore
            .getState()
            .ambulances.map((a) =>
              a.id === 'amb-108-01' ? { ...a, offlineMode: false, queuedSyncCount: 0 } : a,
            ),
        },
      },
    } as never);
    vi.spyOn(useLiveReadStore.getState(), 'fetchCaseEvaluation').mockResolvedValue(null);

    const res = await liveCommands.syncOfflineOutbox('amb-108-01');
    expect(res).toEqual({ syncedCount: 2, ok: true });
    expect(toggleSpy).toHaveBeenCalledWith('amb-108-01', false, 'tunnel');
    const amb = useSimStore.getState().ambulances.find((a) => a.id === 'amb-108-01');
    expect(amb?.offlineMode).toBe(false);
    expect(amb?.queuedSyncCount).toBe(0);
    expect(useLiveReadStore.getState().extrapolatedAmbulances['amb-108-01']).toBe(false);
  });
});
