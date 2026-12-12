from __future__ import annotations

from enum import StrEnum
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class Provenance(StrEnum):
    REAL = "real"
    SIMULATED = "simulated"
    ASSUMPTION = "assumption"
    DERIVED = "derived"


class Role(StrEnum):
    DISPATCHER = "dispatcher"
    CREW = "crew"
    HOSPITAL = "hospital"
    FAMILY = "family"
    JUDGE = "judge"
    ADMIN = "admin"


class ConditionType(StrEnum):
    STROKE = "stroke"
    CARDIAC = "cardiac"
    TRAUMA = "trauma"
    OBSTETRIC = "obstetric"
    BREATHING = "breathing"


class ResourceKey(StrEnum):
    CT = "ct"
    CATH_LAB = "cathLab"
    NEUROLOGIST = "neurologist"
    STROKE_TEAM = "strokeTeam"
    THROMBOLYSIS = "thrombolysis"
    CARDIOLOGIST = "cardiologist"
    TRAUMA_TEAM = "traumaTeam"
    OT = "OT"
    BLOOD = "blood"
    BLOOD_BANK = "bloodBank"
    NEUROSURGEON = "neurosurgeon"
    OBSTETRICIAN = "obstetrician"
    NICU = "NICU"
    ICU = "ICU"
    CCU = "CCU"
    VENTILATOR = "ventilator"


_RESOURCE_ALIASES: dict[str, ResourceKey] = {
    "ct": ResourceKey.CT,
    "cath_lab": ResourceKey.CATH_LAB,
    "cathlab": ResourceKey.CATH_LAB,
    "neurologist": ResourceKey.NEUROLOGIST,
    "stroke_team": ResourceKey.STROKE_TEAM,
    "stroketeam": ResourceKey.STROKE_TEAM,
    "thrombolysis": ResourceKey.THROMBOLYSIS,
    "cardiologist": ResourceKey.CARDIOLOGIST,
    "trauma_team": ResourceKey.TRAUMA_TEAM,
    "traumateam": ResourceKey.TRAUMA_TEAM,
    "ot": ResourceKey.OT,
    "blood": ResourceKey.BLOOD,
    "blood_bank": ResourceKey.BLOOD_BANK,
    "bloodbank": ResourceKey.BLOOD_BANK,
    "neurosurgeon": ResourceKey.NEUROSURGEON,
    "obstetrician": ResourceKey.OBSTETRICIAN,
    "nicu": ResourceKey.NICU,
    "icu": ResourceKey.ICU,
    "icu_bed": ResourceKey.ICU,
    "ccu": ResourceKey.CCU,
    "ccu_bed": ResourceKey.CCU,
    "ventilator": ResourceKey.VENTILATOR,
}


def normalize_resource_key(value: str) -> ResourceKey:
    """Accept both frozen frontend camelCase keys and prompt snake_case aliases."""
    key = value.strip()
    if key in ResourceKey._value2member_map_:
        return ResourceKey(key)
    normalized = _RESOURCE_ALIASES.get(key.lower())
    if normalized is not None:
        return normalized
    raise ValueError(f"Unsupported resource kind: {value}")


class ClaimSource(StrEnum):
    LIVE_FEED = "liveFeed"
    HOSPITAL_REPLY = "hospitalReply"
    CREW_REPORT = "crewReport"
    TIME_PATTERN = "timePattern"


_SOURCE_ALIASES: dict[str, ClaimSource] = {
    "livefeed": ClaimSource.LIVE_FEED,
    "live_feed": ClaimSource.LIVE_FEED,
    "hospitalreply": ClaimSource.HOSPITAL_REPLY,
    "hospital_reply": ClaimSource.HOSPITAL_REPLY,
    "crewreport": ClaimSource.CREW_REPORT,
    "crew_report": ClaimSource.CREW_REPORT,
    "timepattern": ClaimSource.TIME_PATTERN,
    "time_pattern": ClaimSource.TIME_PATTERN,
}


def normalize_claim_source(value: str) -> ClaimSource:
    key = value.strip()
    if key in ClaimSource._value2member_map_:
        return ClaimSource(key)
    normalized = _SOURCE_ALIASES.get(key.lower())
    if normalized is not None:
        return normalized
    raise ValueError(f"Unsupported claim source: {value}")


class FeedStatus(StrEnum):
    LIVE = "live"
    STALE = "stale"
    NONE = "none"


class HandshakeState(StrEnum):
    PENDING = "PENDING"
    ACCEPTED = "ACCEPTED"
    DECLINED = "DECLINED"
    NEED_5_MIN = "NEED_5_MIN"
    UNCONFIRMED = "UNCONFIRMED"


def handshake_to_frontend_responsiveness(state: HandshakeState) -> str:
    return state.value.lower()


class ResourceConfirmationState(StrEnum):
    UNCONFIRMED = "UNCONFIRMED"
    CONFIRMED = "CONFIRMED"
    CONTRADICTED = "CONTRADICTED"


