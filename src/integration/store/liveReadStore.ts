import { create } from 'zustand';
import { CAPABILITY_MATRIX } from '../../data/capabilityMatrix';
import type { ConditionType } from '../../engine/schemas';
import { useSimStore } from '../../engine/store';
import type { HospitalTwinEvaluation } from '../../engine/twin';
import { auraClient, type AnalyticsQueryParams } from '../api/client';
import type { EventEnvelope } from '../guards/schemas';
import {
  mapAuditVerify,
  mapBackendBenchmarkResult,
  mapBackendChart,
  mapBackendHospitalTwin,
  mapBackendKpis,
  mapBackendRecommendToSnapshot,
  mapTrustProvenance,
  type BackendChartPayload,
  type BackendHospitalTwinPayload,
  type BackendKpiCard,
  type LiveCaseEvaluationSnapshot,
  type MappedHoldConflict,
  type MappedProvenanceRow,
} from '../mappers';

export interface BackendBenchmarkResultWithMeta {
  benchmarkId?: string;
  auraWon?: boolean;
  auraDeltaVsNearestMin?: number;
  banner?: string;
  seed: number;
  totalCases: number;
  policies: ReturnType<typeof mapBackendBenchmarkResult>['policies'];
  coverageStress: ReturnType<typeof mapBackendBenchmarkResult>['coverageStress'];
  ablation: ReturnType<typeof mapBackendBenchmarkResult>['ablation'];
  byCityState: ReturnType<typeof mapBackendBenchmarkResult>['byCityState'];
  records: ReturnType<typeof mapBackendBenchmarkResult>['records'];
}

export interface CauseGroupStory {
  causeId: string;
  title: string;
  simTs: number;
  events: EventEnvelope[];
}

export interface ReplayStatusState {
  seed: number;
  chainTip: string;
  previousChainTip: string | null;
  matched: boolean | null;
}

interface LiveReadStoreState {
  caseEvaluations: Record<string, LiveCaseEvaluationSnapshot>;
  hospitalTwins: Record<string, HospitalTwinEvaluation>;
  liveKpis: { activeFilters: Record<string, unknown>; matchedCases: number; kpis: BackendKpiCard[] } | null;
  liveCharts: Record<number, BackendChartPayload>;
  liveCasesGrid: {
    total: number;
    records: ReturnType<typeof mapBackendBenchmarkResult>['records'];
    activeFilters: Record<string, unknown>;
    summaryStats?: {
      count: number;
      aura_sum_min: number;
      aura_avg_min: number;
      aura_min: number;
      aura_max: number;
    };
  } | null;
  liveBenchmark: BackendBenchmarkResultWithMeta | null;
  benchmarkProgressPct: number | null;
  liveTrustProvenance: {
    globalNotice: string;
    rows: MappedProvenanceRow[];
    deliberatelyExcluded: string[];
  } | null;
  liveAuditVerify: { ok: boolean; checked: number; chainTip: string; firstBreakSeq: number | null } | null;
  liveScenarios: Array<Record<string, unknown>>;
  lastConflict409: MappedHoldConflict | null;
  extrapolatedAmbulances: Record<string, boolean>;
  causeGroups: Record<string, CauseGroupStory>;
  replayStatus: ReplayStatusState | null;
  evalGeneration: number;

  setLastConflict409: (conflict: MappedHoldConflict | null) => void;
  setExtrapolated: (ambulanceId: string, extrapolated: boolean) => void;
  setBenchmarkProgress: (pct: number | null) => void;
  recordCauseEvent: (env: EventEnvelope) => void;
  setReplayStatus: (status: ReplayStatusState | null) => void;
  bumpEvalGeneration: () => void;
  clearReadCaches: () => void;

  fetchCaseEvaluation: (caseId: string) => Promise<LiveCaseEvaluationSnapshot | null>;
  fetchHospitalTwin: (hospitalId: string, condition: ConditionType) => Promise<HospitalTwinEvaluation | null>;
  fetchAnalyticsBundle: (params?: AnalyticsQueryParams) => Promise<void>;
  fetchTrustBundle: (caseId?: string) => Promise<void>;
  fetchScenarios: () => Promise<void>;
  runLiveBenchmark: (params: {
    totalCases: number;
    prealertDoorSavingMin: number;
    trueReadyLiveProb: number;
    trueReadyStaleProb: number;
  }) => Promise<BackendBenchmarkResultWithMeta | null>;
}

const inFlightCaseFetches = new Map<string, Promise<LiveCaseEvaluationSnapshot | null>>();
let analyticsBundleReqSeq = 0;
let inFlightInitialBench: Promise<BackendBenchmarkResultWithMeta | null> | null = null;

