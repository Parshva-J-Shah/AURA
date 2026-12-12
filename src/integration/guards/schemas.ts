import { z } from 'zod';
import { safeLogWarn } from './scrubber';

export const ProvenanceSchema = z.enum(['real', 'simulated', 'assumption', 'derived']);
export type BackendProvenance = z.infer<typeof ProvenanceSchema>;

export const BackendRoleSchema = z.enum(['dispatcher', 'crew', 'hospital', 'family', 'judge', 'admin']);
export type BackendRole = z.infer<typeof BackendRoleSchema>;

export const BackendWeatherModeSchema = z.enum([
  'clear',
  'overcast',
  'lightRain',
  'heavyRain',
  'floodAlert',
]);

export const BackendCaseStateSchema = z.enum([
  'CALL_RECEIVED',
  'ELIGIBILITY_FILTER',
  'RANKED',
  'ALERTED',
  'AWAITING_REPLY',
  'EN_ROUTE',
  'DIVERTED',
  'UNCONFIRMED_ESCALATED',
  'ARRIVED',
  'CLOSED',
  'CANCELLED',
]);

export const HandshakeStateSchema = z.enum([
  'PENDING',
  'ACCEPTED',
  'DECLINED',
  'NEED_5_MIN',
  'UNCONFIRMED',
]);

export const ReadyResponseSchema = z.object({
  ready: z.boolean(),
  degradation_rung: z.string(),
  degraded: z.boolean(),
  components: z.record(z.string(), z.unknown()),
  notes: z.array(z.string()).default([]),
  provenance: z.string().default('derived'),
});
export type ReadyResponse = z.infer<typeof ReadyResponseSchema>;

export const ProblemDetailSchema = z.object({
  type: z.string().default('about:blank'),
  title: z.string(),
  status: z.number(),
  detail: z.string(),
  instance: z.string().nullable().optional(),
  request_id: z.string().nullable().optional(),
  reason_code: z.string().nullable().optional(),
  reason_params: z.record(z.string(), z.unknown()).optional(),
  extra: z.record(z.string(), z.unknown()).default({}),
});
export type ProblemDetail = z.infer<typeof ProblemDetailSchema>;

export const KNOWN_DOMAIN_EVENTS = [
  'case.created',
  'case.ranked',
  'case.alerted',
  'case.state_changed',
  'case.confirmed',
  'case.overridden',
  'case.diverted',
  'case.arrived',
  'case.closed',
  'hospital.twin_updated',
  'hospital.confidence_changed',
  'handshake.requested',
  'handshake.replied',
  'handshake.unconfirmed',
  'resource.confirmed',
  'resource.contradicted',
  'hold.placed',
  'hold.conflict',
  'hold.released',
  'hold.expired',
  'route.updated',
  'eta.widened',
  'ranking.changed',
  'pnr.approaching',
  'backup.activated',
  'ambulance.position',
  'ambulance.offline',
  'ambulance.reconnected',
  'weather.changed',
  'flood.zone_activated',
  'disclosure.unlocked',
  'retention.expired',
  'chaos.triggered',
  'sim.reset',
  'sim.speed_changed',
  'benchmark.progress',
  'benchmark.completed',
  'audit.chain_verified',
] as const;

export const EventEnvelopeSchema = z.object({
  seq: z.number().int().nonnegative(),
  id: z.string(),
  type: z.string(),
  sim_ts: z.number(),
  wall_ts: z.string(),
  cause_id: z.string().nullable().optional(),
  actor_role: z.string().default('admin'),
  case_id: z.string().nullable().optional(),
  payload: z.record(z.string(), z.unknown()).default({}),
  provenance: ProvenanceSchema.default('simulated'),
  prev_hash: z.string().default(''),
  hash: z.string().default(''),
});
export type EventEnvelope = z.infer<typeof EventEnvelopeSchema>;

export const FrontendBusEventSchema = z.object({
  type: z.enum(['STATE_SYNC', 'ENGINE_EVENT']),
  senderTabId: z.string().default('aura-backend'),
  timestamp: z.number(),
  payload: z.record(z.string(), z.unknown()),
});

export const SimStateResponseSchema = z.object({
  request_id: z.string().nullable().optional(),
  sim_ts: z.number(),
  provenance: ProvenanceSchema.default('simulated'),
  chain_tip: z.string().default(''),
  events_count: z.number().int().nonnegative().default(0),
  seed: z.number().int(),
  paused: z.boolean().default(false),
  speed_multiplier: z.number().default(1),
  weather_mode: z.string().default('overcast'),
  syncable_state: FrontendBusEventSchema,
});
export type SimStateResponse = z.infer<typeof SimStateResponseSchema>;

export const ExplainResourceItemSchema = z.object({
  resource: z.string(),
  capable: z.boolean(),
  confirmed_available: z.boolean(),
  readiness_score: z.number(),
  confidence: z.number(),
  confidence_band: z.enum(['high', 'medium', 'low']),
  age_min: z.number(),
  source_label: z.string(),
});

export const ExplainAlternativeSchema = z.object({
  hospital_id: z.string(),
  short_label: z.string(),
  rank: z.number().int(),
  eligible: z.boolean(),
  expected_time_min: z.number(),
  delta_vs_recommended_min: z.number(),
  readiness_score: z.number(),
  confidence: z.number(),
  confidence_band: z.enum(['high', 'medium', 'low']),
  age_label: z.string(),
  eta_range_min: z.tuple([z.number(), z.number()]),
  eta_mid_min: z.number(),
  responsiveness_state: z.string(),
  why_not_selected: z.string(),
});

