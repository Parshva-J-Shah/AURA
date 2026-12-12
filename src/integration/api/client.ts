import { INTEGRATION_CONFIG, resolveHttpBase } from '../config';
import { ensureRoleSession, getCachedRoleToken, inferRoleFromPath } from '../auth/session';
import {
  AuditVerifyResponseSchema,
  CaseRecommendResponseSchema,
  ExplainTraceSchema,
  FamilyTrackResponseSchema,
  HoldConflictPayloadSchema,
  ProblemDetailSchema,
  ReadyResponseSchema,
  SimStateResponseSchema,
  TrustProvenanceResponseSchema,
  safeValidate,
  type AuditVerifyResponse,
  type BackendRole,
  type CaseRecommendResponse,
  type BackendExplainTrace,
  type FamilyTrackResponse,
  type HoldConflictPayload,
  type ProblemDetail,
  type ReadyResponse,
  type SimStateResponse,
  type TrustProvenanceResponse,
} from '../guards/schemas';
import { safeLogWarn } from '../guards/scrubber';
import type { components } from './schema';

export type ApiSchemas = components['schemas'];

export class AuraApiError extends Error {
  public readonly status: number;
  public readonly problem?: ProblemDetail;
  public readonly conflictPayload?: HoldConflictPayload;

  constructor(
    message: string,
    status: number,
    options?: { problem?: ProblemDetail; conflictPayload?: HoldConflictPayload },
  ) {
    super(message);
    this.name = 'AuraApiError';
    this.status = status;
    this.problem = options?.problem;
    this.conflictPayload = options?.conflictPayload;
  }
}

export function makeIdempotencyKey(prefix = 'aura'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

interface FetchOpts {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  role?: BackendRole;
  skipAuth?: boolean;
  idempotencyKey?: string;
  timeoutMs?: number;
  headers?: Record<string, string>;
}

async function requestJson<T>(path: string, opts: FetchOpts = {}): Promise<T> {
  const method = opts.method ?? 'GET';
  const base = resolveHttpBase();
  const url = `${base}${path.startsWith('/') ? path : `/${path}`}`;
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };

  if (opts.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (method !== 'GET') {
    headers['Idempotency-Key'] = opts.idempotencyKey ?? makeIdempotencyKey(method.toLowerCase());
  }

  const effectiveRole: BackendRole =
    opts.role ??
    (typeof window !== 'undefined' ? inferRoleFromPath(window.location.pathname) : 'dispatcher');
  if (!opts.skipAuth && effectiveRole !== 'family') {
    const token = getCachedRoleToken(effectiveRole) ?? (await ensureRoleSession(effectiveRole));
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    opts.timeoutMs ?? 8000,
  );

  try {
    const res = await fetch(url, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
    });

    const contentType = res.headers.get('content-type') || '';
    const rawBody = contentType.includes('json') ? await res.json().catch(() => null) : null;

    if (!res.ok) {
      if (res.status === 409 && rawBody) {
        const parsedConflict = safeValidate(HoldConflictPayloadSchema, rawBody, `${path}:409`);
        if (parsedConflict.ok) {
          throw new AuraApiError(parsedConflict.data.reason, 409, {
            conflictPayload: parsedConflict.data,
          });
        }
      }
      const parsedProb = rawBody ? safeValidate(ProblemDetailSchema, rawBody, `${path}:error`) : null;
      const prob = parsedProb && parsedProb.ok ? parsedProb.data : undefined;
      throw new AuraApiError(prob?.detail ?? `HTTP ${res.status} on ${path}`, res.status, { problem: prob });
    }

    return rawBody as T;
  } finally {
    clearTimeout(timeout);
  }
}

export interface AnalyticsQueryParams {
  condition?: string | null;
  cityState?: string | null;
  hospitalLabel?: string | null;
  floodZone?: string | null;
  coveragePct?: number | null;
  hourMin?: number | null;
  hourMax?: number | null;
  selectedCaseIds?: string[] | null;
  search?: string | null;
  sortBy?: string;
  sortDir?: string;
  limit?: number;
  offset?: number;
}