export const useLiveReadStore = create<LiveReadStoreState>((set, get) => ({
  caseEvaluations: {},
  hospitalTwins: {},
  liveKpis: null,
  liveCharts: {},
  liveCasesGrid: null,
  liveBenchmark: null,
  benchmarkProgressPct: null,
  liveTrustProvenance: null,
  liveAuditVerify: null,
  liveScenarios: [],
  lastConflict409: null,
  extrapolatedAmbulances: {},
  causeGroups: {},
  replayStatus: null,
  evalGeneration: 0,

  setLastConflict409: (lastConflict409) => set({ lastConflict409 }),
  setExtrapolated: (ambulanceId, extrapolated) =>
    set((s) => ({
      extrapolatedAmbulances: { ...s.extrapolatedAmbulances, [ambulanceId]: extrapolated },
    })),
  setBenchmarkProgress: (benchmarkProgressPct) => set({ benchmarkProgressPct }),
  setReplayStatus: (replayStatus) => set({ replayStatus }),
  bumpEvalGeneration: () => set((s) => ({ evalGeneration: s.evalGeneration + 1 })),
  clearReadCaches: () => {
    analyticsBundleReqSeq += 1;
    inFlightInitialBench = null;
    inFlightCaseFetches.clear();
    set({
      caseEvaluations: {},
      hospitalTwins: {},
      liveKpis: null,
      liveCharts: {},
      liveCasesGrid: null,
      liveBenchmark: null,
      benchmarkProgressPct: null,
      lastConflict409: null,
    });
  },

  recordCauseEvent: (env) => {
    const cid = env.cause_id || env.id;
    set((s) => {
      const prev = s.causeGroups[cid];
      const nextEvents = prev ? [...prev.events.filter((e) => e.id !== env.id), env] : [env];
      const title =
        env.type === 'chaos.triggered'
          ? `Chaos cascade: ${String(env.payload?.event ?? 'event')}`
          : prev?.title ?? String(env.type);
      return {
        causeGroups: {
          ...s.causeGroups,
          [cid]: { causeId: cid, title, simTs: env.sim_ts, events: nextEvents },
        },
      };
    });
  },

  fetchCaseEvaluation: async (caseId) => {
    if (!caseId) return null;
    const inflight = inFlightCaseFetches.get(caseId);
    if (inflight) return inflight;

    const work = (async () => {
      try {
        const rec = await auraClient.recommendCase(caseId);
        const sim = useSimStore.getState();
        const targetCase = sim.cases.find((c) => c.id === caseId);
        if (!targetCase) return null;
        const bottleneck = CAPABILITY_MATRIX[targetCase.condition].primaryBottleneck;
        const mapped = mapBackendRecommendToSnapshot({
          recommend: rec,
          targetCase,
          hospitals: sim.hospitals,
          holds: sim.holds,
          floodSpots: sim.floodSpots,
          simTimeMin: rec.sim_ts ?? sim.simTimeMin,
          bottleneckResource: bottleneck,
          pnrThresholdMin: sim.assumptions.pnrThresholdMin,
        });
        set((s) => ({
          caseEvaluations: { ...s.caseEvaluations, [caseId]: mapped },
        }));
        return mapped;
      } catch {
        return get().caseEvaluations[caseId] ?? null;
      } finally {
        inFlightCaseFetches.delete(caseId);
      }
    })();

    inFlightCaseFetches.set(caseId, work);
    return work;
  },

  fetchHospitalTwin: async (hospitalId, condition) => {
    try {
      const raw = (await (async () => {
        const base = await auraClient.getSimState();
        void base;
        const { resolveHttpBase } = await import('../config');
        const { ensureRoleSession, getCachedRoleToken } = await import('../auth/session');
        const token = getCachedRoleToken('hospital') ?? (await ensureRoleSession('hospital'));
        const res = await fetch(
          `${resolveHttpBase()}/v1/hospitals/${encodeURIComponent(hospitalId)}/twin?condition=${condition}`,
          { headers: token ? { Authorization: `Bearer ${token}` } : {} },
        );
        if (!res.ok) throw new Error('Twin fetch failed');
        return (await res.json()) as BackendHospitalTwinPayload;
      })()) as BackendHospitalTwinPayload;

      const hosp = useSimStore.getState().hospitals.find((h) => h.id === hospitalId);
      const mapped = mapBackendHospitalTwin(raw, hosp);
      set((s) => ({
        hospitalTwins: {
          ...s.hospitalTwins,
          [`${hospitalId}:${condition}`]: mapped,
        },
      }));
      return mapped;
    } catch {
      return null;
    }
  },

  fetchAnalyticsBundle: async (params = {}) => {
    const seq = ++analyticsBundleReqSeq;
    try {
      const chartIds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18];
      const existingBench = get().liveBenchmark;
      let benchPromise: Promise<BackendBenchmarkResultWithMeta | null>;
      if (existingBench) {
        benchPromise = Promise.resolve(existingBench);
      } else {
        if (!inFlightInitialBench) {
          inFlightInitialBench = get()
            .runLiveBenchmark({
              totalCases: 240,
              prealertDoorSavingMin: 3.0,
              trueReadyLiveProb: 0.84,
              trueReadyStaleProb: 0.62,
            })
            .finally(() => {
              inFlightInitialBench = null;
            });
        }
        benchPromise = inFlightInitialBench;
      }
      const [kpiRaw, casesRaw, benchRes, ...chartsRaw] = await Promise.all([
        auraClient.getKpis(params),
        auraClient.getAnalyticsCases({ ...params, limit: params.limit ?? 300 }),
        benchPromise,
        ...chartIds.map((id) => auraClient.getChart(id, params)),
      ]);
      void benchRes;
      // Drop stale responses that completed out of order after a newer filter change or reset
      if (seq !== analyticsBundleReqSeq) {
        return;
      }
      const mappedCharts: Record<number, BackendChartPayload> = {};
      for (const ch of chartsRaw) {
        const mapped = mapBackendChart(ch);
        mappedCharts[mapped.chartId] = mapped;
      }
      set({
        liveKpis: mapBackendKpis(kpiRaw),
        liveCharts: mappedCharts,
        liveCasesGrid: {
          total: Number(casesRaw.total ?? 0),
          records: Array.isArray(casesRaw.rows)
            ? (casesRaw.rows as ReturnType<typeof mapBackendBenchmarkResult>['records'])
            : Array.isArray(casesRaw.records)
              ? (casesRaw.records as ReturnType<typeof mapBackendBenchmarkResult>['records'])
              : [],
          activeFilters: (casesRaw.active_filters as Record<string, unknown>) ?? {},
          summaryStats: casesRaw.summary_stats as
            | {
                count: number;
                aura_sum_min: number;
                aura_avg_min: number;
                aura_min: number;
                aura_max: number;
              }
            | undefined,
        },
      });
    } catch {
      // Keep prior view cleanly if temporarily unreachable
    }
  },

  fetchTrustBundle: async (caseId) => {
    try {
      const [prov, verify, auditCase] = await Promise.all([
        auraClient.getTrustProvenance(),
        auraClient.verifyAuditChain(),
        caseId ? auraClient.getCaseAuditTimeline(caseId, 'judge') : Promise.resolve(null),
      ]);
      set({
        liveTrustProvenance: mapTrustProvenance(prov),
        liveAuditVerify: mapAuditVerify(verify),
      });
      if (auditCase?.entries?.length) {
        useSimStore.setState({
          auditLog: auditCase.entries.map((e) => ({
            id: String(e.id ?? ''),
            wallTimeIso: String(e.wall_ts ?? new Date().toISOString()),
            simTimeMin: Number(e.sim_ts ?? 100),
            actor: (String(e.who_actor_role ?? 'engine') as 'engine' | 'dispatcher' | 'crew' | 'hospital' | 'chaos'),
            action: String(e.what_type ?? ''),
            caseId: caseId,
            details: JSON.stringify(e.why_payload ?? {}),
            sim: true as const,
          })),
        });
      }
    } catch {
      // Graceful fallback
    }
  },

  fetchScenarios: async () => {
    try {
      const res = await auraClient.getScenarios();
      set({ liveScenarios: res.scenarios ?? [] });
    } catch {
      // Ignore temporary error
    }
  },

  runLiveBenchmark: async ({ totalCases, prealertDoorSavingMin, trueReadyLiveProb, trueReadyStaleProb }) => {
    try {
      const sim = useSimStore.getState();
      set({ benchmarkProgressPct: 10 });
      const res = await auraClient.runBenchmark({
        total_cases: totalCases,
        prealert_door_saving_min: prealertDoorSavingMin,
        true_ready_live_prob: trueReadyLiveProb,
        true_ready_stale_prob: trueReadyStaleProb,
        assumptions: { ...sim.assumptions, provenance: 'assumption' as const },
      });
      const benchId = res.benchmark_id ? String(res.benchmark_id) : null;
      let fullRaw = res;
      if (benchId) {
        const fetched = await auraClient.getBenchmark(benchId).catch(() => null);
        if (fetched) fullRaw = fetched;
      }
      const mapped = mapBackendBenchmarkResult(fullRaw);
      set({ liveBenchmark: mapped, benchmarkProgressPct: 100 });
      return mapped;
    } catch {
      set({ benchmarkProgressPct: null });
      return null;
    }
  },
}));
