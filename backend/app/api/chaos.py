from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Query, Request
from pydantic import BaseModel

from app.deps import get_container
from app.engine.weather import apply_weather_to_flood_spots
from app.models.errors import AuraError
from app.models.events import DomainEventType
from app.models.schemas import (
    CaseModel,
    CaseState,
    ConditionType,
    Provenance,
    ResourceKey,
    Role,
    WeatherMode,
)
from app.services.world import WorldService
from app.sim.chaos_monkey import pick_seeded_chaos_event

router = APIRouter(prefix="/v1/chaos", tags=["chaos"])


class ChaosMonkeyRequest(BaseModel):
    action: str = "start"  # start | stop | step


async def execute_chaos_cascade(
    w: WorldService, *, event_name: str, hospital_id: str | None = None
) -> dict[str, Any]:
    """Execute deterministic chaos event producing an ordered cause_id cascade."""
    cause_id = w.next_seq_id("cause")
    emitted_types: list[str] = []

    async def _emit(
        etype: str,
        *,
        case_id: str | None = None,
        payload: dict[str, Any] | None = None,
        prov: Provenance = Provenance.SIMULATED,
    ) -> None:
        await w.emit(
            event_type=etype,
            actor_role=Role.ADMIN,
            case_id=case_id,
            cause_id=cause_id,
            payload=payload or {},
            provenance=prov,
        )
        emitted_types.append(etype)

    await _emit(
        DomainEventType.CHAOS_TRIGGERED.value,
        case_id=w.selected_case_id if w.selected_case_id in w.cases else None,
        payload={"event": event_name, "hospital_id": hospital_id},
    )

    if event_name == "hindmata_flooded":
        w.weather_mode = WeatherMode.FLOOD_ALERT
        w.rainfall_mm_hr = 86.0
        apply_weather_to_flood_spots(
            weather_mode=WeatherMode.FLOOD_ALERT,
            rainfall_mm_hr=86.0,
            flood_spots=w.flood_spots,
            explicit_flood_ids=["flood-hindmata"],
        )
        await _emit(
            DomainEventType.WEATHER_CHANGED.value,
            payload={"weather_mode": "floodAlert", "rainfall_mm_hr": 86.0},
            prov=Provenance.ASSUMPTION,
        )
        await _emit(
            DomainEventType.FLOOD_ZONE_ACTIVATED.value,
            payload={"flood_spot_id": "flood-hindmata", "sim_penalty_min": 7.0},
        )
        if "case-demo-01" in w.cases:
            bundle, trace = w.evaluate_case("case-demo-01")
            hosp_b = next((r for r in bundle.ranked if r.hospital.id == "hosp-b"), None)
            demo = w.cases["case-demo-01"]
            demo.pnr_margin_min = bundle.margin_to_next_best_min
            demo.pnr_triggered = bundle.margin_to_next_best_min <= w.assumptions.pnr_threshold_min
            await _emit(
                DomainEventType.ROUTE_UPDATED.value,
                case_id="case-demo-01",
                payload={"route_key": "ghatkopar->hosp-b", "flooded": "flood-hindmata"},
                prov=Provenance.DERIVED,
            )
            if hosp_b is not None:
                await _emit(
                    DomainEventType.ETA_WIDENED.value,
                    case_id="case-demo-01",
                    payload={
                        "hospital_id": "hosp-b",
                        "eta_range_min": [hosp_b.eta.range_low_min, hosp_b.eta.range_high_min],
                        "expected_time_min": hosp_b.expected_time_min,
                    },
                    prov=Provenance.DERIVED,
                )
            await _emit(
                DomainEventType.RANKING_CHANGED.value,
                case_id="case-demo-01",
                payload={
                    "recommended": trace.recommended_hospital_id,
                    "margin_min": bundle.margin_to_next_best_min,
                },
                prov=Provenance.DERIVED,
            )
            if demo.pnr_triggered:
                await _emit(
                    DomainEventType.PNR_APPROACHING.value,
                    case_id="case-demo-01",
                    payload={
                        "junctionName": demo.pnr_junction_name,
                        "marginMin": demo.pnr_margin_min,
                        "backupHospitalId": demo.backup_hospital_id,
                    },
                    prov=Provenance.DERIVED,
                )

    elif event_name in ("hospital_icu_full", "hospital_a_icu_full"):
        target = hospital_id or "hosp-a"
        hosp = w.hospitals.get(target)
        if hosp is None:
            raise AuraError(status=404, title="Hospital not found", detail=target)
        await w.set_resource_confirmation(
            hospital_id=target,
            resource=ResourceKey.ICU,
            available=False,
            role=Role.ADMIN,
        )
        emitted_types.append(DomainEventType.RESOURCE_CONTRADICTED.value)

    elif event_name in ("hospital_cath_lab_unavailable", "hospital_b_cath_unavailable"):
        target = hospital_id or "hosp-b"
        case = w.cases.get("case-demo-01")
        diverting = case is not None and case.primary_hospital_id == target
        released_case_holds = (
            w.release_holds_for_case(case.id, f"{target}_cath_unavailable")
            if diverting and case is not None
            else []
        )
        for rel_h in released_case_holds:
            await _emit(
                DomainEventType.HOLD_RELEASED.value,
                case_id=case.id if case is not None else None,
                payload={
                    "hold_id": rel_h.id,
                    "hospital_id": rel_h.hospital_id,
                    "reason": rel_h.released_reason,
                },
            )
        await w.set_resource_confirmation(
            hospital_id=target,
            resource=ResourceKey.CATH_LAB,
            available=False,
            role=Role.HOSPITAL,
            reliability=0.95,
        )
        emitted_types.append(DomainEventType.RESOURCE_CONTRADICTED.value)
        if diverting and case is not None:
            backup_id = case.backup_hospital_id or "hosp-c"
            # Check whether backup has its own non-stale confirmation
            bkp_eval = w.evaluate_case(case.id)[0]
            bkp_row = next((r for r in bkp_eval.ranked if r.hospital.id == backup_id), None)
            bkp_confirmed = bool(bkp_row and bkp_row.evaluation.bottleneck_confirmed)

            prev = case.primary_hospital_id
            case.primary_hospital_id = backup_id
            case.backup_hospital_id = None
            case.pnr_triggered = False
            case.state = CaseState.EN_ROUTE
            amb = next((a for a in w.ambulances.values() if a.case_id == case.id), None)
            if amb is not None:
                amb.route_key = f"ghatkopar->{backup_id}"
            await w.acquire_soft_hold(
                hospital_id=backup_id,
                case_id=case.id,
                ambulance_id=amb.id if amb else "amb-108-01",
                resource=ResourceKey.CATH_LAB,
                cause_id=cause_id,
            )
            await _emit(
                DomainEventType.BACKUP_ACTIVATED.value,
                case_id=case.id,
                payload={
                    "from_hospital": prev,
                    "to_hospital": backup_id,
                    "backup_confirmed": bkp_confirmed,
                    "backup_status": "CONFIRMED_BACKUP" if bkp_confirmed else "UNCONFIRMED_BACKUP",
                },
            )
            await _emit(
                DomainEventType.CASE_DIVERTED.value,
                case_id=case.id,
                payload={"fromHospitalId": prev, "toHospitalId": backup_id},
            )

    elif event_name == "specialist_leaves":
        target = hospital_id or "hosp-a"
        hosp = w.hospitals.get(target)
        if hosp is None:
            raise AuraError(status=404, title="Hospital not found", detail=target)
        hosp.capabilities["cardiologist"] = False
        hosp.capabilities["neurologist"] = False
        await _emit(
            DomainEventType.HOSPITAL_TWIN_UPDATED.value,
            payload={"hospital_id": target, "missing": ["cardiologist", "neurologist"]},
        )

    elif event_name == "signal_lost":
        amb = next((a for a in w.ambulances.values() if a.case_id), None)
        if amb is not None:
            amb.offline_mode = True
            amb.connectivity = "tunnel"
            amb.extrapolated = True
            amb.queued_sync_count += 3
            w.sms_outbox.append(
                {
                    "ambulance_id": amb.id,
                    "case_id": amb.case_id,
                    "sim_ts": w.clock.now_min(),
                    "message": f"[SIM SMS FALLBACK] {amb.callsign} signal lost in tunnel.",
                    "provenance": "simulated",
                }
            )
            await _emit(
                DomainEventType.AMBULANCE_OFFLINE.value,
                case_id=amb.case_id,
                payload={"ambulance_id": amb.id, "extrapolated": True},
            )

    elif event_name == "second_emergency":
        new_id = "case-cardiac-second"
        amb_id = "amb-108-05"
        res_b = await w.acquire_soft_hold(
            hospital_id="hosp-b",
            case_id=new_id,
            ambulance_id=amb_id,
            resource=ResourceKey.CATH_LAB,
            cause_id=cause_id,
        )
        conflict = bool(res_b.get("conflict"))
        assigned = "hosp-c" if conflict else "hosp-b"
        await w.acquire_soft_hold(
            hospital_id=assigned,
            case_id=new_id,
            ambulance_id=amb_id,
            resource=ResourceKey.CATH_LAB,
            cause_id=cause_id,
        )
        protocol = w.city_pack.capability_matrix["cardiac"]
        new_case = CaseModel(
            id=new_id,
            token_id=w.make_case_token(new_id),
            condition=ConditionType.CARDIAC,
            age_band="60-69 yrs",
            severity="critical",
            location_name="Kurla / Sion East",
            lat=19.064,
            lng=72.878,
            state=CaseState.ALERTED,
            primary_hospital_id=assigned,
            backup_hospital_id="hosp-lilavati",
            baseline_nearest_hospital_id="hosp-b",
            pnr_junction_name="Sion Flyover",
            pnr_time_remaining_min=6.0,
            pnr_margin_min=4.5,
            pnr_triggered=False,
            disclosure_tier=1,
            playbook=dict(protocol.default_playbook),
            created_at_min=w.clock.now_min(),
        )
        w.cases[new_id] = new_case
        if amb_id in w.ambulances:
            w.ambulances[amb_id].status = "en_route"
            w.ambulances[amb_id].case_id = new_id
            w.ambulances[amb_id].route_key = f"ghatkopar->{assigned}"
        await _emit(
            DomainEventType.CASE_CREATED.value,
            case_id=new_id,
            payload={
                "conflictDetected": conflict,
                "blockedHospital": "hosp-b",
                "assignedHospital": assigned,
            },
        )

    elif event_name == "heavy_rain":
        w.weather_mode = WeatherMode.HEAVY_RAIN
        w.rainfall_mm_hr = 62.0
        eff = apply_weather_to_flood_spots(
            weather_mode=WeatherMode.HEAVY_RAIN,
            rainfall_mm_hr=62.0,
            flood_spots=w.flood_spots,
        )
        await _emit(
            DomainEventType.WEATHER_CHANGED.value,
            payload={"weather_mode": "heavyRain", "rainfall_mm_hr": 62.0},
            prov=Provenance.ASSUMPTION,
        )
        for fid in eff.activated_flood_ids:
            await _emit(
                DomainEventType.FLOOD_ZONE_ACTIVATED.value,
                payload={"flood_spot_id": fid},
            )
    else:
        raise AuraError(
            status=404,
            title="Unknown chaos event",
            detail=f"Chaos event '{event_name}' is not recognized.",
        )

    return {
        "cause_id": cause_id,
        "event": event_name,
        "emitted_types": emitted_types,
    }


