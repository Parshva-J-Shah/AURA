from __future__ import annotations

import asyncio
from concurrent.futures import ProcessPoolExecutor
from typing import Any

from app.benchmark.cache import compute_benchmark_cache_key
from app.benchmark.generator import DEFAULT_COHORT, CohortHospitalSpec, simulate_benchmark_batch
from app.cities.loader import load_city_pack
from app.models.events import DomainEventType
from app.models.schemas import EngineAssumptionsModel, Provenance, Role
from app.services.world import WorldService


def _worker_entrypoint(kwargs: dict[str, Any]) -> dict[str, object]:
    """Top-level picklable entrypoint for Windows/POSIX ProcessPoolExecutor."""
    city = load_city_pack(str(kwargs["city_id"]))
    assumptions = EngineAssumptionsModel.model_validate(kwargs["assumptions"])
    cohort_raw = kwargs.get("cohort")
    cohort = tuple(CohortHospitalSpec(**c) for c in cohort_raw) if cohort_raw else DEFAULT_COHORT
    return simulate_benchmark_batch(
        total_cases=int(kwargs["total_cases"]),
        assumptions=assumptions,
        city_pack=city,
        cohort=cohort,
        prealert_door_saving_min=float(kwargs.get("prealert_door_saving_min", 3.0)),
        true_ready_live_prob=float(kwargs.get("true_ready_live_prob", 0.84)),
        true_ready_stale_prob=float(kwargs.get("true_ready_stale_prob", 0.62)),
    )


class BenchmarkManager:
    def __init__(self) -> None:
        self._cache: dict[str, dict[str, Any]] = {}
        self._runs: dict[str, dict[str, Any]] = {}
        self.latest_result: dict[str, Any] | None = None

    def clear_latest(self) -> None:
        """Clear latest benchmark cohort snapshot after sim/scenario reset."""
        self.latest_result = None

    def get_run(self, bench_id: str) -> dict[str, Any] | None:
        return self._runs.get(bench_id)

    async def run_benchmark(
        self,
        world: WorldService,
        *,
        total_cases: int = 1000,
        assumptions: EngineAssumptionsModel | None = None,
        cohort_overrides: list[dict[str, Any]] | None = None,
        prealert_door_saving_min: float = 3.0,
        true_ready_live_prob: float = 0.84,
        true_ready_stale_prob: float = 0.62,
    ) -> dict[str, Any]:
        eff = assumptions or world.assumptions
        extra_params = {
            "cohort": cohort_overrides or [],
            "prealert_door_saving_min": prealert_door_saving_min,
            "true_ready_live_prob": true_ready_live_prob,
            "true_ready_stale_prob": true_ready_stale_prob,
            **eff.model_dump(mode="json", by_alias=False),
        }
        cache_key = compute_benchmark_cache_key(
            seed=eff.seed, total_cases=total_cases, params=extra_params
        )
        bench_id = f"bench-{cache_key[:10]}"

        await world.emit(
            event_type=DomainEventType.BENCHMARK_PROGRESS.value,
            actor_role=Role.JUDGE,
            payload={"benchmark_id": bench_id, "progress_pct": 10, "cases_done": 0},
            provenance=Provenance.SIMULATED,
        )

        if cache_key in self._cache:
            await world.emit(
                event_type=DomainEventType.BENCHMARK_PROGRESS.value,
                actor_role=Role.JUDGE,
                payload={
                    "benchmark_id": bench_id,
                    "progress_pct": 65,
                    "cases_done": int(total_cases * 0.65),
                },
                provenance=Provenance.SIMULATED,
            )
            result = dict(self._cache[cache_key])
        else:
            loop = asyncio.get_running_loop()
            worker_args = {
                "city_id": world.city_pack.city_id,
                "total_cases": total_cases,
                "assumptions": eff.model_dump(mode="json", by_alias=False),
                "cohort": cohort_overrides,
                "prealert_door_saving_min": prealert_door_saving_min,
                "true_ready_live_prob": true_ready_live_prob,
                "true_ready_stale_prob": true_ready_stale_prob,
            }
            with ProcessPoolExecutor(max_workers=2) as pool:
                fut = loop.run_in_executor(pool, _worker_entrypoint, worker_args)
                for pct in (35, 65, 85):
                    if fut.done():
                        break
                    await asyncio.sleep(0.18)
                    if not fut.done():
                        await world.emit(
                            event_type=DomainEventType.BENCHMARK_PROGRESS.value,
                            actor_role=Role.JUDGE,
                            payload={
                                "benchmark_id": bench_id,
                                "progress_pct": pct,
                                "cases_done": int(total_cases * pct / 100),
                            },
                            provenance=Provenance.SIMULATED,
                        )
                result = await fut
            self._cache[cache_key] = dict(result)

        result_with_id = {
            "benchmark_id": bench_id,
            "cache_key": cache_key,
            **result,
        }
        self._runs[bench_id] = result_with_id
        self.latest_result = result_with_id

        await world.emit(
            event_type=DomainEventType.BENCHMARK_COMPLETED.value,
            actor_role=Role.JUDGE,
            payload={
                "benchmark_id": bench_id,
                "total_cases": total_cases,
                "aura_won": result["auraWon"],
                "delta_min": result["auraDeltaVsNearestMin"],
            },
            provenance=Provenance.SIMULATED,
        )
        return result_with_id
