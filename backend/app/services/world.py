from __future__ import annotations

import asyncio
import hashlib
import hmac
import json
from dataclasses import dataclass, field
from typing import Any

from pydantic import BaseModel
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit.eventstore import EventStore
from app.cities.loader import CityPackConfig
from app.engine.clock import SimClock
from app.engine.explain import ExplainTrace, build_explanation
from app.engine.ranking import RankingBundle, rank_hospitals_for_case
from app.engine.reliability import apply_reliability_feedback, compute_frontend_trust_score
from app.engine.responsiveness import responsiveness_chip, update_responsiveness_stats
from app.engine.rng import Mulberry32
from app.engine.state_machine import assert_transition_allowed
from app.ingest.flood_spots import load_flood_spots_geojson
from app.ingest.osm_hospitals import load_osm_hospitals_snapshot
from app.models.db import (
    AmbulanceORM,
    CaseORM,
    ClaimORM,
    HandshakeORM,
    HospitalORM,
    ReliabilityStatORM,
    ResourceConfirmationORM,
    ResponsivenessStatORM,
    SoftHoldORM,
)
from app.models.errors import AuraError
from app.models.events import DomainEventType
from app.models.schemas import (
    AmbulanceModel,
    AmbulanceOperator,
    CaseModel,
    CaseState,
    ClaimModel,
    ClaimSource,
    ConditionType,
    EngineAssumptionsModel,
    FeedStatus,
    FloodSpotModel,
    HandshakeState,
    HospitalModel,
    HospitalType,
    Provenance,
    ReliabilityStatsModel,
    ResourceKey,
    ResponsivenessStatsModel,
    Role,
    SoftHoldModel,
    SoftHoldStatus,
    WeatherMode,
    case_state_to_frontend,
    handshake_to_frontend_responsiveness,
    normalize_resource_key,
)
from app.realtime.adapter import build_state_sync_bus_event
from app.realtime.bus import EventBus
from app.realtime.replay_buffer import ReplayBuffer
from app.services.persister import WriteAheadPersister


class HandshakeRecord(BaseModel):
    id: str
    case_id: str
    hospital_id: str
    state: HandshakeState
    reason: str | None = None
    asked_at_sim: float
    replied_at_sim: float | None = None
    timeout_at_sim: float


class ResourceConfirmRecord(BaseModel):
    id: str
    hospital_id: str
    resource: ResourceKey
    available: bool
    state: str  # CONFIRMED | CONTRADICTED | UNCONFIRMED
    confirmed_by_role: str
    confirmed_at_sim: float
    expires_at_sim: float


