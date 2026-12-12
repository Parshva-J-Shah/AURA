from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Query, Request
from pydantic import BaseModel, Field

from app.api.chaos import execute_chaos_cascade
from app.deps import get_container
from app.engine.rng import Mulberry32
from app.models.events import DomainEventType
from app.models.schemas import Provenance, Role, normalize_weather_mode
from app.sim.scenarios.loader import (
    apply_hospital_overrides,
    list_scenarios,
    load_scenario_spec,
)

router = APIRouter(tags=["simulation"])


class SimSpeedRequest(BaseModel):
    speed: float = Field(ge=0.5, le=20.0)


class SimPauseRequest(BaseModel):
    paused: bool


class SimHourRequest(BaseModel):
    hour_of_day: int = Field(ge=0, le=23)


@router.post("/v1/sim/reset", summary="Reset world deterministically with optional seed")
async def reset_simulation(
    request: Request,
    seed: int | None = Query(default=None),
) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    next_seed = seed if seed is not None else container.settings.seed
    await container.event_store.reset_store()
    w.rng = Mulberry32(next_seed)
    w._id_counter = 0
    w.load_defaults_in_memory()
    w.assumptions.seed = next_seed
    w.last_replay_chain_tip = None
    w.sms_outbox.clear()
    container.benchmark_manager.clear_latest()
    container.replay_buffer.seed([])

    ev = await w.emit(
        event_type=DomainEventType.SIM_RESET.value,
        actor_role=Role.DISPATCHER,
        payload={"seed": next_seed, "is_replay": False},
        provenance=Provenance.SIMULATED,
    )
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "provenance": Provenance.SIMULATED.value,
        "seed": next_seed,
        "chain_tip": ev.hash,
    }


@router.post("/v1/sim/speed", summary="Set simulation clock speed multiplier (x1, x2, x10)")
async def set_sim_speed(body: SimSpeedRequest, request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    w.clock.speed_multiplier = body.speed
    await w.emit(
        event_type=DomainEventType.SIM_SPEED_CHANGED.value,
        actor_role=Role.DISPATCHER,
        payload={"speed_multiplier": body.speed},
    )
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "provenance": Provenance.SIMULATED.value,
        "speed_multiplier": w.clock.speed_multiplier,
    }


@router.post("/v1/sim/pause", summary="Pause or resume simulation clock")
async def set_sim_pause(body: SimPauseRequest, request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    w.paused = body.paused
    w.clock.paused = body.paused
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "provenance": Provenance.SIMULATED.value,
        "paused": w.paused,
    }


@router.put("/v1/sim/hour", summary="Set simulated Mumbai time-of-day hour (0..23) and rerank")
async def set_sim_hour(body: SimHourRequest, request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    w.hour_of_day = body.hour_of_day
    await w.emit(
        event_type=DomainEventType.RANKING_CHANGED.value,
        actor_role=Role.DISPATCHER,
        case_id=w.selected_case_id if w.selected_case_id in w.cases else None,
        payload={
            "hour_of_day": body.hour_of_day,
            "note": f"City hour set to {body.hour_of_day:02d}:00",
        },
        provenance=Provenance.ASSUMPTION,
    )
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "provenance": Provenance.ASSUMPTION.value,
        "hour_of_day": w.hour_of_day,
    }


@router.post("/v1/sim/replay", summary="Deterministic replay & chain hash verify")
async def replay_deterministic_sequence(
    request: Request,
    seed: int | None = Query(default=None),
) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    next_seed = seed if seed is not None else w.assumptions.seed
    previous_tip = w.last_replay_chain_tip

    await container.event_store.reset_store()
    w.rng = Mulberry32(next_seed)
    w._id_counter = 0
    w.load_defaults_in_memory()
    w.assumptions.seed = next_seed
    w.sms_outbox.clear()
    container.benchmark_manager.clear_latest()
    container.replay_buffer.seed([])

    await w.emit(
        event_type=DomainEventType.SIM_RESET.value,
        actor_role=Role.JUDGE,
        payload={"seed": next_seed, "is_replay": True, "note": "Deterministic replay initialized"},
    )
    await execute_chaos_cascade(w, event_name="hindmata_flooded")
    await execute_chaos_cascade(w, event_name="hospital_b_cath_unavailable")

    new_tip = container.event_store.chain_tip
    matched = (previous_tip == new_tip) if previous_tip is not None else None
    w.last_replay_chain_tip = new_tip
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "provenance": Provenance.DERIVED.value,
        "seed": next_seed,
        "chain_tip": new_tip,
        "previous_chain_tip": previous_tip,
        "matched": matched,
    }


@router.get("/v1/sim/state", summary="Full world snapshot and SyncableState projection")
async def get_sim_state(request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "provenance": Provenance.SIMULATED.value,
        "chain_tip": container.event_store.chain_tip,
        "events_count": container.event_store.count,
        "seed": w.assumptions.seed,
        "paused": w.paused,
        "speed_multiplier": w.clock.speed_multiplier,
        "weather_mode": w.weather_mode.value,
        "syncable_state": w.build_frontend_syncable_state(),
    }


@router.get("/v1/scenarios", summary="List bundled reproducible scenarios")
async def get_scenarios(request: Request) -> dict[str, Any]:
    container = get_container(request)
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": container.clock.now_min(),
        "provenance": Provenance.SIMULATED.value,
        "scenarios": list_scenarios(),
    }


@router.post("/v1/scenarios/{scenario_id}/load", summary="Load a named versioned demo scenario")
async def load_scenario(scenario_id: str, request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    spec = load_scenario_spec(scenario_id)

    await container.event_store.reset_store()
    seed = int(spec.get("seed", container.settings.seed))
    w.rng = Mulberry32(seed)
    w._id_counter = 0
    w.load_defaults_in_memory()
    w.assumptions.seed = seed
    w.clock.set_time(float(spec.get("sim_time_min", 100.0)))
    w.hour_of_day = int(spec.get("hour_of_day", 18))
    w.weather_mode = normalize_weather_mode(str(spec.get("weather_mode", "overcast")))
    w.rainfall_mm_hr = float(spec.get("rainfall_mm_hr", 0.0))
    for fid in spec.get("flooded_ids", []):
        if fid in w.flood_spots:
            w.flood_spots[fid].flooded = True
    apply_hospital_overrides(w.hospitals, spec.get("hospital_overrides", {}))
    w.last_replay_chain_tip = None
    w.sms_outbox.clear()
    container.benchmark_manager.clear_latest()
    container.replay_buffer.seed([])

    await w.emit(
        event_type=DomainEventType.SIM_RESET.value,
        actor_role=Role.DISPATCHER,
        payload={"scenario_id": scenario_id, "seed": seed, "is_replay": False},
    )

    for ev_name in spec.get("scripted_events", []):
        if ev_name == "handshake_timeout":
            await w.trigger_silence_timeouts(force_case_id="case-demo-01")
        else:
            await execute_chaos_cascade(w, event_name=str(ev_name))

    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "provenance": Provenance.SIMULATED.value,
        "scenario_id": scenario_id,
        "title": spec.get("title"),
        "seed": seed,
        "chain_tip": container.event_store.chain_tip,
    }