class CaseState(StrEnum):
    CALL_RECEIVED = "CALL_RECEIVED"
    ELIGIBILITY_FILTER = "ELIGIBILITY_FILTER"
    RANKED = "RANKED"
    ALERTED = "ALERTED"
    AWAITING_REPLY = "AWAITING_REPLY"
    EN_ROUTE = "EN_ROUTE"
    DIVERTED = "DIVERTED"
    UNCONFIRMED_ESCALATED = "UNCONFIRMED_ESCALATED"
    ARRIVED = "ARRIVED"
    CLOSED = "CLOSED"
    CANCELLED = "CANCELLED"


def case_state_to_frontend(state: CaseState) -> str:
    """Map extended backend states onto frozen 8-state frontend CaseStateSchema."""
    if state == CaseState.DIVERTED:
        return CaseState.EN_ROUTE.value
    if state == CaseState.UNCONFIRMED_ESCALATED:
        return CaseState.AWAITING_REPLY.value
    if state == CaseState.CANCELLED:
        return CaseState.CLOSED.value
    return state.value


class WeatherMode(StrEnum):
    CLEAR = "clear"
    OVERCAST = "overcast"
    LIGHT_RAIN = "lightRain"
    HEAVY_RAIN = "heavyRain"
    FLOOD_ALERT = "floodAlert"


def normalize_weather_mode(mode: WeatherMode | str) -> WeatherMode:
    if isinstance(mode, WeatherMode):
        return mode
    raw = mode.strip()
    if raw == "light_rain":
        return WeatherMode.LIGHT_RAIN
    if raw == "heavy_rain":
        return WeatherMode.HEAVY_RAIN
    if raw == "flood_alert":
        return WeatherMode.FLOOD_ALERT
    return WeatherMode(raw)


def weather_to_frontend(
    mode: WeatherMode,
) -> Literal["clear", "overcast", "heavyRain", "floodAlert"]:
    if mode == WeatherMode.LIGHT_RAIN:
        return "overcast"
    return mode.value  # type: ignore[return-value]


class SoftHoldStatus(StrEnum):
    ACTIVE = "active"
    EXPIRED = "expired"
    RELEASED = "released"
    CONFLICT = "conflict"


class AmbulanceOperator(StrEnum):
    MEMS108 = "MEMS108"
    PRIVATE = "private"
    NGO = "NGO"


class HospitalType(StrEnum):
    BMC = "BMC"
    PRIVATE = "private"
    TRUST = "trust"


class EngineAssumptionsModel(BaseModel):
    model_config = ConfigDict(extra="forbid")

    r_live_feed: float = Field(0.95, ge=0.1, le=0.99, alias="rLiveFeed")
    r_hospital_reply: float = Field(0.90, ge=0.1, le=0.99, alias="rHospitalReply")
    r_crew_report: float = Field(0.70, ge=0.1, le=0.99, alias="rCrewReport")
    tau_minutes: float = Field(30.0, ge=1.0, le=240.0, alias="tauMinutes")
    pnr_threshold_min: float = Field(3.0, ge=0.5, le=20.0, alias="pnrThresholdMin")
    soft_hold_duration_min: float = Field(10.0, ge=1.0, le=60.0, alias="softHoldDurationMin")
    ambulance_speed_factor: float = Field(1.0, ge=0.4, le=2.0, alias="ambulanceSpeedFactor")
    seed: int = 202604
    provenance: Provenance = Provenance.ASSUMPTION

    model_config = ConfigDict(populate_by_name=True, extra="forbid")


