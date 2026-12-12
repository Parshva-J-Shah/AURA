from __future__ import annotations

from dataclasses import dataclass

from app.models.events import DomainEventType
from app.models.schemas import CaseState, Provenance, Role, SoftHoldStatus
from app.routing.bundled import BundledRouteCatalog
from app.services.world import WorldService
from app.sim.ambulance_mover import step_ambulance_along_route


@dataclass
class ReevalLoopState:
    last_top_by_case: dict[str, str | None]
    last_pnr_triggered: set[str]


async def run_reevaluation_tick(
    world: WorldService,
    *,
    catalog: BundledRouteCatalog,
    loop_state: ReevalLoopState,
    delta_sim_min: float = 0.5,
) -> dict[str, int]:
    """
    Continuous 1-tick re-evaluation heartbeat:
    - Advances sim clock (unless paused)
    - Expires stale soft-holds & enforces handshake silence timeout
    - Steps active ambulances & handles tunnel connectivity extrapolation
    - Unlocks progressive privacy disclosure tiers on ETA thresholds (~15m / ~5m / arrival)
    - Emits debounced events ONLY when rankings, holds, PNR, or tier states actually change.
    """
    if world.paused:
        return {"ticks": 0, "events": 0}

    world.clock.advance(delta_sim_min)
    now = world.clock.now_min()
    emitted = 0

    # 1. Expire holds on simulation clock
    for h in world.holds:
        if h.status == SoftHoldStatus.ACTIVE and now >= h.expires_at_min:
            h.status = SoftHoldStatus.EXPIRED
            h.released_reason = "ttl_expired"
            await world.emit(
                event_type=DomainEventType.HOLD_EXPIRED.value,
                actor_role=Role.ADMIN,
                case_id=h.case_id,
                payload={"hold_id": h.id, "hospital_id": h.hospital_id},
            )
            emitted += 1

    # 2. Check silent handshake timeouts
    timed_out = await world.trigger_silence_timeouts()
    emitted += len(timed_out)

    # 3. Advance en-route ambulances & re-evaluate active cases
    hour_mult = world.city_pack.get_hourly_multiplier(world.hour_of_day)
    flood_list = list(world.flood_spots.values())

    for amb in world.ambulances.values():
        if amb.status != "en_route":
            continue
        mv = step_ambulance_along_route(
            ambulance=amb,
            catalog=catalog,
            flood_spots=flood_list,
            hour_multiplier=hour_mult,
            weather_mode=world.weather_mode,
            rainfall_mm_hr=world.rainfall_mm_hr,
            speed_factor=world.assumptions.ambulance_speed_factor,
            delta_sim_min=delta_sim_min,
            sim_time_min=now,
            base_free_flow_kmh=world.city_pack.base_free_flow_kmh,
        )
        if mv.entered_tunnel:
            world.sms_outbox.append(
                {
                    "ambulance_id": amb.id,
                    "case_id": amb.case_id,
                    "sim_ts": now,
                    "message": (
                        f"[SIM SMS FALLBACK] {amb.callsign} entered tunnel segment; "
                        "using cached route."
                    ),
                    "provenance": "simulated",
                }
            )
            await world.emit(
                event_type=DomainEventType.AMBULANCE_OFFLINE.value,
                actor_role=Role.CREW,
                case_id=amb.case_id,
                payload={
                    "ambulance_id": amb.id,
                    "extrapolated": True,
                    "smsFallbackQueued": True,
                },
            )
            emitted += 1

        await world.emit(
            event_type=DomainEventType.AMBULANCE_POSITION.value,
            actor_role=Role.CREW,
            case_id=amb.case_id,
            payload={
                "ambulance_id": amb.id,
                "lat": mv.lat,
                "lng": mv.lng,
                "bearing": mv.bearing,
                "progress": mv.progress,
                "speed_kmh": mv.speed_kmh,
                "extrapolated": mv.extrapolated,
                "in_flood_zone": mv.in_flood_zone,
            },
        )
        emitted += 1

    # 4. Re-rank active cases & check PNR / tiered privacy ETA gates
    for case in world.cases.values():
        if case.state not in (
            CaseState.ALERTED,
            CaseState.AWAITING_REPLY,
            CaseState.UNCONFIRMED_ESCALATED,
            CaseState.EN_ROUTE,
            CaseState.DIVERTED,
        ):
            continue
        bundle, _ = world.evaluate_case(case.id)
        if not bundle.ranked:
            continue
        top = bundle.ranked[0]
        prev_top = loop_state.last_top_by_case.get(case.id)
        if prev_top is not None and prev_top != top.hospital.id:
            await world.emit(
                event_type=DomainEventType.RANKING_CHANGED.value,
                actor_role=Role.ADMIN,
                case_id=case.id,
                payload={"previous": prev_top, "new": top.hospital.id},
                provenance=Provenance.DERIVED,
            )
            emitted += 1
        loop_state.last_top_by_case[case.id] = top.hospital.id

        # Check PNR margin/approach
        case.pnr_margin_min = bundle.margin_to_next_best_min
        if (
            bundle.margin_to_next_best_min <= world.assumptions.pnr_threshold_min
            and case.id not in loop_state.last_pnr_triggered
            and case.backup_hospital_id
        ):
            case.pnr_triggered = True
            loop_state.last_pnr_triggered.add(case.id)
            await world.emit(
                event_type=DomainEventType.PNR_APPROACHING.value,
                actor_role=Role.ADMIN,
                case_id=case.id,
                payload={
                    "junctionName": case.pnr_junction_name,
                    "marginMin": bundle.margin_to_next_best_min,
                    "backupHospitalId": case.backup_hospital_id,
                },
                provenance=Provenance.DERIVED,
            )
            emitted += 1

        # Automatic server-driven progressive privacy disclosure based on live ETA
        case_amb = next((a for a in world.ambulances.values() if a.case_id == case.id), None)
        remaining_eta = top.eta.mid_min * max(0.05, 1.0 - (case_amb.progress if case_amb else 0.1))
        if remaining_eta <= 5.5 and case.disclosure_tier < 2:
            case.disclosure_tier = 2
            await world.emit(
                event_type=DomainEventType.DISCLOSURE_UNLOCKED.value,
                actor_role=Role.ADMIN,
                case_id=case.id,
                payload={"tier": 2, "eta_remaining_min": round(remaining_eta, 1)},
                provenance=Provenance.DERIVED,
            )
            emitted += 1

    return {"ticks": 1, "events": emitted}
