from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Query, Request
from pydantic import BaseModel

from app.audit.counterfactual import run_counterfactual_fork
from app.audit.timemachine import rebuild_world_at_seq
from app.deps import get_container
from app.engine.ranking import rank_hospitals_for_case
from app.models.schemas import Provenance

router = APIRouter(prefix="/v1/timemachine", tags=["timemachine"])


class CounterfactualForkRequest(BaseModel):
    seq: int
    case_id: str = "case-demo-01"
    decision: str = "go_nearest"  # go_nearest | manual_hospital
    hospital_id: str | None = None


@router.get("/state", summary="Reconstruct exact world state as of event sequence N")
async def get_timemachine_state(
    request: Request, seq: int = Query(default=1, ge=0)
) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    events = await container.event_store.list_events(up_to_seq=seq)
    rebuilt = rebuild_world_at_seq(
        events,
        up_to_seq=seq,
        city_pack=w.city_pack,
        data_dir=container.settings.data_dir,
        seed=w.assumptions.seed,
    )
    ranked_summary = []
    if "case-demo-01" in rebuilt.cases:
        c = rebuilt.cases["case-demo-01"]
        bundle = rank_hospitals_for_case(
            hospitals=list(rebuilt.hospitals.values()),
            condition=c.condition,
            origin_area=c.location_name.split(" ")[0],
            origin_lat=c.lat,
            origin_lng=c.lng,
            hour_of_day=18,
            weather_mode=rebuilt.weather_mode,
            rainfall_mm_hr=rebuilt.rainfall_mm_hr,
            flood_spots=list(rebuilt.flood_spots.values()),
            holds=rebuilt.holds,
            sim_time_min=rebuilt.sim_ts,
            case_id=c.id,
            city_pack=w.city_pack,
            assumptions=rebuilt.assumptions,
            is_golden_scenario=c.is_golden_scenario,
        )
        ranked_summary = [
            {
                "rank": r.rank,
                "hospital_id": r.hospital.id,
                "p_ready": r.evaluation.p_ready,
                "expected_time_min": r.expected_time_min,
            }
            for r in bundle.ranked
        ]

    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": rebuilt.sim_ts,
        "provenance": Provenance.DERIVED.value,
        "reconstructed_seq": rebuilt.seq,
        "weather_mode": rebuilt.weather_mode.value,
        "rainfall_mm_hr": rebuilt.rainfall_mm_hr,
        "flooded_spots": [f.id for f in rebuilt.flood_spots.values() if f.flooded],
        "active_holds_count": sum(1 for h in rebuilt.holds if h.status.value == "active"),
        "ranked_demo_01": ranked_summary,
    }


@router.post(
    "/fork",
    summary="Counterfactual time-machine fork comparing alternate decision outcomes",
)
async def fork_timemachine(body: CounterfactualForkRequest, request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    events = await container.event_store.list_events(up_to_seq=body.seq)
    result = run_counterfactual_fork(
        events=events,
        seq=body.seq,
        case_id=body.case_id,
        decision=body.decision,
        alternate_hospital_id=body.hospital_id,
        city_pack=w.city_pack,
        data_dir=container.settings.data_dir,
        seed=w.assumptions.seed,
    )
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        **result,
    }
