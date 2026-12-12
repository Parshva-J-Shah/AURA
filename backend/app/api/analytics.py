from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Query, Request

from app.analytics.charts import build_chart_payload
from app.analytics.crossfilter import AnalyticsFilter, apply_cross_filter
from app.analytics.grid import query_case_grid
from app.analytics.kpis import compute_analytics_kpis
from app.deps import get_container
from app.models.schemas import Provenance

router = APIRouter(prefix="/v1", tags=["analytics"])


async def _ensure_benchmark(request: Request) -> dict[str, Any]:
    container = get_container(request)
    if container.benchmark_manager.latest_result is not None:
        return container.benchmark_manager.latest_result
    return await container.benchmark_manager.run_benchmark(container.world, total_cases=300)


def _extract_filter(
    condition: str | None = None,
    city_state: str | None = None,
    hospital_label: str | None = None,
    flood_zone: str | None = None,
    coverage_pct: int | None = None,
    hour_min: int | None = None,
    hour_max: int | None = None,
    selected_case_ids: str | None = None,
) -> AnalyticsFilter:
    ids = (
        [x.strip() for x in selected_case_ids.split(",") if x.strip()]
        if selected_case_ids
        else None
    )
    return AnalyticsFilter(
        condition=condition,
        city_state=city_state,
        hospital_label=hospital_label,
        flood_zone=flood_zone,
        coverage_pct=coverage_pct,
        hour_min=hour_min,
        hour_max=hour_max,
        selected_case_ids=ids,
    )


@router.get("/kpis", summary="Compute 10 BI KPIs with formulas & provenance using shared filter")
async def get_kpis(
    request: Request,
    condition: str | None = Query(default=None),
    city_state: str | None = Query(default=None),
    hospital_label: str | None = Query(default=None),
    flood_zone: str | None = Query(default=None),
    coverage_pct: int | None = Query(default=None),
    hour_min: int | None = Query(default=None),
    hour_max: int | None = Query(default=None),
    selected_case_ids: str | None = Query(default=None),
) -> dict[str, Any]:
    container = get_container(request)
    bench = await _ensure_benchmark(request)
    filt = _extract_filter(
        condition=condition,
        city_state=city_state,
        hospital_label=hospital_label,
        flood_zone=flood_zone,
        coverage_pct=coverage_pct,
        hour_min=hour_min,
        hour_max=hour_max,
        selected_case_ids=selected_case_ids,
    )
    filtered = apply_cross_filter(list(bench["records"]), filt)
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": container.clock.now_min(),
        "provenance": Provenance.SIMULATED.value,
        "active_filters": filt.model_dump(),
        "matched_cases": len(filtered),
        "kpis": compute_analytics_kpis(container.world, filtered),
    }


@router.get("/analytics/charts/{chart_id}", summary="Serve chart #1-#18 with shared cross-filters")
async def get_analytics_chart(
    chart_id: int,
    request: Request,
    condition: str | None = Query(default=None),
    city_state: str | None = Query(default=None),
    hospital_label: str | None = Query(default=None),
    flood_zone: str | None = Query(default=None),
    coverage_pct: int | None = Query(default=None),
    hour_min: int | None = Query(default=None),
    hour_max: int | None = Query(default=None),
    selected_case_ids: str | None = Query(default=None),
) -> dict[str, Any]:
    container = get_container(request)
    bench = await _ensure_benchmark(request)
    filt = _extract_filter(
        condition=condition,
        city_state=city_state,
        hospital_label=hospital_label,
        flood_zone=flood_zone,
        coverage_pct=coverage_pct,
        hour_min=hour_min,
        hour_max=hour_max,
        selected_case_ids=selected_case_ids,
    )
    filtered = apply_cross_filter(list(bench["records"]), filt)
    payload = build_chart_payload(
        chart_id=chart_id,
        world=container.world,
        benchmark=bench,
        filtered_records=filtered,
        filt=filt,
    )
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": container.clock.now_min(),
        **payload,
    }


@router.get("/analytics/cases", summary="Server-side sorted, paginated, cross-filtered case grid")
async def get_analytics_cases(
    request: Request,
    condition: str | None = Query(default=None),
    city_state: str | None = Query(default=None),
    hospital_label: str | None = Query(default=None),
    flood_zone: str | None = Query(default=None),
    coverage_pct: int | None = Query(default=None),
    hour_min: int | None = Query(default=None),
    hour_max: int | None = Query(default=None),
    selected_case_ids: str | None = Query(default=None),
    search: str | None = Query(default=None),
    sort_by: str = Query(default="id"),
    sort_dir: str = Query(default="asc"),
    limit: int = Query(default=50, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
) -> dict[str, Any]:
    container = get_container(request)
    bench = await _ensure_benchmark(request)
    filt = _extract_filter(
        condition=condition,
        city_state=city_state,
        hospital_label=hospital_label,
        flood_zone=flood_zone,
        coverage_pct=coverage_pct,
        hour_min=hour_min,
        hour_max=hour_max,
        selected_case_ids=selected_case_ids,
    )
    grid = query_case_grid(
        list(bench["records"]),
        filt=filt,
        sort_by=sort_by,
        sort_dir=sort_dir,
        limit=limit,
        offset=offset,
        search=search,
    )
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": container.clock.now_min(),
        "provenance": Provenance.SIMULATED.value,
        **grid,
    }
