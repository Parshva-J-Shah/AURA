from __future__ import annotations

from typing import Any

from pydantic import BaseModel


class AnalyticsFilter(BaseModel):
    condition: str | None = None
    city_state: str | None = None
    hospital_label: str | None = None
    flood_zone: str | None = None
    coverage_pct: int | None = None
    hour_min: int | None = None
    hour_max: int | None = None
    selected_case_ids: list[str] | None = None


def apply_cross_filter(
    records: list[dict[str, Any]], filt: AnalyticsFilter
) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    id_set = set(filt.selected_case_ids) if filt.selected_case_ids else None

    for rec in records:
        if filt.condition and rec.get("condition") != filt.condition:
            continue
        if filt.city_state and rec.get("cityState") != filt.city_state:
            continue
        if filt.hospital_label and rec.get("hospitalLabel") != filt.hospital_label:
            continue
        if filt.flood_zone and rec.get("floodZone") != filt.flood_zone:
            continue
        if filt.coverage_pct is not None and rec.get("liveFeedCoveragePct") != filt.coverage_pct:
            continue
        hr = int(rec.get("hourOfDay", 12))
        if filt.hour_min is not None and hr < filt.hour_min:
            continue
        if filt.hour_max is not None and hr > filt.hour_max:
            continue
        if id_set is not None and rec.get("id") not in id_set:
            continue
        out.append(rec)
    return out