export const ExplainTraceSchema = z.object({
  case_id: z.string(),
  condition: z.string(),
  operational_chip: z.string(),
  responsiveness_rule_note: z.string(),
  recommended_hospital_id: z.string().nullable(),
  recommended_short_label: z.string().nullable(),
  readiness_score: z.number(),
  p_ready: z.number(),
  confidence: z.number(),
  confidence_band: z.enum(['high', 'medium', 'low']),
  age_label: z.string(),
  primary_source: z.string(),
  aggregation_method: z.string(),
  responsiveness_state: z.string(),
  responsiveness_score: z.number(),
  eta_range_min: z.tuple([z.number(), z.number()]),
  eta_mid_min: z.number(),
  formula: z.string(),
  substituted_math: z.string(),
  expected_time_min: z.number(),
  margin_to_next_best_min: z.number(),
  time_saved_vs_nearest_min: z.number(),
  resource_checklist: z.array(ExplainResourceItemSchema).default([]),
  alternatives: z.array(ExplainAlternativeSchema).default([]),
  rejections: z.array(z.string()).default([]),
  provenance: ProvenanceSchema.default('derived'),
});
export type BackendExplainTrace = z.infer<typeof ExplainTraceSchema>;

export const CaseRecommendItemSchema = z.object({
  rank: z.number().int(),
  distance_rank: z.number().int(),
  hospital_id: z.string(),
  short_label: z.string(),
  eligible: z.boolean(),
  readiness_score: z.number(),
  p_ready: z.number(),
  confidence: z.number(),
  confidence_band: z.enum(['high', 'medium', 'low']),
  age_label: z.string(),
  responsiveness: z.string(),
  eta_range_min: z.tuple([z.number(), z.number()]),
  eta_mid_min: z.number(),
  expected_time_min: z.number(),
});

export const CaseRecommendResponseSchema = z.object({
  request_id: z.string().nullable().optional(),
  sim_ts: z.number(),
  degraded: z.boolean().default(false),
  provenance: ProvenanceSchema.default('derived'),
  ranked: z.array(CaseRecommendItemSchema),
  explain: ExplainTraceSchema,
});
export type CaseRecommendResponse = z.infer<typeof CaseRecommendResponseSchema>;

export const HoldConflictPayloadSchema = z.object({
  request_id: z.string().nullable().optional(),
  sim_ts: z.number().optional(),
  provenance: ProvenanceSchema.default('derived'),
  reason_code: z.string().nullable().optional(),
  reason_params: z.record(z.string(), z.unknown()).optional(),
  reason: z.string(),
  conflict: z.boolean().default(true),
  override_allowed: z.boolean().default(true),
  next_best: z
    .array(
      z.object({
        hospital_id: z.string(),
        short_label: z.string().optional(),
        expected_time_min: z.number().optional(),
        available_slots: z.number().optional(),
      }),
    )
    .default([]),
});
export type HoldConflictPayload = z.infer<typeof HoldConflictPayloadSchema>;

export const FamilyTrackResponseSchema = z.object({
  request_id: z.string().nullable().optional(),
  sim_ts: z.number(),
  provenance: ProvenanceSchema.default('simulated'),
  token_id: z.string(),
  status: z.string(),
  destination: z.object({
    hospital_name: z.string(),
    area: z.string(),
  }),
  eta_range_min: z.tuple([z.number(), z.number()]),
  eta_mid_min: z.number(),
  ambulance_progress: z.number(),
  privacy_notice: z.string(),
});
export type FamilyTrackResponse = z.infer<typeof FamilyTrackResponseSchema>;

export const AuditVerifyResponseSchema = z.object({
  ok: z.boolean(),
  checked: z.number().int(),
  first_break_seq: z.number().int().nullable().optional(),
  chain_tip: z.string(),
  provenance: ProvenanceSchema.default('derived'),
});
export type AuditVerifyResponse = z.infer<typeof AuditVerifyResponseSchema>;

export const TrustProvenanceResponseSchema = z.object({
  sim_ts: z.number().optional(),
  provenance: ProvenanceSchema.default('derived'),
  global_notice: z.string(),
  matrix: z.array(
    z.object({
      dataset: z.string(),
      source: z.string(),
      provenance: ProvenanceSchema,
      penalty_weights_provenance: ProvenanceSchema.optional(),
    }),
  ),
  deliberately_excluded: z.array(z.string()).default([]),
});
export type TrustProvenanceResponse = z.infer<typeof TrustProvenanceResponseSchema>;

export const CrewBundleResponseSchema = z.object({
  city_id: z.string(),
  generated_at_sim: z.number(),
  provenance: ProvenanceSchema.default('simulated'),
  thresholds: z.object({
    pnr_threshold_min: z.number(),
    tau_minutes: z.number(),
  }),
  capability_matrix: z.record(z.string(), z.unknown()),
  hospitals: z.array(z.record(z.string(), z.unknown())),
  routes: z.record(z.string(), z.unknown()),
  flood_spots: z.array(z.record(z.string(), z.unknown())),
});
export type CrewBundleResponse = z.infer<typeof CrewBundleResponseSchema>;

export function safeValidate<S extends z.ZodTypeAny>(
  schema: S,
  raw: unknown,
  label: string,
): { ok: true; data: z.output<S> } | { ok: false; error: z.ZodError } {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    safeLogWarn(`Schema validation mismatch in ${label}`, parsed.error.issues);
    return { ok: false, error: parsed.error };
  }
  return { ok: true, data: parsed.data };
}

export function isKnownEventType(eventType: string): boolean {
  return (KNOWN_DOMAIN_EVENTS as readonly string[]).includes(eventType);
}
