import type { BenchmarkRunResult, SyntheticCaseRecord } from '../../engine/benchmarkEngine';

export interface BackendKpiCard {
  id: string;
  label: string;
  value: number;
  unit: string;
  baselineValue?: number;
  formula: string;
  source: string;
  provenance: string;
}

export interface BackendChartPayload {
  chartId: number;
  title: string;
  sim: boolean;
  provenance: string;
  sourceEventRange: [number, number];
  activeFilters: Record<string, unknown>;
  axes: Record<string, unknown>;
  series: unknown;
}

export function mapBackendKpis(raw: Record<string, unknown>): {
  activeFilters: Record<string, unknown>;
  matchedCases: number;
  kpis: BackendKpiCard[];
} {
  const list = Array.isArray(raw.kpis) ? (raw.kpis as Array<Record<string, unknown>>) : [];
  return {
    activeFilters: (raw.active_filters as Record<string, unknown>) ?? {},
    matchedCases: Number(raw.matched_cases ?? 0),
    kpis: list.map((k) => ({
      id: String(k.id ?? ''),
      label: String(k.label ?? ''),
      value: Number(k.value ?? 0),
      unit: String(k.unit ?? ''),
      baselineValue: k.baseline_value !== undefined ? Number(k.baseline_value) : undefined,
      formula: String(k.formula ?? ''),
      source: String(k.source ?? ''),
      provenance: String(k.provenance ?? 'simulated'),
    })),
  };
}

export function mapBackendChart(raw: Record<string, unknown>): BackendChartPayload {
  return {
    chartId: Number(raw.chart_id ?? 0),
    title: String(raw.title ?? ''),
    sim: Boolean(raw.sim ?? true),
    provenance: String(raw.provenance ?? 'simulated'),
    sourceEventRange: Array.isArray(raw.source_event_range)
      ? [Number(raw.source_event_range[0] ?? 1), Number(raw.source_event_range[1] ?? 1)]
      : [1, 1],
    activeFilters: (raw.active_filters as Record<string, unknown>) ?? {},
    axes: (raw.axes as Record<string, unknown>) ?? {},
    series: raw.series,
  };
}

export function mapBackendBenchmarkResult(raw: Record<string, unknown>): BenchmarkRunResult & {
  benchmarkId?: string;
  auraWon?: boolean;
  auraDeltaVsNearestMin?: number;
  banner?: string;
} {
  return {
    benchmarkId: raw.benchmark_id ? String(raw.benchmark_id) : undefined,
    auraWon: typeof raw.auraWon === 'boolean' ? raw.auraWon : undefined,
    auraDeltaVsNearestMin:
      typeof raw.auraDeltaVsNearestMin === 'number' ? raw.auraDeltaVsNearestMin : undefined,
    banner: raw.banner ? String(raw.banner) : undefined,
    seed: Number(raw.seed ?? 202604),
    totalCases: Number(raw.totalCases ?? 1000),
    records: Array.isArray(raw.records) ? (raw.records as SyntheticCaseRecord[]) : [],
    policies: Array.isArray(raw.policies) ? (raw.policies as BenchmarkRunResult['policies']) : [],
    coverageStress: Array.isArray(raw.coverageStress)
      ? (raw.coverageStress as BenchmarkRunResult['coverageStress'])
      : [],
    ablation: Array.isArray(raw.ablation) ? (raw.ablation as BenchmarkRunResult['ablation']) : [],
    byCityState: Array.isArray(raw.byCityState)
      ? (raw.byCityState as BenchmarkRunResult['byCityState'])
      : [],
  };
}
