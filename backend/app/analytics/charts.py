from __future__ import annotations

from typing import Any

from app.analytics.crossfilter import AnalyticsFilter
from app.benchmark.generator import mean, percentile
from app.engine.confidence import compute_confidence
from app.models.errors import AuraError
from app.services.world import WorldService


def build_chart_payload(
    *,
    chart_id: int,
    world: WorldService,
    benchmark: dict[str, Any],
    filtered_records: list[dict[str, Any]],
    filt: AnalyticsFilter,
) -> dict[str, Any]:
    """Compute any of the 18 ChartCatalogue views directly from shared engine/benchmark state."""
    recs = filtered_records or list(benchmark["records"])
    n_times = [float(r["nearestTimeMin"]) for r in recs]
    nc_times = [float(r["nearestCheckTimeMin"]) for r in recs]
    a_times = [float(r["auraTimeMin"]) for r in recs]
    event_range = [1, world.event_store.count]

    def _wrap(
        title: str,
        series: Any,
        axes: dict[str, Any],
        *,
        sim: bool = True,
        provenance: str = "simulated",
    ) -> dict[str, Any]:
        final_title = (
            title
            if (not sim or title.endswith("(simulation result)"))
            else f"{title} (simulation result)"
        )
        return {
            "chart_id": chart_id,
            "title": final_title,
            "sim": sim,
            "provenance": provenance,
            "source_event_range": event_range,
            "active_filters": filt.model_dump(),
            "axes": axes,
            "series": series,
        }

    if chart_id == 1:
        return _wrap(
            "Time-to-treatment by policy (simulation result)",
            [
                {"policy": "Nearest", "mean": mean(n_times), "p90": percentile(n_times, 0.9)},
                {
                    "policy": "Nearest + Stale Check",
                    "mean": mean(nc_times),
                    "p90": percentile(nc_times, 0.9),
                },
                {"policy": "AURA", "mean": mean(a_times), "p90": percentile(a_times, 0.9)},
            ],
            {"x": "policy", "y": "minutes"},
        )
    if chart_id == 2:
        buckets = [
            ("<=25m", 0, 25),
            ("26-35m", 25, 35),
            ("36-45m", 35, 45),
            ("46-55m", 45, 55),
            ("56m+", 55, 999),
        ]
        series = [
            {
                "bucket": label,
                "nearest": sum(1 for v in n_times if lo <= v < hi),
                "aura": sum(1 for v in a_times if lo <= v < hi),
            }
            for label, lo, hi in buckets
        ]
        return _wrap(
            "Distribution of time-to-treatment (simulation result)",
            series,
            {"x": "bucket", "y": "count"},
        )
    if chart_id == 3:
        return _wrap(
            "Degradation under missing live feeds (simulation result)",
            benchmark["coverageStress"],
            {"x": "live_feed_coverage_pct", "y": "mean_min"},
        )
    if chart_id == 4:
        return _wrap(
            "Flagship ablation contribution (simulation result)",
            benchmark["ablation"],
            {"x": "ablation_variant", "y": "mean_time_min"},
        )
    if chart_id == 5:
        series = [
            {
                "hour": row.hour,
                "label": row.label,
                "multiplier": row.multiplier,
                "congestion_pct": row.congestion_pct,
            }
            for row in world.city_pack.hourly_congestion
        ]
        return _wrap(
            "Congestion multiplier by hour x zone (simulation result)",
            series,
            {"x": "hour", "y": "multiplier"},
            provenance="assumption",
        )
    if chart_id == 6:
        ages = [0, 5, 10, 20, 30, 45, 60]
        series = [
            {
                "age_min": age,
                "liveFeed_r95": compute_confidence(
                    0.95, age, world.assumptions.tau_minutes
                ).as_float,
                "hospitalReply_r90": compute_confidence(
                    0.90, age, world.assumptions.tau_minutes
                ).as_float,
                "crewReport_r70": compute_confidence(
                    0.70, age, world.assumptions.tau_minutes
                ).as_float,
            }
            for age in ages
        ]
        return _wrap(
            "Readiness confidence decay c = r*exp(-age/tau) (simulation result)",
            series,
            {"x": "age_min", "y": "confidence"},
            provenance="derived",
        )
    if chart_id == 7:
        now = world.clock.now_min()
        series = []
        for h in world.hospitals.values():
            cl = h.claims[0] if h.claims else None
            c_val = (
                compute_confidence(
                    cl.reliability, max(0.0, now - cl.timestamp_min), cl.tau_minutes
                ).as_float
                if cl
                else 0.2
            )
            series.append({"hospital_id": h.id, "label": h.short_label, "confidence": c_val})
        return _wrap(
            "Confidence gauge per hospital (simulation result)",
            series,
            {"x": "hospital", "y": "confidence"},
        )
    if chart_id == 8:
        by_h: dict[str, list[dict[str, Any]]] = {}
        for r in recs:
            by_h.setdefault(str(r["hospitalLabel"]), []).append(r)
        series = [
            {
                "hospitalLabel": lbl,
                "etaMeanMin": mean([float(x["etaMin"]) for x in items]),
                "readinessMean": mean([float(x["readinessScore"]) for x in items]),
                "count": len(items),
            }
            for lbl, items in by_h.items()
        ]
        return _wrap(
            "ETA range vs readiness (simulation result)",
            series,
            {"x": "eta_min", "y": "readiness_score"},
        )
    if chart_id == 9:
        total = len(recs)
        eligible = total
        alerted = total
        redirected = sum(1 for r in recs if r.get("redirectedAura"))
        arrived = total
        return _wrap(
            "Case funnel / Sankey (simulation result)",
            [
                {"stage": "Calls", "count": total},
                {"stage": "Eligible", "count": eligible},
                {"stage": "Alerted", "count": alerted},
                {"stage": "BackupActivated", "count": redirected},
                {"stage": "Arrived", "count": arrived},
            ],
            {"x": "stage", "y": "count"},
        )
    if chart_id == 10:
        series = [
            {
                "hospital_id": h.id,
                "label": h.short_label,
                "capable_count": sum(1 for v in h.capabilities.values() if v),
                "total_capacity": sum(h.capacity.values()),
            }
            for h in world.hospitals.values()
        ]
        return _wrap(
            "Hospital capability radar (simulation result)",
            series,
            {"x": "hospital", "y": "capabilities"},
        )
    if chart_id == 11:
        series = [h.model_dump(mode="json", by_alias=False) for h in world.holds]
        return _wrap("Soft-hold timeline (simulation result)", series, {"x": "time", "y": "hold"})
    if chart_id == 12:
        hs_vals = [float(r.get("handshakeResponseSec", 40.0)) for r in recs]
        return _wrap(
            "Handshake response-time distribution (simulation result)",
            [
                {
                    "min": min(hs_vals) if hs_vals else 0,
                    "mean": mean(hs_vals),
                    "p90": percentile(hs_vals, 0.9),
                }
            ],
            {"x": "metric", "y": "seconds"},
        )
    if chart_id == 13:
        by_fz: dict[str, int] = {}
        for r in recs:
            fz = str(r["floodZone"])
            by_fz[fz] = by_fz.get(fz, 0) + 1
        series = [{"floodZone": k, "cases": v} for k, v in sorted(by_fz.items())]
        return _wrap(
            "BMC flood hotspot impact intensity (simulation result)",
            series,
            {"x": "flood_zone", "y": "cases"},
        )
    if chart_id == 14:
        by_cond: dict[str, list[float]] = {}
        for r in recs:
            by_cond.setdefault(str(r["condition"]), []).append(float(r["preAlertLeadMin"]))
        series = [{"condition": k, "meanLeadMin": mean(v)} for k, v in sorted(by_cond.items())]
        return _wrap(
            "Pre-alert lead time by condition (simulation result)",
            series,
            {"x": "condition", "y": "lead_min"},
        )
    if chart_id == 15:
        n_recs = max(1, len(recs))
        share_series: dict[str, float] = {
            "nearestRedirectPct": round(
                sum(1 for r in recs if r["redirectedNearest"]) / n_recs * 100.0, 1
            ),
            "auraRedirectPct": round(
                sum(1 for r in recs if r["redirectedAura"]) / n_recs * 100.0, 1
            ),
            "backupActivatedPct": round(
                sum(1 for r in recs if r["backupActivated"]) / n_recs * 100.0, 1
            ),
        }
        return _wrap(
            "Redirect and backup share (simulation result)",
            share_series,
            {"x": "policy", "y": "pct"},
        )
    if chart_id == 16:
        return _wrap(
            "City state weather impact (simulation result)",
            benchmark["byCityState"],
            {"x": "city_state", "y": "mean_min"},
        )
    if chart_id == 17:
        first = (
            recs[0]
            if recs
            else {
                "id": "SIM-0001",
                "etaMin": 20.0,
                "detourMin": 15.0,
                "doorToTreatMin": 14.0,
            }
        )
        detour_val = float(str(first.get("detourMin", 15.0)))
        return _wrap(
            "Per-case E[T] waterfall (simulation result)",
            {
                "case_id": first["id"],
                "eta_min": first["etaMin"],
                "detour_risk_min": round(detour_val * 0.1, 1),
                "door_to_treat_min": first["doorToTreatMin"],
            },
            {"x": "component", "y": "minutes"},
        )
    if chart_id == 18:
        recent = world.event_store._memory_log[-20:]
        return _wrap(
            "Live session event stream",
            [ev.model_dump(mode="json") for ev in recent],
            {"x": "seq", "y": "event"},
            sim=False,
            provenance="derived",
        )

    raise AuraError(status=404, title="Chart not found", detail=f"Unknown chart_id: {chart_id}")