class ClaimModel(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    hospital_id: str | None = Field(default=None, alias="hospitalId")
    resource: ResourceKey
    available: bool
    value: float = Field(ge=0.0, le=1.0)
    source: ClaimSource
    timestamp_min: float = Field(alias="timestampMin")
    reliability: float = Field(ge=0.0, le=1.0)
    tau_minutes: float = Field(default=30.0, gt=0.0, alias="tauMinutes")
    p_prior: float = Field(default=0.5, ge=0.0, le=1.0, alias="pPrior")
    status: str = "CONFIRMED"
    provenance: Provenance = Provenance.SIMULATED

    @field_validator("resource", mode="before")
    @classmethod
    def _norm_res(cls, v: Any) -> ResourceKey:
        return v if isinstance(v, ResourceKey) else normalize_resource_key(str(v))

    @field_validator("source", mode="before")
    @classmethod
    def _norm_src(cls, v: Any) -> ClaimSource:
        return v if isinstance(v, ClaimSource) else normalize_claim_source(str(v))


class ReliabilityStatsModel(BaseModel):
    confirmed: int = 0
    contradicted: int = 0


class ResponsivenessStatsModel(BaseModel):
    replied_in_time_n: int = 0
    total_n: int = 0
    median_reply_s: float = 0.0
    score: float = 1.0


class HospitalModel(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    name: str
    short_label: str = Field(alias="shortLabel")
    area: str
    zone: str = "Central"
    ward: str = "Unknown"
    lat: float
    lng: float
    type: HospitalType
    is_illustrative_scenario: bool = Field(default=False, alias="isIllustrativeScenario")
    capabilities: dict[str, bool]
    capacity: dict[str, int]
    confirmed_use: dict[str, int] = Field(alias="confirmedUse")
    feed_status: FeedStatus = Field(alias="feedStatus")
    responsiveness: str = "pending"
    decline_reason: str | None = Field(default=None, alias="declineReason")
    responsiveness_updated_min: float | None = Field(default=None, alias="responsivenessUpdatedMin")
    persona: str = "reliable"
    claims: list[ClaimModel] = Field(default_factory=list)
    reliability_stats: ReliabilityStatsModel = Field(
        default_factory=ReliabilityStatsModel, alias="reliabilityStats"
    )
    responsiveness_stats: ResponsivenessStatsModel = Field(
        default_factory=ResponsivenessStatsModel, alias="responsivenessStats"
    )
    door_to_treatment_min: float = Field(default=16.0, alias="doorToTreatmentMin")
    detour_penalty_min: float = Field(default=16.0, alias="detourPenaltyMin")
    base_eta_min_range: tuple[float, float] | None = Field(default=None, alias="baseEtaMinRange")
    base_eta_mid_min: float | None = Field(default=None, alias="baseEtaMidMin")
    geo_provenance: Provenance = Provenance.REAL
    capability_provenance: Provenance = Provenance.SIMULATED


class FloodSpotModel(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    name: str
    ward: str
    lat: float
    lng: float
    radius_meters: int = Field(alias="radiusMeters")
    severity_weight: float = Field(alias="severityWeight")
    flooded: bool = False
    sim_penalty_min: float = Field(alias="simPenaltyMin")
    approximate: bool = True
    snapped_to_osm: bool = True
    geo_provenance: Provenance = Provenance.REAL
    penalty_provenance: Provenance = Provenance.ASSUMPTION


class SoftHoldModel(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    case_id: str = Field(alias="caseId")
    ambulance_id: str = Field(alias="ambulanceId")
    hospital_id: str = Field(alias="hospitalId")
    resource: ResourceKey
    created_at_min: float = Field(alias="createdAtMin")
    expires_at_min: float = Field(alias="expiresAtMin")
    status: SoftHoldStatus = SoftHoldStatus.ACTIVE
    override: bool = False
    released_reason: str | None = Field(default=None, alias="releasedReason")
    provenance: Provenance = Provenance.SIMULATED


class AmbulanceModel(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    callsign: str
    operator: AmbulanceOperator
    lat: float
    lng: float
    bearing: float = 0.0
    status: Literal["idle", "en_route", "at_hospital"] = "idle"
    case_id: str | None = Field(default=None, alias="caseId")
    route_key: str | None = Field(default=None, alias="routeKey")
    progress: float = 0.0
    speed_kmh: float = Field(default=0.0, alias="speedKmh")
    in_flood_zone: bool = Field(default=False, alias="inFloodZone")
    offline_mode: bool = Field(default=False, alias="offlineMode")
    queued_sync_count: int = Field(default=0, alias="queuedSyncCount")
    connectivity: Literal["online", "offline", "tunnel"] = "online"
    last_seen_sim: float = Field(default=100.0, alias="lastSeenSim")
    extrapolated: bool = False
    provenance: Provenance = Provenance.SIMULATED


class CaseModel(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    id: str
    token_id: str = Field(alias="tokenId")
    condition: ConditionType
    age_band: str = Field(alias="ageBand")
    severity: Literal["critical", "urgent"]
    location_name: str = Field(alias="locationName")
    lat: float
    lng: float
    state: CaseState
    primary_hospital_id: str | None = Field(default=None, alias="primaryHospitalId")
    backup_hospital_id: str | None = Field(default=None, alias="backupHospitalId")
    baseline_nearest_hospital_id: str | None = Field(
        default=None, alias="baselineNearestHospitalId"
    )
    pnr_junction_name: str = Field(default="Dadar TT Flyover", alias="pnrJunctionName")
    pnr_time_remaining_min: float = Field(default=8.0, alias="pnrTimeRemainingMin")
    pnr_margin_min: float = Field(default=8.6, alias="pnrMarginMin")
    pnr_triggered: bool = Field(default=False, alias="pnrTriggered")
    disclosure_tier: Literal[0, 1, 2, 3] = Field(default=1, alias="disclosureTier")
    auto_expiry_hours: int = Field(default=24, alias="autoExpiryHours")
    green_corridor_status: Literal["none", "requested", "acknowledged"] = Field(
        default="none", alias="greenCorridorStatus"
    )
    playbook: dict[str, str | bool] = Field(default_factory=dict)
    created_at_min: float = Field(alias="createdAtMin")
    closed_at_min: float | None = Field(default=None, alias="closedAtMin")
    is_golden_scenario: bool = Field(default=False, alias="isGoldenScenario")
    provenance: Provenance = Provenance.SIMULATED


class ApiMetaEnvelope(BaseModel):
    request_id: str | None = None
    sim_ts: float
    degraded: bool = False
    provenance: Provenance = Provenance.DERIVED
