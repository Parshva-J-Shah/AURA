from __future__ import annotations

import asyncio
import statistics
import time
from pathlib import Path
from tempfile import TemporaryDirectory

import httpx

from app.config import Settings, get_settings
from app.main import create_app
from app.models.events import DomainEventType
from app.models.schemas import Provenance, Role
from scripts.seed import seed_database


async def run_load_measurements() -> dict[str, object]:
    with TemporaryDirectory() as tmp:
        db_url = f"sqlite+aiosqlite:///{(Path(tmp) / 'load.db').as_posix()}"
        await seed_database(database_url=db_url, reset=True)
        get_settings.cache_clear()
        settings = Settings(database_url=db_url)
        from app.deps import build_runtime_container

        app = create_app()
        container = await build_runtime_container(settings)
        app.state.container = container

        try:
            transport = httpx.ASGITransport(app=app)
            post_latencies_ms: list[float] = []
            rec_latencies_ms: list[float] = []

            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                for _i in range(40):
                    t0 = time.perf_counter()
                    r = await client.post(
                        "/v1/cases",
                        json={
                            "condition": "cardiac",
                            "location_name": "Ghatkopar East",
                            "lat": 19.086,
                            "lng": 72.9082,
                            "severity": "critical",
                        },
                    )
                    assert r.status_code == 200
                    post_latencies_ms.append((time.perf_counter() - t0) * 1000.0)

                    t1 = time.perf_counter()
                    rec = await client.post("/v1/cases/case-demo-01/recommend")
                    assert rec.status_code == 200
                    rec_latencies_ms.append((time.perf_counter() - t1) * 1000.0)

                # Benchmark 1000-case runtime
                b0 = time.perf_counter()
                bench = await client.post("/v1/benchmark/run", json={"total_cases": 1000})
                assert bench.status_code == 200
                bench_s = time.perf_counter() - b0

            # Measure WebSocket fan-out across 50 subscribers
            subs = [container.bus.subscribe(channels={"global"}) for _ in range(50)]
            f0 = time.perf_counter()
            await container.emit_event(
                event_id="evt-load-fanout",
                event_type=DomainEventType.RANKING_CHANGED.value,
                actor_role=Role.ADMIN,
                case_id="case-demo-01",
                payload={"fanout": 50},
                provenance=Provenance.DERIVED,
            )
            fanout_ms = (time.perf_counter() - f0) * 1000.0
            for s in subs:
                assert not s.queue.empty()
                container.bus.unsubscribe(s.subscriber_id)

            post_sorted = sorted(post_latencies_ms)
            rec_sorted = sorted(rec_latencies_ms)
            return {
                "post_cases_p50_ms": round(statistics.median(post_sorted), 2),
                "post_cases_p95_ms": round(post_sorted[int(0.95 * (len(post_sorted) - 1))], 2),
                "recommend_p50_ms": round(statistics.median(rec_sorted), 2),
                "recommend_p95_ms": rec_sorted[int(0.95 * (len(rec_sorted) - 1))],
                "ws_50_client_fanout_ms": round(fanout_ms, 2),
                "benchmark_1000_cases_s": round(bench_s, 3),
            }
        finally:
            await container.close()
            get_settings.cache_clear()


def test_latency_budgets() -> None:
    report = asyncio.run(run_load_measurements())
    assert report["post_cases_p95_ms"] < 200.0  # type: ignore[operator]
    assert report["ws_50_client_fanout_ms"] < 50.0  # type: ignore[operator]
    assert report["benchmark_1000_cases_s"] < 10.0  # type: ignore[operator]


if __name__ == "__main__":
    import json

    print(json.dumps(asyncio.run(run_load_measurements()), indent=2))
