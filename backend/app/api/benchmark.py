from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from app.deps import get_container
from app.models.errors import AuraError
from app.models.schemas import EngineAssumptionsModel, Provenance

router = APIRouter(prefix="/v1/benchmark", tags=["benchmark"])


class BenchmarkRunRequest(BaseModel):
    total_cases: int = Field(default=1000, ge=20, le=5000)
    assumptions: EngineAssumptionsModel | None = None
    prealert_door_saving_min: float = Field(default=3.0, ge=-15.0, le=15.0)
    true_ready_live_prob: float = Field(default=0.84, ge=0.0, le=1.0)
    true_ready_stale_prob: float = Field(default=0.62, ge=0.0, le=1.0)
    cohort_overrides: list[dict[str, Any]] | None = None


@router.post("/run", summary="Execute seeded Monte Carlo emergency benchmark in process pool")
async def run_benchmark_endpoint(body: BenchmarkRunRequest, request: Request) -> dict[str, Any]:
    container = get_container(request)
    res = await container.benchmark_manager.run_benchmark(
        container.world,
        total_cases=body.total_cases,
        assumptions=body.assumptions,
        cohort_overrides=body.cohort_overrides,
        prealert_door_saving_min=body.prealert_door_saving_min,
        true_ready_live_prob=body.true_ready_live_prob,
        true_ready_stale_prob=body.true_ready_stale_prob,
    )
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": container.clock.now_min(),
        "provenance": Provenance.SIMULATED.value,
        "banner": "Simulation results. Not real-world outcomes.",
        "benchmark_id": res["benchmark_id"],
        "seed": res["seed"],
        "totalCases": res["totalCases"],
        "auraWon": res["auraWon"],
        "auraDeltaVsNearestMin": res["auraDeltaVsNearestMin"],
        "policies": res["policies"],
        "coverageStress": res["coverageStress"],
        "ablation": res["ablation"],
        "byCityState": res["byCityState"],
        "generator_assumptions": res["generator_assumptions"],
    }


@router.get("/{benchmark_id}", summary="Retrieve full cached benchmark run including records")
async def get_benchmark_result(benchmark_id: str, request: Request) -> dict[str, Any]:
    container = get_container(request)
    res = container.benchmark_manager.get_run(benchmark_id)
    if res is None:
        raise AuraError(status=404, title="Benchmark run not found", detail=benchmark_id)
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": container.clock.now_min(),
        "provenance": Provenance.SIMULATED.value,
        "banner": "Simulation results. Not real-world outcomes.",
        **res,
    }
