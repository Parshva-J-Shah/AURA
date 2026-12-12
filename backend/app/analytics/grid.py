from __future__ import annotations

from typing import Any

from app.analytics.crossfilter import AnalyticsFilter, apply_cross_filter


def query_case_grid(
    records: list[dict[str, Any]],
    *,
    filt: AnalyticsFilter,
    sort_by: str = "id",
    sort_dir: str = "asc",
    limit: int = 50,
    offset: int = 0,
    search: str | None = None,
) -> dict[str, Any]:
    filtered = apply_cross_filter(records, filt)
    if search:
        q = search.strip().lower()
        filtered = [
            r
            for r in filtered
            if q in str(r.get("id", "")).lower()
            or q in str(r.get("hospitalLabel", "")).lower()
            or q in str(r.get("condition", "")).lower()
            or q in str(r.get("floodZone", "")).lower()
        ]

    allowed_sort = {
        "id",
        "condition",
        "cityState",
        "hourOfDay",
        "etaMin",
        "readinessScore",
        "auraTimeMin",
        "nearestTimeMin",
    }
    key_col = sort_by if sort_by in allowed_sort else "id"
    reverse = sort_dir.lower() == "desc"
    sorted_rows = sorted(filtered, key=lambda r: r.get(key_col, ""), reverse=reverse)
    page = sorted_rows[offset : offset + max(1, min(500, limit))]

    aura_vals = [float(r["auraTimeMin"]) for r in filtered]
    stats = {
        "count": len(filtered),
        "aura_sum_min": round(sum(aura_vals), 1) if aura_vals else 0.0,
        "aura_avg_min": round(sum(aura_vals) / len(aura_vals), 1) if aura_vals else 0.0,
        "aura_min": min(aura_vals) if aura_vals else 0.0,
        "aura_max": max(aura_vals) if aura_vals else 0.0,
    }
    return {
        "total": len(filtered),
        "limit": limit,
        "offset": offset,
        "active_filters": filt.model_dump(),
        "summary_stats": stats,
        "rows": page,
    }
