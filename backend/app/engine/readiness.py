from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from typing import Literal

from app.cities.loader import CityPackConfig
from app.engine.confidence import ConfidenceBand, ConfidenceResult, compute_confidence
from app.engine.eligibility import check_eligibility
from app.engine.rounding import clamp_decimal, round_half_up_2dp, to_decimal
from app.models.schemas import ClaimModel, ClaimSource, ConditionType, HospitalModel


@dataclass(frozen=True)
class ResourceReadinessDetail:
    resource: str
    capable: bool
    confirmed_available: bool
    confidence: float
    confidence_band: ConfidenceBand
    readiness: float
    readiness_score: int
    age_min: float
    source: str
    source_label: str
    p_source: float
    p_prior: float
    reliability: float
    tau_minutes: float
    claim: ClaimModel | None


@dataclass(frozen=True)
class HospitalTwinEvaluation:
    hospital_id: str
    readiness_score: int
    p_ready: float
    p_ready_decimal: Decimal
    confidence: float
    confidence_decimal: Decimal
    confidence_band: ConfidenceBand
    data_age_min: float
    age_label: str
    primary_source: str
    bottleneck_confirmed: bool
    bottleneck_stale: bool
    eligible: bool
    rejection_reasons: tuple[str, ...]
    resource_checklist: tuple[ResourceReadinessDetail, ...]
    aggregation_method: str
    responsiveness_state: str
    responsiveness_score: float


def compute_p_ready(c_val: Decimal | float, p_source: float, p_prior: float) -> Decimal:
    """Exact rule: P_ready = c * p_source + (1 - c) * p_prior rounded HALF_UP to 2dp."""
    c = clamp_decimal(to_decimal(c_val))
    ps = to_decimal(p_source)
    pp = to_decimal(p_prior)
    raw = c * ps + (Decimal("1") - c) * pp
    return clamp_decimal(round_half_up_2dp(raw))


def evaluate_hospital_twin(
    hospital: HospitalModel,
    condition: ConditionType,
    sim_time_min: float,
    city_pack: CityPackConfig,
    *,
    tau_override_min: float | None = None,
    stale_threshold_min: float = 20.0,
    aggregation_mode: Literal["bottleneck", "min_required"] = "bottleneck",
    conf_high_threshold: float = 0.70,
    conf_medium_threshold: float = 0.40,
    use_raw_c_for_p: bool = False,
) -> HospitalTwinEvaluation:
    elig = check_eligibility(hospital, condition, city_pack, sim_time_min=sim_time_min)
    checklist: list[ResourceReadinessDetail] = []

    for req in elig.required_resources:
        capable = bool(hospital.capabilities.get(req, False))
        matching = sorted(
            [cl for cl in hospital.claims if cl.resource.value == req],
            key=lambda cl: cl.timestamp_min,
            reverse=True,
        )
        latest = matching[0] if matching else None

        if latest is not None:
            age_min = max(0.0, sim_time_min - latest.timestamp_min)
            tau = tau_override_min if tau_override_min is not None else latest.tau_minutes
            conf: ConfidenceResult = compute_confidence(
                latest.reliability,
                age_min,
                tau,
                source=latest.source,
                high_threshold=conf_high_threshold,
                medium_threshold=conf_medium_threshold,
            )
            c_input: Decimal | float = conf.raw if use_raw_c_for_p else conf.rounded
            p_dec = compute_p_ready(c_input, latest.value, latest.p_prior)
            p_float = float(p_dec)
            confirmed_avail = (
                latest.available
                and age_min <= stale_threshold_min
                and latest.source != ClaimSource.TIME_PATTERN
            )
            checklist.append(
                ResourceReadinessDetail(
                    resource=req,
                    capable=capable,
                    confirmed_available=confirmed_avail,
                    confidence=conf.as_float,
                    confidence_band=conf.band,
                    readiness=p_float,
                    readiness_score=int(round(p_float * 100)),
                    age_min=age_min,
                    source=latest.source.value,
                    source_label=conf.age_label,
                    p_source=latest.value,
                    p_prior=latest.p_prior,
                    reliability=latest.reliability,
                    tau_minutes=tau,
                    claim=latest,
                )
            )
        else:
            cap_total = hospital.capacity.get(req, 1)
            in_use = hospital.confirmed_use.get(req, 0)
            has_slot = cap_total > in_use
            fallback_p = 0.58 if (capable and has_slot) else (0.08 if capable else 0.0)
            fallback_c = 0.20 if capable else 0.0
            fb_band: ConfidenceBand = "medium" if fallback_c >= conf_medium_threshold else "low"
            checklist.append(
                ResourceReadinessDetail(
                    resource=req,
                    capable=capable,
                    confirmed_available=False,
                    confidence=fallback_c,
                    confidence_band=fb_band,
                    readiness=fallback_p,
                    readiness_score=int(round(fallback_p * 100)),
                    age_min=45.0,
                    source="none",
                    source_label="no confirmed feed · time-of-day prior only",
                    p_source=fallback_p,
                    p_prior=fallback_p,
                    reliability=0.0,
                    tau_minutes=30.0,
                    claim=None,
                )
            )

    bottleneck_item = next(
        (item for item in checklist if item.resource == elig.primary_bottleneck),
        checklist[0] if checklist else None,
    )

    selected: ResourceReadinessDetail | None
    if aggregation_mode == "min_required" and checklist:
        selected = min(checklist, key=lambda item: item.readiness)
        agg_desc = f"min_required_resources (weakest={selected.resource})"
    else:
        selected = bottleneck_item
        agg_desc = f"primary_bottleneck ({elig.primary_bottleneck})"

    if selected is None:
        p_dec_final = Decimal("0.50")
        c_dec_final = Decimal("0.20")
        band_final: ConfidenceBand = "low"
        age_final = 45.0
        age_label = "no observation"
        src_final = "none"
    else:
        p_dec_final = round_half_up_2dp(to_decimal(selected.readiness))
        c_dec_final = round_half_up_2dp(to_decimal(selected.confidence))
        band_final = selected.confidence_band
        age_final = selected.age_min
        age_label = selected.source_label
        src_final = selected.source

    p_final = float(p_dec_final)
    return HospitalTwinEvaluation(
        hospital_id=hospital.id,
        readiness_score=int(round(p_final * 100)),
        p_ready=p_final,
        p_ready_decimal=p_dec_final,
        confidence=float(c_dec_final),
        confidence_decimal=c_dec_final,
        confidence_band=band_final,
        data_age_min=age_final,
        age_label=age_label,
        primary_source=src_final,
        bottleneck_confirmed=bool(bottleneck_item and bottleneck_item.confirmed_available),
        bottleneck_stale=age_final > stale_threshold_min,
        eligible=elig.eligible,
        rejection_reasons=elig.rejection_reasons,
        resource_checklist=tuple(checklist),
        aggregation_method=agg_desc,
        responsiveness_state=hospital.responsiveness,
        responsiveness_score=hospital.responsiveness_stats.score,
    )