@router.post("/monkey", summary="Start, stop, or step seeded Chaos Monkey scheduler")
async def chaos_monkey(body: ChaosMonkeyRequest, request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    if body.action == "start":
        w.chaos_monkey_active = True
        picked = pick_seeded_chaos_event(w)
        res = await execute_chaos_cascade(w, event_name=picked)
        return {
            "request_id": getattr(request.state, "request_id", None),
            "sim_ts": w.clock.now_min(),
            "provenance": Provenance.SIMULATED.value,
            "chaos_monkey_active": True,
            "last_triggered": res,
        }
    if body.action == "step":
        picked = pick_seeded_chaos_event(w)
        res = await execute_chaos_cascade(w, event_name=picked)
        return {
            "request_id": getattr(request.state, "request_id", None),
            "sim_ts": w.clock.now_min(),
            "provenance": Provenance.SIMULATED.value,
            "chaos_monkey_active": w.chaos_monkey_active,
            "last_triggered": res,
        }
    w.chaos_monkey_active = False
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "provenance": Provenance.SIMULATED.value,
        "chaos_monkey_active": False,
    }


@router.post("/{event_name}", summary="Trigger a named chaos cascade event")
async def trigger_chaos_endpoint(
    event_name: str,
    request: Request,
    hospital_id: str | None = Query(default=None),
) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    res = await execute_chaos_cascade(w, event_name=event_name, hospital_id=hospital_id)
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "degraded": container.event_store.db_degraded,
        "provenance": Provenance.SIMULATED.value,
        **res,
    }
