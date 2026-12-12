from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from app.cities.loader import CityPackConfig
from app.engine.clock import SimClock
from app.engine.rng import Mulberry32
from app.ingest.flood_spots import load_flood_spots_geojson
from app.ingest.osm_hospitals import load_osm_hospitals_snapshot
from app.models.events import DomainEventType, EventEnvelope
from app.models.schemas import (
    CaseModel,
    CaseState,
    ClaimModel,
    ClaimSource,
    ConditionType,
    EngineAssumptionsModel,
    FloodSpotModel,
    HospitalModel,
    Provenance,
    ResourceKey,
    SoftHoldModel,
    SoftHoldStatus,
    WeatherMode,
    normalize_resource_key,
    normalize_weather_mode,
)


@dataclass
class ReconstructedWorld:
    seq: int
    sim_ts: float
    weather_mode: WeatherMode
    rainfall_mm_hr: float
    hospitals: dict[str, HospitalModel]
    flood_spots: dict[str, FloodSpotModel]
    cases: dict[str, CaseModel]
    holds: list[SoftHoldModel]
    assumptions: EngineAssumptionsModel


def rebuild_world_at_seq(
    events: list[EventEnvelope],
    *,
    up_to_seq: int,
    city_pack: CityPackConfig,
    data_dir: Any,
    seed: int = 202604,
) -> ReconstructedWorld:
    """Fold event store deterministically from baseline up to seq N."""
    _ = Mulberry32(seed)
    hospitals = {
        h["id"]: HospitalModel.model_validate(h) for h in load_osm_hospitals_snapshot(data_dir)
    }
    floods = {f["id"]: FloodSpotModel.model_validate(f) for f in load_flood_spots_geojson(data_dir)}
    cardiac_pb = dict(city_pack.capability_matrix["cardiac"].default_playbook)
    cases: dict[str, CaseModel] = {
        "case-demo-01": CaseModel(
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
            playbook=cardiac_pb,
            created_at_min=98.0,
            is_golden_scenario=True,
        )
    }
    holds: list[SoftHoldModel] = [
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
    weather_mode = WeatherMode.OVERCAST
    rainfall = 0.0
    clock = SimClock(sim_time_min=100.0)
    last_seq = 0

    for ev in events:
        if ev.seq > up_to_seq:
            break
        last_seq = ev.seq
        clock.set_time(ev.sim_ts)
        et = str(ev.type)
        p = ev.payload

        if et == DomainEventType.WEATHER_CHANGED.value:
            weather_mode = normalize_weather_mode(str(p.get("weather_mode", "overcast")))
            rainfall = float(p.get("rainfall_mm_hr", 0.0))
        elif et == DomainEventType.FLOOD_ZONE_ACTIVATED.value:
            fid = str(p.get("flood_spot_id", ""))
            if fid in floods:
                floods[fid].flooded = True
        elif et in (
            DomainEventType.RESOURCE_CONFIRMED.value,
            DomainEventType.RESOURCE_CONTRADICTED.value,
        ):
            hid = str(p.get("hospital_id", ""))
            res_str = str(p.get("resource", "cathLab"))
            avail = bool(p.get("available", et == DomainEventType.RESOURCE_CONFIRMED.value))
            if hid in hospitals:
                res_k = normalize_resource_key(res_str)
                hosp = hospitals[hid]
                hosp.claims = [c for c in hosp.claims if c.resource != res_k]
                hosp.claims.append(
                    ClaimModel(
                        id=str(p.get("claim_id", ev.id)),
                        hospital_id=hid,
                        resource=res_k,
                        available=avail,
                        value=1.0 if avail else 0.0,
                        source=ClaimSource.HOSPITAL_REPLY,
                        timestamp_min=ev.sim_ts,
                        reliability=0.95 if not avail else 0.90,
                        tau_minutes=30.0,
                        p_prior=0.6,
                        provenance=Provenance.SIMULATED,
                    )
                )
        elif et == DomainEventType.HOLD_PLACED.value:
            hid = str(p.get("hospital_id", ""))
            cid = ev.case_id or "case-demo-01"
            res_k = normalize_resource_key(str(p.get("resource", "cathLab")))
            holds.append(
                SoftHoldModel(
                    id=str(p.get("hold_id", ev.id)),
                    case_id=cid,
                    ambulance_id="amb-replay",
                    hospital_id=hid,
                    resource=res_k,
                    created_at_min=ev.sim_ts,
                    expires_at_min=ev.sim_ts + 10.0,
                    status=SoftHoldStatus.ACTIVE,
                )
            )
        elif et == DomainEventType.HOLD_RELEASED.value:
            hold_id = str(p.get("hold_id", ""))
            for h in holds:
                if h.id == hold_id:
                    h.status = SoftHoldStatus.RELEASED
        elif et in (DomainEventType.CASE_DIVERTED.value, DomainEventType.BACKUP_ACTIVATED.value):
            cid = ev.case_id or "case-demo-01"
            to_h = p.get("toHospitalId") or p.get("to_hospital")
            if cid in cases and isinstance(to_h, str):
                cases[cid].primary_hospital_id = to_h
                cases[cid].state = CaseState.EN_ROUTE

    return ReconstructedWorld(
        seq=last_seq,
        sim_ts=clock.now_min(),
        weather_mode=weather_mode,
        rainfall_mm_hr=rainfall,
        hospitals=hospitals,
        flood_spots=floods,
        cases=cases,
        holds=holds,
        assumptions=EngineAssumptionsModel(seed=seed),
    )
