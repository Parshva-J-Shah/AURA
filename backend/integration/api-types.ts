// Auto-generated from FastAPI OpenAPI schema by scripts/gen_integration.py.
// Reference artifact only — NEVER copy automatically into src/.

export interface AcquireHoldRequest {
  ambulance_id?: string;
  case_id: string;
  duration_min?: number;
  hospital_id: string;
  override?: boolean;
  override_reason?: string | null;
  resource?: string;
}

export interface AmbulanceOfflineRequest {
  mode?: "offline" | "tunnel" | null;
  offline?: boolean | null;
}

export interface ArriveCaseRequest {
  close_case?: boolean;
  resource?: string | null;
  was_available_as_expected?: boolean;
}

export interface BenchmarkRunRequest {
  assumptions?: EngineAssumptionsModel | null;
  cohort_overrides?: Array<Record<string, unknown>> | null;
  prealert_door_saving_min?: number;
  total_cases?: number;
  true_ready_live_prob?: number;
  true_ready_stale_prob?: number;
}

export interface CancelCaseRequest {
  reason?: string;
}

export interface ChaosMonkeyRequest {
  action?: string;
}

export type ConditionType = "stroke" | "cardiac" | "trauma" | "obstetric" | "breathing";

export interface CounterfactualForkRequest {
  case_id?: string;
  decision?: string;
  hospital_id?: string | null;
  seq: number;
}

export interface CreateCaseRequest {
  age_band?: string;
  condition: ConditionType;
  lat: number;
  lng: number;
  location_name: string;
  severity?: "critical" | "urgent";
}

export interface CrewQueuedEvent {
  ambulance_id?: string;
  case_id?: string | null;
  client_seq: number;
  client_ts: number;
  event_type: "position" | "arrival_report" | "hold_request" | "handshake_override";
  idempotency_key: string;
  payload?: Record<string, unknown>;
}

export interface CrewSyncRequest {
  ambulance_id?: string;
  events?: Array<CrewQueuedEvent>;
}

export interface DemoLoginRequest {
  actor_id?: string;
  case_id?: string | null;
  role: Role;
}

export interface DisclosureTierRequest {
  tier: 1 | 2 | 3;
}

export interface DivertCaseRequest {
  reason?: string;
}

export interface EngineAssumptionsModel {
  ambulanceSpeedFactor?: number;
  pnrThresholdMin?: number;
  provenance?: Provenance;
  rCrewReport?: number;
  rHospitalReply?: number;
  rLiveFeed?: number;
  seed?: number;
  softHoldDurationMin?: number;
  tauMinutes?: number;
}

export interface HTTPValidationError {
  detail?: Array<ValidationError>;
}

export interface HandshakeReplyRequest {
  hospital_id: string;
  reason?: string | null;
  state: HandshakeState;
}

export type HandshakeState = "PENDING" | "ACCEPTED" | "DECLINED" | "NEED_5_MIN" | "UNCONFIRMED";

export interface HealthResponse {
  degraded: boolean;
  environment: string;
  provenance: string;
  service: string;
  status: string;
  version: string;
}

export interface OverrideCaseRequest {
  hospital_id: string;
  reason?: string;
}

export interface PositionUpdateRequest {
  bearing?: number;
  lat: number;
  lng: number;
  progress?: number | null;
  speed_kmh?: number;
}

export type Provenance = "real" | "simulated" | "assumption" | "derived";

export interface ReadyResponse {
  components: Record<string, unknown>;
  degradation_rung: string;
  degraded: boolean;
  notes: Array<string>;
  provenance: string;
  ready: boolean;
}

export interface ResourceToggleRequest {
  available?: boolean;
  p_prior?: number;
  reliability?: number | null;
  resource: string;
}

export type Role = "dispatcher" | "crew" | "hospital" | "family" | "judge" | "admin";

export interface SimHourRequest {
  hour_of_day: number;
}

export interface SimPauseRequest {
  paused: boolean;
}

export interface SimSpeedRequest {
  speed: number;
}

export interface ValidationError {
  ctx?: Record<string, unknown>;
  input?: unknown;
  loc: Array<string | number>;
  msg: string;
  type: string;
}

export type WeatherMode = "clear" | "overcast" | "lightRain" | "heavyRain" | "floodAlert";

export interface WeatherUpdateRequest {
  flood_spot_ids?: Array<string> | null;
  rainfall_mm_hr?: number;
  weather_mode: WeatherMode | string;
}
