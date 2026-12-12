from __future__ import annotations

from typing import Any

from app.benchmark.generator import mean, percentile
from app.models.schemas import FeedStatus
from app.services.world import WorldService


def compute_analytics_kpis(
    world: WorldService, filtered_records: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    n = len(filtered_records)
    aura_times = [float(r["auraTimeMin"]) for r in filtered_records]
    nearest_times = [float(r["nearestTimeMin"]) for r in filtered_records]
    live_hosp_n = sum(1 for h in world.hospitals.values() if h.feed_status == FeedStatus.LIVE)
    live_pct = round(live_hosp_n / max(1, len(world.hospitals)) * 100.0, 1)
    flood_reroutes = sum(
        1
        for r in filtered_records
        if r.get("cityState") == "monsoon" and r.get("redirectedNearest")
    )
    hs_times = sorted(float(r.get("handshakeResponseSec", 40.0)) for r in filtered_records)
    median_hs = hs_times[len(hs_times) // 2] if hs_times else 0.0

    return [
        {
            "id": "mean_time_to_treatment",
            "label": "Mean time-to-treatment (SIM)",
            "value": mean(aura_times),
            "unit": "min",
            "baseline_value": mean(nearest_times),
            "formula": "AVG(ETA_h + failover_detour + W_h)",
            "source": "Benchmark + Engine Store",
            "provenance": "simulated",
        },
        {
            "id": "p90_time_to_treatment",
            "label": "P90 time-to-treatment (SIM)",
            "value": percentile(aura_times, 0.9),
            "unit": "min",
            "formula": "PERCENTILE_CONT(0.90, T_aura)",
            "source": "Benchmark Simulation",
            "provenance": "simulated",
        },
        {
            "id": "cases_redirected_pct",
            "label": "Cases redirected % (SIM)",
            "value": round(
                sum(1 for r in filtered_records if r.get("redirectedAura")) / max(1, n) * 100.0, 1
            ),
            "unit": "%",
            "formula": "COUNT(redirected_aura) / N * 100",
            "source": "Benchmark Simulation",
            "provenance": "simulated",
        },
        {
            "id": "bed_conflicts_prevented",
            "label": "Bed conflicts prevented (SIM)",
            "value": sum(1 for r in filtered_records if r.get("conflictPrevented")),
            "unit": "cases",
            "formula": "COUNT(nearest_conflict AND NOT aura_conflict)",
            "source": "Soft-Hold Mesh Engine",
            "provenance": "simulated",
        },
        {
            "id": "avg_pre_alert_lead_min",
            "label": "Avg pre-alert lead time (SIM)",
            "value": mean([float(r.get("preAlertLeadMin", 0.0)) for r in filtered_records]),
            "unit": "min",
            "formula": "AVG(ETA_mid - alert_offset)",
            "source": "Pre-Alert Passport",
            "provenance": "simulated",
        },
        {
            "id": "mean_data_confidence",
            "label": "Mean data confidence (SIM)",
            "value": mean([float(r.get("confidencePct", 0.0)) for r in filtered_records]),
            "unit": "%",
            "formula": "AVG(100 * r * exp(-age / tau))",
            "source": "Capability Twin",
            "provenance": "derived",
        },
        {
            "id": "live_feed_coverage_pct",
            "label": "Live-feed hospital coverage (SIM)",
            "value": live_pct,
            "unit": "%",
            "formula": "COUNT(feedStatus == 'live') / COUNT(hospitals) * 100",
            "source": "Live Feed Simulator",
            "provenance": "simulated",
        },
        {
            "id": "flood_affected_reroutes",
            "label": "Flood-affected reroutes (SIM)",
            "value": flood_reroutes,
            "unit": "cases",
            "formula": "COUNT(cityState == 'monsoon' AND nearest_diverted)",
            "source": "Congestion + BMC Flood Spots",
            "provenance": "simulated",
        },
        {
            "id": "handshake_response_median_s",
            "label": "Handshake response median (SIM)",
            "value": median_hs,
            "unit": "s",
            "formula": "MEDIAN(replied_at - asked_at)",
            "source": "Hospital Handshake Log",
            "provenance": "simulated",
        },
        {
            "id": "backup_activations",
            "label": "Twin-Lock backup activations (SIM)",
            "value": sum(1 for r in filtered_records if r.get("backupActivated")),
            "unit": "cases",
            "formula": "COUNT(backup_activated)",
            "source": "Twin-Lock Failover Engine",
            "provenance": "simulated",
        },
    ]