@dataclass
class WorldService:
    """Single source of truth for runtime world state, engine calls, and DB sync."""

    city_pack: CityPackConfig
    clock: SimClock
    rng: Mulberry32
    event_store: EventStore
    replay_buffer: ReplayBuffer
    bus: EventBus
    persister: WriteAheadPersister
    token_secret: str
    data_dir: Any

    hospitals: dict[str, HospitalModel] = field(default_factory=dict)
    flood_spots: dict[str, FloodSpotModel] = field(default_factory=dict)
    cases: dict[str, CaseModel] = field(default_factory=dict)
    handshakes: dict[tuple[str, str], HandshakeRecord] = field(default_factory=dict)
    resource_confirmations: dict[tuple[str, str], ResourceConfirmRecord] = field(
        default_factory=dict
    )
    ambulances: dict[str, AmbulanceModel] = field(default_factory=dict)
    holds: list[SoftHoldModel] = field(default_factory=list)
    assumptions: EngineAssumptionsModel = field(default_factory=EngineAssumptionsModel)

    hour_of_day: int = 18
    weather_mode: WeatherMode = WeatherMode.OVERCAST
    rainfall_mm_hr: float = 0.0
    selected_case_id: str = "case-demo-01"
    selected_hospital_id: str = "hosp-b"
    paused: bool = False
    chaos_monkey_active: bool = False
    sms_outbox: list[dict[str, Any]] = field(default_factory=list)
    consents: dict[str, dict[str, Any]] = field(default_factory=dict)
    disclosures: list[dict[str, Any]] = field(default_factory=list)
    case_timelines: dict[str, list[dict[str, Any]]] = field(default_factory=dict)
    recent_audit_entries: list[dict[str, Any]] = field(default_factory=list)
    last_replay_chain_tip: str | None = None

    _id_counter: int = 0
    _hold_locks: dict[tuple[str, str], asyncio.Lock] = field(default_factory=dict)
    _idempotency: dict[str, tuple[int, dict[str, Any]]] = field(default_factory=dict)

    def next_seq_id(self, prefix: str) -> str:
        self._id_counter += 1
        rand_hex = f"{int(self.rng.next_float() * 0xFFFFFF):06x}"
        return f"{prefix}-{int(self.clock.now_min())}-{self._id_counter:04d}-{rand_hex}"

    def make_case_token(self, case_id: str) -> str:
        digest = hmac.new(
            self.token_secret.encode("utf-8"),
            f"{case_id}:{self.assumptions.seed}".encode(),
            hashlib.sha256,
        ).hexdigest()[:10]
        return f"trk-{digest}"

    def _get_hold_lock(self, hospital_id: str, resource: str) -> asyncio.Lock:
        key = (hospital_id, resource)
        if key not in self._hold_locks:
            self._hold_locks[key] = asyncio.Lock()
        return self._hold_locks[key]

    def load_defaults_in_memory(self) -> None:
        self.hospitals.clear()
        self.flood_spots.clear()
        self.cases.clear()
        self.handshakes.clear()
        self.resource_confirmations.clear()
        self.ambulances.clear()
        self.holds.clear()
        self.case_timelines.clear()
        self.recent_audit_entries.clear()
        self.consents.clear()
        self.disclosures.clear()
        self._idempotency.clear()
        self.selected_case_id = "case-demo-01"
        self.selected_hospital_id = "hosp-b"
        self.paused = False
        self.chaos_monkey_active = False
        self.clock.paused = False
        self.clock.speed_multiplier = 1.0
        self.clock.set_time(100.0)
        self.hour_of_day = 18
        self.weather_mode = WeatherMode.OVERCAST
        self.rainfall_mm_hr = 0.0
        self.assumptions = EngineAssumptionsModel()

        for h_raw in load_osm_hospitals_snapshot(self.data_dir):
            h = HospitalModel.model_validate(h_raw)
            self.hospitals[h.id] = h
            for cl in h.claims:
                if cl.source == ClaimSource.HOSPITAL_REPLY:
                    self.resource_confirmations[(h.id, cl.resource.value)] = ResourceConfirmRecord(
                        id=f"rc-{cl.id}",
                        hospital_id=h.id,
                        resource=cl.resource,
                        available=cl.available,
                        state="CONFIRMED" if cl.available else "CONTRADICTED",
                        confirmed_by_role="hospital",
                        confirmed_at_sim=cl.timestamp_min,
                        expires_at_sim=cl.timestamp_min + 30.0,
                    )

        for f_raw in load_flood_spots_geojson(self.data_dir):
            f = FloodSpotModel.model_validate(f_raw)
            self.flood_spots[f.id] = f

        cardiac_pb = dict(self.city_pack.capability_matrix["cardiac"].default_playbook)
        self.cases["case-demo-01"] = CaseModel(
            id="case-demo-01",
            token_id="demo-01",
            condition=ConditionType.CARDIAC,
            age_band="55-64 yrs",
            severity="critical",
            location_name="Ghatkopar East (LBS / Pant Nagar)",
            lat=19.086,
            lng=72.9082,
            state=CaseState.AWAITING_REPLY,
            primary_hospital_id="hosp-b",
            backup_hospital_id="hosp-c",
            baseline_nearest_hospital_id="hosp-a",
            pnr_junction_name="Dadar TT Flyover",
            pnr_time_remaining_min=8.0,
            pnr_margin_min=8.6,
            pnr_triggered=False,
            disclosure_tier=1,
            playbook=cardiac_pb,
            created_at_min=98.0,
            is_golden_scenario=True,
        )
        self.handshakes[("case-demo-01", "hosp-b")] = HandshakeRecord(
            id="hs-demo-01-b",
            case_id="case-demo-01",
            hospital_id="hosp-b",
            state=HandshakeState.PENDING,
            asked_at_sim=99.0,
            timeout_at_sim=104.0,
        )
        self.handshakes[("case-demo-01", "hosp-c")] = HandshakeRecord(
            id="hs-demo-01-c",
            case_id="case-demo-01",
            hospital_id="hosp-c",
            state=HandshakeState.PENDING,
            asked_at_sim=99.0,
            timeout_at_sim=104.0,
        )

        self.ambulances["amb-108-01"] = AmbulanceModel(
            id="amb-108-01",
            callsign="MH-01-108-A1",
            operator=AmbulanceOperator.MEMS108,
            lat=19.078,
            lng=72.899,
            bearing=225.0,
            status="en_route",
            case_id="case-demo-01",
            route_key="ghatkopar->hosp-b",
            progress=0.14,
            speed_kmh=21.0,
        )
        self.holds = [
            SoftHoldModel(
                id="hold-case-demo-01-hosp-b-cathLab",
                case_id="case-demo-01",
                ambulance_id="amb-108-01",
                hospital_id="hosp-b",
                resource=ResourceKey.CATH_LAB,
                created_at_min=100.0,
                expires_at_min=110.0,
                status=SoftHoldStatus.ACTIVE,
            ),
            SoftHoldModel(
                id="hold-case-demo-01-hosp-c-cathLab",
                case_id="case-demo-01",
                ambulance_id="amb-108-01",
                hospital_id="hosp-c",
                resource=ResourceKey.CATH_LAB,
                created_at_min=100.0,
                expires_at_min=110.0,
                status=SoftHoldStatus.ACTIVE,
            ),
        ]

    async def bootstrap_from_db(self, session_factory: Any) -> None:
        self.load_defaults_in_memory()
        if session_factory is None:
            return
        try:
            async with session_factory() as session:
                hosp_rows = (await session.execute(select(HospitalORM))).scalars().all()
                if not hosp_rows:
                    return
                claim_rows = (await session.execute(select(ClaimORM))).scalars().all()
                rel_rows = (await session.execute(select(ReliabilityStatORM))).scalars().all()
                resp_rows = (await session.execute(select(ResponsivenessStatORM))).scalars().all()
                rc_rows = (await session.execute(select(ResourceConfirmationORM))).scalars().all()
                case_rows = (await session.execute(select(CaseORM))).scalars().all()
                hs_rows = (await session.execute(select(HandshakeORM))).scalars().all()
                amb_rows = (await session.execute(select(AmbulanceORM))).scalars().all()
                hold_rows = (await session.execute(select(SoftHoldORM))).scalars().all()

            claims_by_hosp: dict[str, list[ClaimModel]] = {}
            for c in claim_rows:
                claims_by_hosp.setdefault(c.hospital_id, []).append(
                    ClaimModel(
                        id=c.id,
                        hospital_id=c.hospital_id,
                        resource=normalize_resource_key(c.resource),
                        available=c.available,
                        value=c.value,
                        source=ClaimSource(c.source),
                        timestamp_min=c.observed_at_sim,
                        reliability=c.reliability,
                        tau_minutes=c.tau_minutes,
                        p_prior=c.p_prior,
                        status=c.status,
                        provenance=Provenance(c.provenance),
                    )
                )

            rel_by_hosp: dict[str, ReliabilityStatsModel] = {}
            for r in rel_rows:
                rel_by_hosp[r.hospital_id] = ReliabilityStatsModel(
                    confirmed=r.confirmed_n, contradicted=r.contradicted_n
                )

            resp_by_hosp: dict[str, ResponsivenessStatsModel] = {}
            for rp in resp_rows:
                score = round(rp.replied_in_time_n / rp.total_n, 2) if rp.total_n > 0 else 1.0
                resp_by_hosp[rp.hospital_id] = ResponsivenessStatsModel(
                    replied_in_time_n=rp.replied_in_time_n,
                    total_n=rp.total_n,
                    median_reply_s=rp.median_reply_s,
                    score=score,
                )

            self.hospitals.clear()
            for h in hosp_rows:
                base_range = None
                base_mid = None
                if isinstance(h.base_eta_json, dict) and "range" in h.base_eta_json:
                    rng_val = h.base_eta_json["range"]
                    base_range = (float(rng_val[0]), float(rng_val[1]))
                    base_mid = float(h.base_eta_json["mid"])
                self.hospitals[h.id] = HospitalModel(
                    id=h.id,
                    name=h.name,
                    short_label=h.short_label,
                    area=h.area,
                    zone=h.zone,
                    ward=h.ward,
                    lat=h.lat,
                    lng=h.lng,
                    type=HospitalType(h.type),
                    is_illustrative_scenario=h.is_illustrative_scenario,
                    capabilities=dict(h.capabilities_json),
                    capacity=dict(h.capacity_json),
                    confirmed_use=dict(h.confirmed_use_json),
                    feed_status=FeedStatus(h.feed_status),
                    persona=h.persona,
                    claims=claims_by_hosp.get(h.id, []),
                    reliability_stats=rel_by_hosp.get(h.id, ReliabilityStatsModel()),
                    responsiveness_stats=resp_by_hosp.get(h.id, ResponsivenessStatsModel()),
                    door_to_treatment_min=h.door_to_treatment_min,
                    detour_penalty_min=h.detour_penalty_min,
                    base_eta_min_range=base_range,
                    base_eta_mid_min=base_mid,
                    geo_provenance=Provenance(h.provenance),
                )

            self.resource_confirmations.clear()
            for rc in rc_rows:
                self.resource_confirmations[(rc.hospital_id, rc.resource)] = ResourceConfirmRecord(
                    id=rc.id,
                    hospital_id=rc.hospital_id,
                    resource=normalize_resource_key(rc.resource),
                    available=rc.available,
                    state=rc.state,
                    confirmed_by_role=rc.confirmed_by_role,
                    confirmed_at_sim=rc.confirmed_at_sim,
                    expires_at_sim=rc.expires_at_sim,
                )

            self.cases.clear()
            for cs in case_rows:
                pnr = dict(cs.pnr_json or {})
                tier_val = cs.disclosure_tier if cs.disclosure_tier in (0, 1, 2, 3) else 1
                gc_val = (
                    cs.green_corridor_status
                    if cs.green_corridor_status in ("none", "requested", "acknowledged")
                    else "none"
                )
                self.cases[cs.id] = CaseModel(
                    id=cs.id,
                    token_id=cs.token_id,
                    condition=ConditionType(cs.condition),
                    age_band=cs.age_band,
                    severity="critical" if cs.severity == "critical" else "urgent",
                    location_name=cs.location_name,
                    lat=cs.lat,
                    lng=cs.lng,
                    state=CaseState(cs.state),
                    primary_hospital_id=cs.primary_hospital_id,
                    backup_hospital_id=cs.backup_hospital_id,
                    baseline_nearest_hospital_id=cs.baseline_nearest_id,
                    pnr_junction_name=str(pnr.get("junctionName", "Dadar TT Flyover")),
                    pnr_time_remaining_min=float(pnr.get("timeRemainingMin", 8.0)),
                    pnr_margin_min=float(pnr.get("marginMin", 8.6)),
                    pnr_triggered=bool(pnr.get("triggered", False)),
                    disclosure_tier=tier_val,
                    green_corridor_status=gc_val,
                    playbook=dict(cs.playbook_json or {}),
                    created_at_min=cs.created_at_sim,
                    closed_at_min=cs.closed_at_sim,
                    is_golden_scenario=cs.is_golden,
                )

            self.handshakes.clear()
            for hs in hs_rows:
                rec = HandshakeRecord(
                    id=hs.id,
                    case_id=hs.case_id,
                    hospital_id=hs.hospital_id,
                    state=HandshakeState(hs.state),
                    reason=hs.reason,
                    asked_at_sim=hs.asked_at_sim,
                    replied_at_sim=hs.replied_at_sim,
                    timeout_at_sim=hs.timeout_at_sim,
                )
                self.handshakes[(hs.case_id, hs.hospital_id)] = rec
                if hs.case_id == self.selected_case_id and hs.hospital_id in self.hospitals:
                    self.hospitals[
                        hs.hospital_id
                    ].responsiveness = handshake_to_frontend_responsiveness(rec.state)
                    self.hospitals[hs.hospital_id].decline_reason = rec.reason
                    self.hospitals[hs.hospital_id].responsiveness_updated_min = rec.replied_at_sim

            self.ambulances.clear()
            for amb in amb_rows:
                st_val = amb.status if amb.status in ("idle", "en_route", "at_hospital") else "idle"
                conn_val = (
                    amb.connectivity
                    if amb.connectivity in ("online", "offline", "tunnel")
                    else "online"
                )
                self.ambulances[amb.id] = AmbulanceModel(
                    id=amb.id,
                    callsign=amb.callsign,
                    operator=AmbulanceOperator(amb.operator),
                    lat=amb.lat,
                    lng=amb.lng,
                    bearing=amb.bearing,
                    speed_kmh=amb.speed_kmh,
                    status=st_val,
                    case_id=amb.case_id,
                    route_key=amb.route_key,
                    progress=amb.progress,
                    offline_mode=amb.connectivity != "online",
                    connectivity=conn_val,
                    last_seen_sim=amb.last_seen_sim,
                    extrapolated=amb.extrapolated,
                )

            self.holds = [
                SoftHoldModel(
                    id=sh.id,
                    case_id=sh.case_id,
                    ambulance_id=sh.ambulance_id,
                    hospital_id=sh.hospital_id,
                    resource=normalize_resource_key(sh.resource),
                    created_at_min=sh.created_at_sim,
                    expires_at_min=sh.expires_at_sim,
                    status=SoftHoldStatus(sh.status),
                    override=(
                        sh.status == SoftHoldStatus.ACTIVE.value and bool(sh.released_reason)
                    ),
                    released_reason=sh.released_reason,
                )
                for sh in hold_rows
            ]
        except Exception:
            self.persister.db_degraded = True

    async def emit(
        self,
        *,
        event_type: str,
        actor_role: Role | str = Role.ADMIN,
        case_id: str | None = None,
        cause_id: str | None = None,
        payload: dict[str, Any] | None = None,
        provenance: Provenance = Provenance.SIMULATED,
    ) -> Any:
        ev_id = self.next_seq_id("evt")
        env = await self.event_store.append(
            event_id=ev_id,
            event_type=event_type,
            sim_ts=self.clock.now_min(),
            wall_ts=self.clock.wall_ts_iso(),
            actor_role=actor_role,
            case_id=case_id,
            cause_id=cause_id,
            payload=payload,
            provenance=provenance,
        )
        self.replay_buffer.push(env)
        if event_type not in (
            DomainEventType.AMBULANCE_POSITION.value,
            DomainEventType.BENCHMARK_PROGRESS.value,
        ):
            ev_payload = payload or {}
            sev = "info"
            if "conflict" in event_type or "contradict" in event_type or "chaos" in event_type:
                sev = "critical"
            elif (
                "unconfirmed" in event_type
                or "pnr" in event_type
                or "flood" in event_type
                or "divert" in event_type
            ):
                sev = "warn"
            elif "confirm" in event_type or "arrived" in event_type:
                sev = "success"
            detail = str(
                ev_payload.get("note")
                or ev_payload.get("reason")
                or json.dumps(ev_payload, default=str)[:140]
            )
            if case_id:
                to_hosp = str(
                    ev_payload.get("toHospitalId") or ev_payload.get("to_hospital") or ""
                )
                hosp_short = (
                    self.hospitals[to_hosp].short_label if to_hosp in self.hospitals else to_hosp
                )
                tl_title = (
                    f"Twin-Lock Failover → Diverted to {hosp_short}"
                    if event_type in (
                        DomainEventType.CASE_DIVERTED.value,
                        DomainEventType.BACKUP_ACTIVATED.value,
                    )
                    and hosp_short
                    else event_type.replace(".", " · ")
                )
                tl_entry = {
                    "id": f"tl-{env.seq}",
                    "simTimeMin": round(float(env.sim_ts), 1),
                    "wallTimeIso": env.wall_ts,
                    "type": "hold"
                    if event_type.startswith("hold")
                    else "chaos"
                    if event_type.startswith("chaos")
                    else "prealert"
                    if event_type.startswith("handshake")
                    else "privacy"
                    if event_type.startswith("disclosure") or event_type.startswith("retention")
                    else "routing",
                    "title": tl_title,
                    "detail": detail,
                    "severity": sev,
                }
                bucket = self.case_timelines.setdefault(case_id, [])
                bucket.insert(0, tl_entry)
                del bucket[40:]
            role_str = str(actor_role.value if isinstance(actor_role, Role) else actor_role)
            actor_norm = role_str if role_str in ("dispatcher", "crew", "hospital") else "engine"
            self.recent_audit_entries.insert(
                0,
                {
                    "id": f"aud-{env.seq}",
                    "wallTimeIso": env.wall_ts,
                    "simTimeMin": round(float(env.sim_ts), 1),
                    "actor": actor_norm,
                    "action": event_type.upper().replace(".", "_"),
                    "caseId": case_id,
                    "hospitalId": ev_payload.get("hospital_id"),
                    "details": detail,
                    "sim": True,
                },
            )
            del self.recent_audit_entries[80:]
        await self.bus.publish(env)
        return env

    def evaluate_case(self, case_id: str) -> tuple[RankingBundle, ExplainTrace]:
        case = self.cases.get(case_id)
        if case is None:
            raise AuraError(
                status=404, title="Case not found", detail=f"Case '{case_id}' does not exist."
            )
        amb = next((a for a in self.ambulances.values() if a.case_id == case.id), None)
        extrap = bool(amb and (amb.offline_mode or amb.extrapolated))
        bundle = rank_hospitals_for_case(
            hospitals=list(self.hospitals.values()),
            condition=case.condition,
            origin_area=case.location_name.split(" ")[0] or "Ghatkopar",
            origin_lat=case.lat,
            origin_lng=case.lng,
            hour_of_day=self.hour_of_day,
            weather_mode=self.weather_mode,
            rainfall_mm_hr=self.rainfall_mm_hr,
            flood_spots=list(self.flood_spots.values()),
            holds=self.holds,
            sim_time_min=self.clock.now_min(),
            case_id=case.id,
            city_pack=self.city_pack,
            assumptions=self.assumptions,
            is_golden_scenario=case.is_golden_scenario,
            extrapolated_tunnel=extrap,
        )
        trace = build_explanation(case.id, case.condition.value, bundle)
        return bundle, trace

    def check_idempotency(
        self, key: str | None, endpoint: str, body: dict[str, Any]
    ) -> tuple[bool, int, dict[str, Any] | None]:
        if not key:
            return False, 200, None
        cache_key = f"{endpoint}:{key}"
        if cache_key in self._idempotency:
            status, payload = self._idempotency[cache_key]
            return True, status, payload
        return False, 200, None

    def save_idempotency(
        self, key: str | None, endpoint: str, status_code: int, payload: dict[str, Any]
    ) -> None:
        if not key:
            return
        cache_key = f"{endpoint}:{key}"
        self._idempotency[cache_key] = (status_code, payload)

    async def create_case(
        self,
        *,
        condition: ConditionType,
        location_name: str,
        lat: float,
        lng: float,
        severity: str = "critical",
        age_band: str = "45-54 yrs",
        actor_role: Role = Role.DISPATCHER,
    ) -> dict[str, Any]:
        now = self.clock.now_min()
        case_id = self.next_seq_id("case")
        token_id = self.make_case_token(case_id)
        cause_id = self.next_seq_id("cause")
        protocol = self.city_pack.capability_matrix[condition.value]

        case = CaseModel(
            id=case_id,
            token_id=token_id,
            condition=condition,
            age_band=age_band,
            severity="critical" if severity == "critical" else "urgent",
            location_name=location_name,
            lat=lat,
            lng=lng,
            state=CaseState.CALL_RECEIVED,
            pnr_junction_name="Nearest Arterial Flyover",
            pnr_time_remaining_min=7.0,
            pnr_margin_min=4.0,
            pnr_triggered=False,
            disclosure_tier=1,
            playbook=dict(protocol.default_playbook),
            created_at_min=now,
            is_golden_scenario=False,
        )
        self.cases[case_id] = case
        await self.emit(
            event_type=DomainEventType.CASE_CREATED.value,
            actor_role=actor_role,
            case_id=case_id,
            cause_id=cause_id,
            payload={
                "tokenId": token_id,
                "condition": condition.value,
                "locationName": location_name,
            },
        )

        # Explicit FSM progression
        for nxt in (CaseState.ELIGIBILITY_FILTER, CaseState.RANKED):
            assert_transition_allowed(case.state, nxt)
            case.state = nxt

        bundle, trace = self.evaluate_case(case_id)
        eligible = [r for r in bundle.ranked if r.evaluation.eligible]
        primary = eligible[0] if eligible else (bundle.ranked[0] if bundle.ranked else None)
        remaining = [r for r in eligible if primary is None or r.hospital.id != primary.hospital.id]
        confirmed_bkp = next((r for r in remaining if r.evaluation.bottleneck_confirmed), None)
        backup = confirmed_bkp or (remaining[0] if remaining else None)

        case.primary_hospital_id = primary.hospital.id if primary else None
        case.backup_hospital_id = backup.hospital.id if backup else None
        nearest = next((r for r in bundle.ranked if r.distance_rank == 1), primary)
        case.baseline_nearest_hospital_id = nearest.hospital.id if nearest else None
        case.pnr_margin_min = bundle.margin_to_next_best_min

        await self.emit(
            event_type=DomainEventType.CASE_RANKED.value,
            actor_role=Role.ADMIN,
            case_id=case_id,
            cause_id=cause_id,
            payload={
                "primaryHospitalId": case.primary_hospital_id,
                "backupHospitalId": case.backup_hospital_id,
                "expectedTimeMin": trace.expected_time_min,
            },
            provenance=Provenance.DERIVED,
        )

        # Assign ambulance + soft-hold
        amb = next((a for a in self.ambulances.values() if a.status == "idle"), None)
        if amb is None and self.ambulances:
            amb = next(iter(self.ambulances.values()))
        if amb is not None and primary is not None:
            amb.status = "en_route"
            amb.case_id = case_id
            amb.route_key = f"{location_name.split(' ')[0].lower()}->{primary.hospital.id}"
            amb.progress = 0.05
            amb.lat = lat
            amb.lng = lng

        if primary is not None:
            hold_res = await self.acquire_soft_hold(
                hospital_id=primary.hospital.id,
                case_id=case_id,
                ambulance_id=amb.id if amb else "amb-unassigned",
                resource=normalize_resource_key(protocol.primary_bottleneck),
                cause_id=cause_id,
            )
            if not hold_res["acquired"] and backup is not None:
                case.primary_hospital_id = backup.hospital.id

        for hosp_id in [x for x in (case.primary_hospital_id, case.backup_hospital_id) if x]:
            self.handshakes[(case_id, hosp_id)] = HandshakeRecord(
                id=self.next_seq_id("hs"),
                case_id=case_id,
                hospital_id=hosp_id,
                state=HandshakeState.PENDING,
                asked_at_sim=now,
                timeout_at_sim=now + 5.0,
            )

        assert_transition_allowed(case.state, CaseState.ALERTED)
        case.state = CaseState.ALERTED
        assert_transition_allowed(case.state, CaseState.AWAITING_REPLY)
        case.state = CaseState.AWAITING_REPLY

        self.selected_case_id = case_id
        if case.primary_hospital_id:
            self.selected_hospital_id = case.primary_hospital_id

        await self.emit(
            event_type=DomainEventType.CASE_ALERTED.value,
            actor_role=Role.ADMIN,
            case_id=case_id,
            cause_id=cause_id,
            payload={
                "primaryHospitalId": case.primary_hospital_id,
                "backupHospitalId": case.backup_hospital_id,
                "backupConfirmed": bool(backup and backup.evaluation.bottleneck_confirmed),
            },
        )
        self._schedule_case_persist(case, amb)
        return {"case": case, "explain": trace, "cause_id": cause_id}

    async def acquire_soft_hold(
        self,
        *,
        hospital_id: str,
        case_id: str,
        ambulance_id: str,
        resource: ResourceKey,
        duration_min: float | None = None,
        override: bool = False,
        override_reason: str | None = None,
        cause_id: str | None = None,
    ) -> dict[str, Any]:
        hosp = self.hospitals.get(hospital_id)
        if hosp is None:
            raise AuraError(status=404, title="Hospital not found", detail=hospital_id)
        now = self.clock.now_min()
        ttl = duration_min if duration_min is not None else self.assumptions.soft_hold_duration_min
        lock = self._get_hold_lock(hospital_id, resource.value)

        async with lock:
            # Expire stale holds first
            for h in self.holds:
                if h.status == SoftHoldStatus.ACTIVE and now >= h.expires_at_min:
                    h.status = SoftHoldStatus.EXPIRED
                    h.released_reason = "ttl_expired"

            resolved_override_reason = (
                ((override_reason or "").strip() or "dispatcher_override")
                if override
                else None
            )

            existing = next(
                (
                    h
                    for h in self.holds
                    if h.case_id == case_id
                    and h.hospital_id == hospital_id
                    and h.resource == resource
                    and h.status == SoftHoldStatus.ACTIVE
                ),
                None,
            )
            if existing is not None:
                if override:
                    existing.override = True
                    if not existing.released_reason:
                        existing.released_reason = resolved_override_reason
                return {"acquired": True, "conflict": False, "hold": existing}

            cap = hosp.capacity.get(resource.value, 1)
            used = hosp.confirmed_use.get(resource.value, 0)
            active_n = sum(
                1
                for h in self.holds
                if h.hospital_id == hospital_id
                and h.resource == resource
                and h.status == SoftHoldStatus.ACTIVE
                and h.expires_at_min > now
                and h.case_id != case_id
            )
            available = cap - used - active_n

            if available <= 0 and not override:
                conflict_hold = SoftHoldModel(
                    id=self.next_seq_id("holdconf"),
                    case_id=case_id,
                    ambulance_id=ambulance_id,
                    hospital_id=hospital_id,
                    resource=resource,
                    created_at_min=now,
                    expires_at_min=now + ttl,
                    status=SoftHoldStatus.CONFLICT,
                )
                self.holds.append(conflict_hold)
                await self.emit(
                    event_type=DomainEventType.HOLD_CONFLICT.value,
                    actor_role=Role.ADMIN,
                    case_id=case_id,
                    cause_id=cause_id,
                    payload={
                        "hospital_id": hospital_id,
                        "resource": resource.value,
                        "available": available,
                    },
                )
                return {
                    "acquired": False,
                    "conflict": True,
                    "hold": conflict_hold,
                    "available": available,
                }

            hold = SoftHoldModel(
                id=self.next_seq_id("hold"),
                case_id=case_id,
                ambulance_id=ambulance_id,
                hospital_id=hospital_id,
                resource=resource,
                created_at_min=now,
                expires_at_min=now + ttl,
                status=SoftHoldStatus.ACTIVE,
                override=override,
                released_reason=resolved_override_reason,
            )
            self.holds.append(hold)
            await self.emit(
                event_type=DomainEventType.HOLD_PLACED.value,
                actor_role=Role.ADMIN,
                case_id=case_id,
                cause_id=cause_id,
                payload={
                    "hold_id": hold.id,
                    "hospital_id": hospital_id,
                    "resource": resource.value,
                    "override": override,
                },
            )
            return {"acquired": True, "conflict": False, "hold": hold}

    def release_holds_for_case(self, case_id: str, reason: str) -> list[SoftHoldModel]:
        released: list[SoftHoldModel] = []
        for h in self.holds:
            if h.case_id == case_id and h.status == SoftHoldStatus.ACTIVE:
                h.status = SoftHoldStatus.RELEASED
                h.released_reason = reason
                released.append(h)
        return released

    def release_holds_for_hospital_resource(
        self,
        hospital_id: str,
        resource: ResourceKey,
        reason: str,
        *,
        include_overrides: bool = False,
    ) -> list[SoftHoldModel]:
        released: list[SoftHoldModel] = []
        for h in self.holds:
            if (
                h.hospital_id == hospital_id
                and h.resource == resource
                and h.status == SoftHoldStatus.ACTIVE
            ):
                is_override_hold = bool(h.override or h.released_reason)
                if is_override_hold and not include_overrides:
                    continue
                h.status = SoftHoldStatus.RELEASED
                h.released_reason = reason
                released.append(h)
        return released

    async def crew_confirm(self, case_id: str) -> CaseModel:
        case = self.cases.get(case_id)
        if case is None:
            raise AuraError(status=404, title="Case not found", detail=case_id)
        assert_transition_allowed(case.state, CaseState.EN_ROUTE)
        case.state = CaseState.EN_ROUTE
        await self.emit(
            event_type=DomainEventType.CASE_CONFIRMED.value,
            actor_role=Role.CREW,
            case_id=case_id,
            payload={"primaryHospitalId": case.primary_hospital_id},
        )
        self._schedule_case_persist(case, None)
        return case

    async def crew_override(
        self, case_id: str, hospital_id: str, reason: str, *, actor: Role = Role.CREW
    ) -> dict[str, Any]:
        case = self.cases.get(case_id)
        if case is None:
            raise AuraError(status=404, title="Case not found", detail=case_id)
        if hospital_id not in self.hospitals:
            raise AuraError(status=404, title="Hospital not found", detail=hospital_id)

        cause_id = self.next_seq_id("cause")
        prev_primary = case.primary_hospital_id
        self.release_holds_for_case(case_id, f"override_to_{hospital_id}")
        case.primary_hospital_id = hospital_id
        if case.state in (
            CaseState.ALERTED,
            CaseState.AWAITING_REPLY,
            CaseState.UNCONFIRMED_ESCALATED,
        ):
            assert_transition_allowed(case.state, CaseState.EN_ROUTE)
            case.state = CaseState.EN_ROUTE

        protocol = self.city_pack.capability_matrix[case.condition.value]
        amb = next((a for a in self.ambulances.values() if a.case_id == case_id), None)
        if amb is not None:
            area_prefix = case.location_name.split(" ")[0].lower()
            amb.route_key = f"{area_prefix}->{hospital_id}"
            amb.progress = 0.15

        hold_res = await self.acquire_soft_hold(
            hospital_id=hospital_id,
            case_id=case_id,
            ambulance_id=amb.id if amb else "amb-override",
            resource=normalize_resource_key(protocol.primary_bottleneck),
            override=True,
            override_reason=reason,
            cause_id=cause_id,
        )
        self.selected_hospital_id = hospital_id

        await self.emit(
            event_type=DomainEventType.CASE_OVERRIDDEN.value,
            actor_role=actor,
            case_id=case_id,
            cause_id=cause_id,
            payload={
                "previousHospitalId": prev_primary,
                "newHospitalId": hospital_id,
                "reason": reason,
            },
        )
        self._schedule_case_persist(case, amb)
        return {"case": case, "hold": hold_res["hold"], "cause_id": cause_id}

    async def crew_divert(self, case_id: str, reason: str) -> dict[str, Any]:
        case = self.cases.get(case_id)
        if case is None:
            raise AuraError(status=404, title="Case not found", detail=case_id)
        if not case.backup_hospital_id:
            raise AuraError(
                status=409,
                title="No backup hospital configured",
                detail="Cannot divert automatically without backup hospital.",
            )
        assert_transition_allowed(case.state, CaseState.DIVERTED)
        cause_id = self.next_seq_id("cause")
        prev = case.primary_hospital_id
        target = case.backup_hospital_id
        self.release_holds_for_case(case_id, f"diverted_to_{target}")
        case.primary_hospital_id = target
        case.backup_hospital_id = None
        case.state = CaseState.DIVERTED

        protocol = self.city_pack.capability_matrix[case.condition.value]
        amb = next((a for a in self.ambulances.values() if a.case_id == case_id), None)
        if amb is not None:
            amb.route_key = f"{case.location_name.split(' ')[0].lower()}->{target}"
        await self.acquire_soft_hold(
            hospital_id=target,
            case_id=case_id,
            ambulance_id=amb.id if amb else "amb-divert",
            resource=normalize_resource_key(protocol.primary_bottleneck),
            cause_id=cause_id,
        )
        await self.emit(
            event_type=DomainEventType.CASE_DIVERTED.value,
            actor_role=Role.CREW,
            case_id=case_id,
            cause_id=cause_id,
            payload={"fromHospitalId": prev, "toHospitalId": target, "reason": reason},
        )
        # Transition back to EN_ROUTE along diverted corridor
        assert_transition_allowed(case.state, CaseState.EN_ROUTE)
        case.state = CaseState.EN_ROUTE
        self._schedule_case_persist(case, amb)
        return {"case": case, "diverted_to": target, "cause_id": cause_id}

    async def crew_arrive(
        self,
        case_id: str,
        *,
        resource: ResourceKey | None = None,
        was_available_as_expected: bool = True,
        close_case: bool = True,
    ) -> dict[str, Any]:
        case = self.cases.get(case_id)
        if case is None:
            raise AuraError(status=404, title="Case not found", detail=case_id)
        assert_transition_allowed(case.state, CaseState.ARRIVED)
        cause_id = self.next_seq_id("cause")
        case.state = CaseState.ARRIVED
        case.disclosure_tier = 3

        hosp_id = case.primary_hospital_id
        rel_adj = None
        if hosp_id and hosp_id in self.hospitals:
            hosp = self.hospitals[hosp_id]
            protocol = self.city_pack.capability_matrix[case.condition.value]
            res_key = resource or normalize_resource_key(protocol.primary_bottleneck)
            next_stats, adj = apply_reliability_feedback(
                hosp.reliability_stats,
                was_available_as_expected=was_available_as_expected,
            )
            hosp.reliability_stats = next_stats
            hosp.claims = [c for c in hosp.claims if c.resource != res_key]
            hosp.claims.append(
                ClaimModel(
                    id=self.next_seq_id("crew"),
                    hospital_id=hosp.id,
                    resource=res_key,
                    available=was_available_as_expected,
                    value=0.9 if was_available_as_expected else 0.0,
                    source=ClaimSource.CREW_REPORT,
                    timestamp_min=self.clock.now_min(),
                    reliability=adj.r_updated,
                    tau_minutes=30.0,
                    p_prior=0.4,
                    status="CONFIRMED" if was_available_as_expected else "CONTRADICTED",
                )
            )
            rel_adj = adj

        released = self.release_holds_for_case(case_id, "arrived")
        for h in released:
            await self.emit(
                event_type=DomainEventType.HOLD_RELEASED.value,
                actor_role=Role.CREW,
                case_id=case_id,
                cause_id=cause_id,
                payload={"hold_id": h.id, "reason": "arrived"},
            )

        await self.emit(
            event_type=DomainEventType.CASE_ARRIVED.value,
            actor_role=Role.CREW,
            case_id=case_id,
            cause_id=cause_id,
            payload={
                "hospital_id": hosp_id,
                "wasAvailableAsExpected": was_available_as_expected,
            },
        )

        if close_case:
            assert_transition_allowed(case.state, CaseState.CLOSED)
            case.state = CaseState.CLOSED
            case.closed_at_min = self.clock.now_min()
            await self.emit(
                event_type=DomainEventType.CASE_CLOSED.value,
                actor_role=Role.CREW,
                case_id=case_id,
                cause_id=cause_id,
                payload={"hospital_id": hosp_id},
            )

        self._schedule_case_persist(case, None)
        return {
            "case": case,
            "reliability": rel_adj,
            "trust_score": (
                compute_frontend_trust_score(self.hospitals[hosp_id].reliability_stats)
                if hosp_id and hosp_id in self.hospitals
                else None
            ),
        }

    async def cancel_case(self, case_id: str, reason: str = "Cancelled by dispatcher") -> CaseModel:
        case = self.cases.get(case_id)
        if case is None:
            raise AuraError(status=404, title="Case not found", detail=case_id)
        assert_transition_allowed(case.state, CaseState.CANCELLED)
        case.state = CaseState.CANCELLED
        case.closed_at_min = self.clock.now_min()
        self.release_holds_for_case(case_id, "cancelled")
        await self.emit(
            event_type=DomainEventType.CASE_STATE_CHANGED.value,
            actor_role=Role.DISPATCHER,
            case_id=case_id,
            payload={"state": CaseState.CANCELLED.value, "reason": reason},
        )
        self._schedule_case_persist(case, None)
        return case

    async def handle_handshake(
        self,
        *,
        case_id: str,
        hospital_id: str,
        state: HandshakeState,
        reason: str | None = None,
    ) -> dict[str, Any]:
        """Record handshake reply. Strictly NEVER alters claims or p_ready."""
        case = self.cases.get(case_id)
        if case is None:
            raise AuraError(status=404, title="Case not found", detail=case_id)
        hosp = self.hospitals.get(hospital_id)
        if hosp is None:
            raise AuraError(status=404, title="Hospital not found", detail=hospital_id)
        if state == HandshakeState.PENDING:
            raise AuraError(
                status=400,
                title="Invalid handshake reply",
                detail="Reply must be ACCEPTED, DECLINED, NEED_5_MIN, or UNCONFIRMED.",
            )

        now = self.clock.now_min()
        key = (case_id, hospital_id)
        hs = self.handshakes.get(key)
        if hs is None:
            hs = HandshakeRecord(
                id=self.next_seq_id("hs"),
                case_id=case_id,
                hospital_id=hospital_id,
                state=state,
                reason=reason,
                asked_at_sim=now,
                replied_at_sim=now,
                timeout_at_sim=now + 5.0,
            )
            self.handshakes[key] = hs
        else:
            hs.state = state
            hs.reason = reason if state == HandshakeState.DECLINED else None
            hs.replied_at_sim = now

        reply_s = max(1.0, (now - hs.asked_at_sim) * 60.0)
        next_stats, resp_ev = update_responsiveness_stats(
            hosp.responsiveness_stats, handshake_state=state, reply_latency_s=reply_s
        )
        hosp.responsiveness_stats = next_stats
        hosp.responsiveness = handshake_to_frontend_responsiveness(state)
        hosp.decline_reason = hs.reason
        hosp.responsiveness_updated_min = now

        ev_type = (
            DomainEventType.HANDSHAKE_UNCONFIRMED.value
            if state == HandshakeState.UNCONFIRMED
            else DomainEventType.HANDSHAKE_REPLIED.value
        )
        await self.emit(
            event_type=ev_type,
            actor_role=Role.HOSPITAL,
            case_id=case_id,
            payload={
                "hospital_id": hospital_id,
                "state": state.value,
                "reason": hs.reason,
                "chip": responsiveness_chip(state),
                "enters_p_ready": False,
            },
        )
        return {"handshake": hs, "responsiveness": resp_ev}

    async def trigger_silence_timeouts(
        self, *, force_case_id: str | None = None
    ) -> list[HandshakeRecord]:
        """Silence is NEVER acceptance: timeout -> UNCONFIRMED + alerts dispatcher."""
        now = self.clock.now_min()
        timed_out: list[HandshakeRecord] = []
        for (cid, hid), hs in list(self.handshakes.items()):
            should_timeout = hs.state == HandshakeState.PENDING and (
                force_case_id == cid or now >= hs.timeout_at_sim
            )
            if not should_timeout:
                continue
            hs.state = HandshakeState.UNCONFIRMED
            hs.reason = "No hospital reply before handshake timeout"
            hosp = self.hospitals.get(hid)
            if hosp is not None:
                next_stats, _ = update_responsiveness_stats(
                    hosp.responsiveness_stats,
                    handshake_state=HandshakeState.UNCONFIRMED,
                    reply_latency_s=None,
                )
                hosp.responsiveness_stats = next_stats
                hosp.responsiveness = "unconfirmed"
                hosp.responsiveness_updated_min = now

            case = self.cases.get(cid)
            if case is not None and case.state == CaseState.AWAITING_REPLY:
                assert_transition_allowed(case.state, CaseState.UNCONFIRMED_ESCALATED)
                case.state = CaseState.UNCONFIRMED_ESCALATED

            await self.emit(
                event_type=DomainEventType.HANDSHAKE_UNCONFIRMED.value,
                actor_role=Role.ADMIN,
                case_id=cid,
                payload={
                    "hospital_id": hid,
                    "state": HandshakeState.UNCONFIRMED.value,
                    "dispatcherAlert": True,
                    "hospitalRemainsSelectable": True,
                    "enters_p_ready": False,
                },
            )
            timed_out.append(hs)
        return timed_out

    async def set_resource_confirmation(
        self,
        *,
        hospital_id: str,
        resource: ResourceKey,
        available: bool,
        role: Role = Role.HOSPITAL,
        reliability: float | None = None,
        p_prior: float = 0.6,
    ) -> dict[str, Any]:
        """Confirm or contradict a specific hospital resource (ONLY this raises/lowers p_ready)."""
        hosp = self.hospitals.get(hospital_id)
        if hosp is None:
            raise AuraError(status=404, title="Hospital not found", detail=hospital_id)

        now = self.clock.now_min()
        rel = reliability if reliability is not None else self.assumptions.r_hospital_reply
        cause_id = self.next_seq_id("cause")
        claim = ClaimModel(
            id=self.next_seq_id("claim"),
            hospital_id=hospital_id,
            resource=resource,
            available=available,
            value=1.0 if available else 0.0,
            source=ClaimSource.HOSPITAL_REPLY,
            timestamp_min=now,
            reliability=rel,
            tau_minutes=self.assumptions.tau_minutes,
            p_prior=p_prior,
            status="CONFIRMED" if available else "CONTRADICTED",
        )
        released_holds: list[SoftHoldModel] = []
        async with self._get_hold_lock(hospital_id, resource.value):
            hosp.claims = [c for c in hosp.claims if c.resource != resource]
            hosp.claims.append(claim)

            cap = hosp.capacity.get(resource.value, 1)
            prev_used = hosp.confirmed_use.get(resource.value, 0)
            if not available:
                released_holds = self.release_holds_for_hospital_resource(
                    hospital_id,
                    resource,
                    f"{hospital_id}_{resource.value}_unavailable",
                )
            hosp.confirmed_use[resource.value] = (
                min(prev_used, max(0, cap - 1)) if available else cap
            )

            rc = ResourceConfirmRecord(
                id=self.next_seq_id("rc"),
                hospital_id=hospital_id,
                resource=resource,
                available=available,
                state="CONFIRMED" if available else "CONTRADICTED",
                confirmed_by_role=role.value,
                confirmed_at_sim=now,
                expires_at_sim=now + self.assumptions.tau_minutes,
            )
            self.resource_confirmations[(hospital_id, resource.value)] = rc

        for h in released_holds:
            await self.emit(
                event_type=DomainEventType.HOLD_RELEASED.value,
                actor_role=role,
                case_id=h.case_id,
                cause_id=cause_id,
                payload={"hold_id": h.id, "hospital_id": hospital_id, "reason": h.released_reason},
            )

        ev_type = (
            DomainEventType.RESOURCE_CONFIRMED.value
            if available
            else DomainEventType.RESOURCE_CONTRADICTED.value
        )
        await self.emit(
            event_type=ev_type,
            actor_role=role,
            cause_id=cause_id,
            payload={
                "hospital_id": hospital_id,
                "resource": resource.value,
                "available": available,
                "claim_id": claim.id,
            },
        )
        await self.emit(
            event_type=DomainEventType.HOSPITAL_TWIN_UPDATED.value,
            actor_role=Role.ADMIN,
            cause_id=cause_id,
            payload={"hospital_id": hospital_id, "resource": resource.value},
            provenance=Provenance.DERIVED,
        )

        selected_eval = None
        if self.selected_case_id in self.cases:
            bundle, _ = self.evaluate_case(self.selected_case_id)
            selected_eval = next((r for r in bundle.ranked if r.hospital.id == hospital_id), None)
            await self.emit(
                event_type=DomainEventType.RANKING_CHANGED.value,
                actor_role=Role.ADMIN,
                case_id=self.selected_case_id,
                cause_id=cause_id,
                payload={
                    "recommendedHospitalId": (
                        bundle.ranked[0].hospital.id if bundle.ranked else None
                    ),
                    "topExpectedTimeMin": (
                        bundle.ranked[0].expected_time_min if bundle.ranked else None
                    ),
                },
                provenance=Provenance.DERIVED,
            )

        return {
            "confirmation": rc,
            "claim": claim,
            "evaluation": selected_eval.evaluation if selected_eval else None,
            "cause_id": cause_id,
        }

    def build_frontend_syncable_state(
        self, changed_keys: list[str] | None = None
    ) -> dict[str, Any]:
        """Project authoritative state to frozen SyncableState keys from src/engine/store.ts."""
        hospitals_out = [
            {
                "id": h.id,
                "name": h.name,
                "shortLabel": h.short_label,
                "area": h.area,
                "lat": h.lat,
                "lng": h.lng,
                "type": h.type.value,
                "isIllustrativeScenario": h.is_illustrative_scenario,
                "capabilities": h.capabilities,
                "capacity": h.capacity,
                "confirmedUse": h.confirmed_use,
                "feedStatus": h.feed_status.value,
                "responsiveness": h.responsiveness,
                "declineReason": h.decline_reason,
                "responsivenessUpdatedMin": h.responsiveness_updated_min,
                "claims": [
                    {
                        "id": c.id,
                        "resource": c.resource.value,
                        "available": c.available,
                        "value": c.value,
                        "source": c.source.value,
                        "timestampMin": c.timestamp_min,
                        "reliability": c.reliability,
                        "tauMinutes": c.tau_minutes,
                        "pPrior": c.p_prior,
                    }
                    for c in h.claims
                ],
                "reliabilityStats": h.reliability_stats.model_dump(),
                "doorToTreatmentMin": h.door_to_treatment_min,
                "detourPenaltyMin": h.detour_penalty_min,
                **(
                    {
                        "baseEtaMinRange": list(h.base_eta_min_range),
                        "baseEtaMidMin": h.base_eta_mid_min,
                    }
                    if h.base_eta_min_range is not None and h.base_eta_mid_min is not None
                    else {}
                ),
            }
            for h in self.hospitals.values()
        ]
        cases_out: list[dict[str, Any]] = [
            {
                "id": c.id,
                "tokenId": c.token_id,
                "condition": c.condition.value,
                "ageBand": c.age_band,
                "severity": c.severity,
                "locationName": c.location_name,
                "lat": c.lat,
                "lng": c.lng,
                "state": case_state_to_frontend(c.state),
                "primaryHospitalId": c.primary_hospital_id,
                "backupHospitalId": c.backup_hospital_id,
                "baselineNearestHospitalId": c.baseline_nearest_hospital_id,
                "pnrJunctionName": c.pnr_junction_name,
                "pnrTimeRemainingMin": c.pnr_time_remaining_min,
                "pnrMarginMin": c.pnr_margin_min,
                "pnrTriggered": c.pnr_triggered,
                "disclosureTier": c.disclosure_tier,
                "autoExpiryHours": c.auto_expiry_hours,
                "greenCorridorStatus": c.green_corridor_status,
                "playbook": c.playbook,
                "timeline": self.case_timelines.get(c.id, []),
                "createdAtMin": c.created_at_min,
                "isGoldenScenario": c.is_golden_scenario,
            }
            for c in self.cases.values()
        ]
        return build_state_sync_bus_event(
            {
                "simTimeMin": self.clock.now_min(),
                "hourOfDay": self.hour_of_day,
                "hospitals": hospitals_out,
                "floodSpots": [
                    {
                        "id": f.id,
                        "name": f.name,
                        "ward": f.ward,
                        "lat": f.lat,
                        "lng": f.lng,
                        "radiusMeters": f.radius_meters,
                        "severityWeight": f.severity_weight,
                        "flooded": f.flooded,
                        "simPenaltyMin": f.sim_penalty_min,
                    }
                    for f in self.flood_spots.values()
                ],
                "cases": cases_out,
                "ambulances": [
                    {
                        "id": a.id,
                        "callsign": a.callsign,
                        "operator": a.operator.value,
                        "lat": a.lat,
                        "lng": a.lng,
                        "bearing": a.bearing,
                        "status": a.status,
                        "caseId": a.case_id,
                        "routeKey": a.route_key,
                        "progress": a.progress,
                        "speedKmh": a.speed_kmh,
                        "inFloodZone": a.in_flood_zone,
                        "offlineMode": a.offline_mode,
                        "queuedSyncCount": a.queued_sync_count,
                    }
                    for a in self.ambulances.values()
                ],
                "holds": [
                    {
                        "id": h.id,
                        "caseId": h.case_id,
                        "ambulanceId": h.ambulance_id,
                        "hospitalId": h.hospital_id,
                        "resource": h.resource.value,
                        "createdAtMin": h.created_at_min,
                        "expiresAtMin": h.expires_at_min,
                        "status": h.status.value,
                        "override": bool(
                            h.override
                            or (h.status == SoftHoldStatus.ACTIVE and bool(h.released_reason))
                        ),
                        "releasedReason": h.released_reason,
                    }
                    for h in self.holds
                ],
                "auditLog": self.recent_audit_entries,
                "assumptions": self.assumptions.model_dump(by_alias=True, exclude={"provenance"}),
                "selectedCaseId": self.selected_case_id,
                "selectedHospitalId": self.selected_hospital_id,
                "lastUpdatedAt": int(self.clock.now_min() * 60_000),
                "changedKeys": changed_keys or [],
            },
            timestamp_ms=int(self.clock.now_min() * 60_000),
        ).model_dump(mode="json")

    def _schedule_case_persist(self, case: CaseModel, amb: AmbulanceModel | None) -> None:
        async def _work(session: AsyncSession) -> None:
            existing = await session.get(CaseORM, case.id)
            pnr_payload = {
                "junctionName": case.pnr_junction_name,
                "timeRemainingMin": case.pnr_time_remaining_min,
                "marginMin": case.pnr_margin_min,
                "triggered": case.pnr_triggered,
            }
            if existing is None:
                session.add(
                    CaseORM(
                        id=case.id,
                        token_id=case.token_id,
                        condition=case.condition.value,
                        age_band=case.age_band,
                        severity=case.severity,
                        location_name=case.location_name,
                        lat=case.lat,
                        lng=case.lng,
                        state=case.state.value,
                        primary_hospital_id=case.primary_hospital_id,
                        backup_hospital_id=case.backup_hospital_id,
                        baseline_nearest_id=case.baseline_nearest_hospital_id,
                        disclosure_tier=case.disclosure_tier,
                        green_corridor_status=case.green_corridor_status,
                        playbook_json=case.playbook,
                        pnr_json=pnr_payload,
                        created_at_sim=case.created_at_min,
                        closed_at_sim=case.closed_at_min,
                        is_golden=case.is_golden_scenario,
                        provenance="simulated",
                    )
                )
            else:
                existing.state = case.state.value
                existing.primary_hospital_id = case.primary_hospital_id
                existing.backup_hospital_id = case.backup_hospital_id
                existing.disclosure_tier = case.disclosure_tier
                existing.green_corridor_status = case.green_corridor_status
                existing.closed_at_sim = case.closed_at_min
                existing.pnr_json = pnr_payload

            if amb is not None:
                amb_orm = await session.get(AmbulanceORM, amb.id)
                if amb_orm is not None:
                    amb_orm.status = amb.status
                    amb_orm.case_id = amb.case_id
                    amb_orm.route_key = amb.route_key
                    amb_orm.progress = amb.progress
                    amb_orm.lat = amb.lat
                    amb_orm.lng = amb.lng

        self.persister.enqueue(_work)

    async def persist_full_reset_async(self, session: AsyncSession) -> None:
        """Used for deterministic resets / scenario switches when sync DB flush is requested."""
        await session.execute(delete(SoftHoldORM))
        await session.flush()
        _ = json.dumps({"ok": True})