function buildFilterQuery(params: AnalyticsQueryParams = {}): string {
  const qs = new URLSearchParams();
  if (params.condition) qs.set('condition', params.condition);
  if (params.cityState) qs.set('city_state', params.cityState);
  if (params.hospitalLabel) qs.set('hospital_label', params.hospitalLabel);
  if (params.floodZone) qs.set('flood_zone', params.floodZone);
  if (params.coveragePct !== null && params.coveragePct !== undefined) {
    qs.set('coverage_pct', String(params.coveragePct));
  }
  if (params.hourMin !== null && params.hourMin !== undefined) qs.set('hour_min', String(params.hourMin));
  if (params.hourMax !== null && params.hourMax !== undefined) qs.set('hour_max', String(params.hourMax));
  if (params.selectedCaseIds?.length) qs.set('selected_case_ids', params.selectedCaseIds.join(','));
  if (params.search) qs.set('search', params.search);
  if (params.sortBy) qs.set('sort_by', params.sortBy);
  if (params.sortDir) qs.set('sort_dir', params.sortDir);
  if (params.limit !== undefined) qs.set('limit', String(params.limit));
  if (params.offset !== undefined) qs.set('offset', String(params.offset));
  const s = qs.toString();
  return s ? `?${s}` : '';
}

export const auraClient = {
  async getReady(timeoutMs = INTEGRATION_CONFIG.healthCheckTimeoutMs): Promise<ReadyResponse> {
    const raw = await requestJson<unknown>('/ready', { skipAuth: true, timeoutMs });
    const checked = safeValidate(ReadyResponseSchema, raw, '/ready');
    if (!checked.ok) {
      throw new AuraApiError('Invalid /ready payload', 502);
    }
    return checked.data;
  },

  async getSimState(): Promise<SimStateResponse> {
    const raw = await requestJson<unknown>('/v1/sim/state');
    const checked = safeValidate(SimStateResponseSchema, raw, '/v1/sim/state');
    if (!checked.ok) {
      safeLogWarn('SimState failed strict validation; returning coerced payload');
      return raw as SimStateResponse;
    }
    return checked.data;
  },

  resetSim(seed?: number, idempotencyKey?: string) {
    const qs = seed !== undefined ? `?seed=${encodeURIComponent(String(seed))}` : '';
    return requestJson<{ seed: number; sim_ts: number; chain_tip: string }>(`/v1/sim/reset${qs}`, {
      method: 'POST',
      role: 'dispatcher',
      idempotencyKey,
    });
  },

  setSimSpeed(speed: number) {
    return requestJson<{ speed_multiplier: number }>('/v1/sim/speed', {
      method: 'POST',
      body: { speed },
      role: 'dispatcher',
    });
  },

  setSimPause(paused: boolean) {
    return requestJson<{ paused: boolean }>('/v1/sim/pause', {
      method: 'POST',
      body: { paused },
      role: 'dispatcher',
    });
  },

  setSimHour(hour: number) {
    return requestJson<{ hour_of_day: number }>('/v1/sim/hour', {
      method: 'PUT',
      body: { hour_of_day: hour },
      role: 'dispatcher',
    });
  },

  replaySim(seed?: number) {
    const qs = seed !== undefined ? `?seed=${encodeURIComponent(String(seed))}` : '';
    return requestJson<{ seed: number; chain_tip: string; previous_chain_tip?: string; matched?: boolean }>(
      `/v1/sim/replay${qs}`,
      { method: 'POST', role: 'judge' },
    );
  },

  getScenarios() {
    return requestJson<{ scenarios: Array<Record<string, unknown>> }>('/v1/scenarios');
  },

  loadScenario(scenarioId: string) {
    return requestJson<{ scenario_id: string; seed: number; chain_tip: string }>(`/v1/scenarios/${scenarioId}/load`, {
      method: 'POST',
      role: 'dispatcher',
    });
  },

  createCase(body: ApiSchemas['CreateCaseRequest'], idempotencyKey?: string) {
    return requestJson<Record<string, unknown>>('/v1/cases', {
      method: 'POST',
      body,
      role: 'dispatcher',
      idempotencyKey,
    });
  },

  async recommendCase(caseId: string): Promise<CaseRecommendResponse> {
    const raw = await requestJson<unknown>(`/v1/cases/${caseId}/recommend`, { method: 'POST' });
    const checked = safeValidate(CaseRecommendResponseSchema, raw, `/v1/cases/${caseId}/recommend`);
    if (!checked.ok) return raw as CaseRecommendResponse;
    return checked.data;
  },

  async explainCase(caseId: string): Promise<BackendExplainTrace> {
    const raw = await requestJson<{ explain: unknown }>(`/v1/cases/${caseId}/explain`);
    const checked = safeValidate(ExplainTraceSchema, raw.explain, `/v1/cases/${caseId}/explain`);
    if (!checked.ok) return raw.explain as BackendExplainTrace;
    return checked.data;
  },

  confirmCaseCrew(caseId: string, idempotencyKey?: string) {
    return requestJson<Record<string, unknown>>(`/v1/cases/${caseId}/confirm`, {
      method: 'POST',
      role: 'crew',
      idempotencyKey,
    });
  },

  overrideCase(caseId: string, body: ApiSchemas['OverrideCaseRequest'], idempotencyKey?: string) {
    return requestJson<Record<string, unknown>>(`/v1/cases/${caseId}/override`, {
      method: 'POST',
      body,
      idempotencyKey,
    });
  },

  divertCase(caseId: string, body: ApiSchemas['DivertCaseRequest'], idempotencyKey?: string) {
    return requestJson<Record<string, unknown>>(`/v1/cases/${caseId}/divert`, {
      method: 'POST',
      body,
      role: 'crew',
      idempotencyKey,
    });
  },

  arriveCase(caseId: string, body: ApiSchemas['ArriveCaseRequest'], idempotencyKey?: string) {
    return requestJson<Record<string, unknown>>(`/v1/cases/${caseId}/arrive`, {
      method: 'POST',
      body,
      role: 'crew',
      idempotencyKey,
    });
  },

  requestGreenCorridor(caseId: string, idempotencyKey?: string) {
    return requestJson<{ green_corridor_status: 'none' | 'requested' | 'acknowledged' }>(
      `/v1/cases/${caseId}/green-corridor`,
      { method: 'POST', role: 'dispatcher', idempotencyKey },
    );
  },

  sendHandshake(caseId: string, body: ApiSchemas['HandshakeReplyRequest'], idempotencyKey?: string) {
    return requestJson<Record<string, unknown>>(`/v1/cases/${caseId}/handshake`, {
      method: 'POST',
      body,
      role: 'hospital',
      idempotencyKey,
    });
  },

  triggerSilenceTimeout(caseId: string, idempotencyKey?: string) {
    return requestJson<Record<string, unknown>>(`/v1/cases/${caseId}/handshake/timeout`, {
      method: 'POST',
      role: 'dispatcher',
      idempotencyKey,
    });
  },

  confirmHospitalResource(hospitalId: string, body: ApiSchemas['ResourceToggleRequest'], idempotencyKey?: string) {
    return requestJson<Record<string, unknown>>(`/v1/hospitals/${hospitalId}/resources/confirm`, {
      method: 'POST',
      body,
      role: 'hospital',
      idempotencyKey,
    });
  },

  contradictHospitalResource(hospitalId: string, body: ApiSchemas['ResourceToggleRequest'], idempotencyKey?: string) {
    return requestJson<Record<string, unknown>>(`/v1/hospitals/${hospitalId}/resources/contradict`, {
      method: 'POST',
      body,
      role: 'crew',
      idempotencyKey,
    });
  },

  acquireHold(body: ApiSchemas['AcquireHoldRequest'], idempotencyKey?: string) {
    return requestJson<Record<string, unknown>>('/v1/holds', {
      method: 'POST',
      body,
      role: 'dispatcher',
      idempotencyKey,
    });
  },

  toggleAmbulanceOffline(ambulanceId: string, offline: boolean, mode: 'offline' | 'tunnel' = 'tunnel') {
    return requestJson<Record<string, unknown>>(`/v1/ambulances/${ambulanceId}/offline`, {
      method: 'POST',
      body: { offline, mode },
      role: 'crew',
    });
  },

  updateWeather(body: ApiSchemas['WeatherUpdateRequest'], idempotencyKey?: string) {
    return requestJson<Record<string, unknown>>('/v1/weather', {
      method: 'PUT',
      body,
      role: 'dispatcher',
      idempotencyKey,
    });
  },

  triggerChaos(eventName: string, hospitalId?: string, idempotencyKey?: string) {
    const qs = hospitalId ? `?hospital_id=${encodeURIComponent(hospitalId)}` : '';
    return requestJson<Record<string, unknown>>(`/v1/chaos/${eventName}${qs}`, {
      method: 'POST',
      role: 'dispatcher',
      idempotencyKey,
    });
  },

  runBenchmark(body: ApiSchemas['BenchmarkRunRequest']) {
    return requestJson<Record<string, unknown>>('/v1/benchmark/run', {
      method: 'POST',
      body,
      role: 'judge',
      timeoutMs: 25000,
    });
  },

  getBenchmark(benchmarkId: string) {
    return requestJson<Record<string, unknown>>(`/v1/benchmark/${benchmarkId}`, { role: 'judge' });
  },

  getKpis(params: AnalyticsQueryParams = {}) {
    return requestJson<Record<string, unknown>>(`/v1/kpis${buildFilterQuery(params)}`, { role: 'judge' });
  },

  getChart(chartId: number, params: AnalyticsQueryParams = {}) {
    return requestJson<Record<string, unknown>>(`/v1/analytics/charts/${chartId}${buildFilterQuery(params)}`, {
      role: 'judge',
    });
  },

  getAnalyticsCases(params: AnalyticsQueryParams = {}) {
    return requestJson<Record<string, unknown>>(`/v1/analytics/cases${buildFilterQuery(params)}`, {
      role: 'judge',
    });
  },

  async getTrustProvenance(): Promise<TrustProvenanceResponse> {
    const raw = await requestJson<unknown>('/v1/trust/provenance', { role: 'judge' });
    const checked = safeValidate(TrustProvenanceResponseSchema, raw, '/v1/trust/provenance');
    if (!checked.ok) return raw as TrustProvenanceResponse;
    return checked.data;
  },

  getTrustAssumptions() {
    return requestJson<{ assumptions: Record<string, unknown> }>('/v1/trust/assumptions', { role: 'judge' });
  },

  updateTrustAssumptions(body: ApiSchemas['EngineAssumptionsModel']) {
    return requestJson<{ assumptions: Record<string, unknown> }>('/v1/trust/assumptions', {
      method: 'PUT',
      body,
      role: 'dispatcher',
    });
  },

  getTrustPrivacy() {
    return requestJson<Record<string, unknown>>('/v1/trust/privacy', { role: 'judge' });
  },

  async verifyAuditChain(): Promise<AuditVerifyResponse> {
    const raw = await requestJson<unknown>('/v1/audit/verify', { role: 'judge' });
    const checked = safeValidate(AuditVerifyResponseSchema, raw, '/v1/audit/verify');
    if (!checked.ok) return raw as AuditVerifyResponse;
    return checked.data;
  },

  getCaseAuditTimeline(caseId: string, role: BackendRole = 'dispatcher') {
    return requestJson<{ entries: Array<Record<string, unknown>> }>(`/v1/audit/cases/${caseId}?role=${role}`);
  },

  async getFamilyTrack(token: string): Promise<FamilyTrackResponse> {
    const raw = await requestJson<unknown>(`/v1/track/${encodeURIComponent(token)}`, {
      role: 'family',
      skipAuth: true,
    });
    const checked = safeValidate(FamilyTrackResponseSchema, raw, `/v1/track/${token}`);
    if (!checked.ok) {
      throw new AuraApiError('Invalid family tracking payload', 502);
    }
    return checked.data;
  },

  syncCrewOutbox(body: ApiSchemas['CrewSyncRequest']) {
    return requestJson<Record<string, unknown>>('/v1/crew/sync', {
      method: 'POST',
      body,
      role: 'crew',
    });
  },

  getTimemachineState(seq: number) {
    return requestJson<Record<string, unknown>>(`/v1/timemachine/state?seq=${seq}`, { role: 'judge' });
  },

  forkTimemachine(body: ApiSchemas['CounterfactualForkRequest']) {
    return requestJson<Record<string, unknown>>('/v1/timemachine/fork', {
      method: 'POST',
      body,
      role: 'judge',
    });
  },
};
