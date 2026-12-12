import { z } from 'zod';

export const ResourceKeySchema = z.enum([
  'ct',
  'cathLab',
  'neurologist',
  'strokeTeam',
  'thrombolysis',
  'cardiologist',
  'traumaTeam',
  'OT',
  'blood',
  'bloodBank',
  'neurosurgeon',
  'obstetrician',
  'NICU',
  'ICU',
  'CCU',
  'ventilator',
]);
export type ResourceKey = z.infer<typeof ResourceKeySchema>;

export const ConditionTypeSchema = z.enum(['stroke', 'cardiac', 'trauma', 'obstetric', 'breathing']);
export type ConditionType = z.infer<typeof ConditionTypeSchema>;

export const ClaimSourceSchema = z.enum(['liveFeed', 'hospitalReply', 'crewReport', 'timePattern']);
export type ClaimSource = z.infer<typeof ClaimSourceSchema>;

export const FeedStatusSchema = z.enum(['live', 'stale', 'none']);
export type FeedStatus = z.infer<typeof FeedStatusSchema>;

export const ResponsivenessStateSchema = z.enum([
  'pending',
  'accepted',
  'declined',
  'need_5_min',
  'unconfirmed',
]);
export type ResponsivenessState = z.infer<typeof ResponsivenessStateSchema>;

export const ClaimSchema = z.object({
  id: z.string(),
  resource: ResourceKeySchema,
  available: z.boolean(),
  /** p_source in [0, 1] */
  value: z.number().min(0).max(1),
  source: ClaimSourceSchema,
  /** Simulation epoch minutes */
  timestampMin: z.number(),
  /** Base reliability assumption r in [0, 1] */
  reliability: z.number().min(0).max(1),
  /** Decay half-life parameter tau in minutes */
  tauMinutes: z.number().positive(),
  pPrior: z.number().min(0).max(1),
});
export type Claim = z.infer<typeof ClaimSchema>;

export const HospitalSchema = z.object({
  id: z.string(),
  name: z.string(),
  shortLabel: z.string(),
  area: z.string(),
  lat: z.number(),
  lng: z.number(),
  type: z.enum(['BMC', 'private', 'trust']),
  isIllustrativeScenario: z.boolean().default(false),
  capabilities: z.record(ResourceKeySchema, z.boolean()),
  capacity: z.record(z.string(), z.number().nonnegative()),
  confirmedUse: z.record(z.string(), z.number().nonnegative()),
  feedStatus: FeedStatusSchema,
  responsiveness: ResponsivenessStateSchema,
  declineReason: z.string().optional(),
  responsivenessUpdatedMin: z.number().optional(),
  claims: z.array(ClaimSchema),
  reliabilityStats: z.object({
    confirmed: z.number().nonnegative(),
    contradicted: z.number().nonnegative(),
  }),
  /** Scenario baseline door-to-treatment wait W_h in minutes */
  doorToTreatmentMin: z.number().nonnegative(),
  /** Scenario baseline detour cost D_h in minutes if rejected at door */
  detourPenaltyMin: z.number().nonnegative(),
  /** Scenario ETA bounds when referenced directly or computed via corridor */
  baseEtaMinRange: z.tuple([z.number(), z.number()]).optional(),
  baseEtaMidMin: z.number().optional(),
});
export type Hospital = z.infer<typeof HospitalSchema>;

export const AmbulanceOperatorSchema = z.enum(['MEMS108', 'private', 'NGO']);
export type AmbulanceOperator = z.infer<typeof AmbulanceOperatorSchema>;

export const AmbulanceSchema = z.object({
  id: z.string(),
  callsign: z.string(),
  operator: AmbulanceOperatorSchema,
  lat: z.number(),
  lng: z.number(),
  bearing: z.number(),
  status: z.enum(['idle', 'dispatched', 'en_route', 'arrived']),
  caseId: z.string().nullable(),
  routeKey: z.string().nullable(),
  progress: z.number().min(0).max(1),
  speedKmh: z.number().nonnegative(),
  inFloodZone: z.boolean().default(false),
  offlineMode: z.boolean().default(false),
  queuedSyncCount: z.number().nonnegative().default(0),
});
export type Ambulance = z.infer<typeof AmbulanceSchema>;

export const CaseStateSchema = z.enum([
  'CALL_RECEIVED',
  'ELIGIBILITY_FILTER',
  'RANKED',
  'ALERTED',
  'AWAITING_REPLY',
  'EN_ROUTE',
  'ARRIVED',
  'CLOSED',
]);
export type CaseState = z.infer<typeof CaseStateSchema>;

export const SoftHoldSchema = z.object({
  id: z.string(),
  caseId: z.string(),
  ambulanceId: z.string(),
  hospitalId: z.string(),
  resource: ResourceKeySchema,
  createdAtMin: z.number(),
  expiresAtMin: z.number(),
  status: z.enum(['active', 'expired', 'released', 'conflict']),
  override: z.boolean().optional(),
  releasedReason: z.string().nullable().optional(),
});
export type SoftHold = z.infer<typeof SoftHoldSchema>;

export const TimelineEventSchema = z.object({
  id: z.string(),
  simTimeMin: z.number(),
  wallTimeIso: z.string(),
  type: z.enum(['case', 'routing', 'prealert', 'hospital', 'hold', 'chaos', 'crew', 'privacy']),
  title: z.string(),
  detail: z.string(),
  severity: z.enum(['info', 'success', 'warn', 'critical']),
});
export type TimelineEvent = z.infer<typeof TimelineEventSchema>;

export const AuditEntrySchema = z.object({
  id: z.string(),
  wallTimeIso: z.string(),
  simTimeMin: z.number(),
  actor: z.enum(['engine', 'dispatcher', 'crew', 'hospital', 'chaos']),
  action: z.string(),
  caseId: z.string().optional(),
  hospitalId: z.string().optional(),
  details: z.string(),
  sim: z.literal(true),
});
export type AuditEntry = z.infer<typeof AuditEntrySchema>;

export const CaseSchema = z.object({
  id: z.string(),
  tokenId: z.string(),
  condition: ConditionTypeSchema,
  ageBand: z.string(),
  severity: z.enum(['critical', 'urgent', 'moderate']),
  locationName: z.string(),
  lat: z.number(),
  lng: z.number(),
  state: CaseStateSchema,
  primaryHospitalId: z.string().nullable(),
  backupHospitalId: z.string().nullable(),
  baselineNearestHospitalId: z.string().nullable(),
  pnrJunctionName: z.string(),
  pnrTimeRemainingMin: z.number(),
  pnrMarginMin: z.number(),
  pnrTriggered: z.boolean(),
  disclosureTier: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  autoExpiryHours: z.number(),
  greenCorridorStatus: z.enum(['none', 'requested', 'acknowledged']),
  playbook: z.record(z.string(), z.union([z.string(), z.boolean()])),
  timeline: z.array(TimelineEventSchema),
  createdAtMin: z.number(),
  isGoldenScenario: z.boolean().default(false),
});
export type EmergencyCase = z.infer<typeof CaseSchema>;

export interface FloodSpot {
  id: string;
  name: string;
  ward: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  severityWeight: number;
  flooded: boolean;
  simPenaltyMin: number;
}

export interface EngineAssumptions {
  rLiveFeed: number;
  rHospitalReply: number;
  rCrewReport: number;
  tauMinutes: number;
  pnrThresholdMin: number;
  softHoldDurationMin: number;
  ambulanceSpeedFactor: number;
  seed: number;
}
