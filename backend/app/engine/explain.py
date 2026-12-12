from __future__ import annotations

from pydantic import BaseModel, Field

from app.engine.ranking import RankedHospital, RankingBundle
from app.models.schemas import Provenance


class ExplainAlternative(BaseModel):
    hospital_id: str
    short_label: str
    rank: int
    eligible: bool
    expected_time_min: float
    delta_vs_recommended_min: float
    readiness_score: int
    confidence: float
    confidence_band: str
    age_label: str
    eta_range_min: tuple[float, float]
    eta_mid_min: float
    responsiveness_state: str
    why_not_selected: str


class ExplainResourceItem(BaseModel):
    resource: str
    capable: bool
    confirmed_available: bool
    readiness_score: int
    confidence: float
    confidence_band: str
    age_min: float
    source_label: str


class ExplainTrace(BaseModel):
    case_id: str
    condition: str
    operational_chip: str = "Operational ranking score, not a clinical probability."
    responsiveness_rule_note: str = (
        "Handshake state tracks willingness only and NEVER alters p_ready or readiness_score."
    )
    recommended_hospital_id: str | None
    recommended_short_label: str | None
    readiness_score: int
    p_ready: float
    confidence: float
    confidence_band: str
    age_label: str
    primary_source: str
    aggregation_method: str
    responsiveness_state: str
    responsiveness_score: float
    eta_range_min: tuple[float, float]
    eta_mid_min: float
    formula: str
    substituted_math: str
    expected_time_min: float
    margin_to_next_best_min: float
    time_saved_vs_nearest_min: float
    resource_checklist: list[ExplainResourceItem] = Field(default_factory=list)
    alternatives: list[ExplainAlternative] = Field(default_factory=list)
    rejections: list[str] = Field(default_factory=list)
    provenance: Provenance = Provenance.DERIVED


def build_explanation(case_id: str, condition: str, bundle: RankingBundle) -> ExplainTrace:
    eligible = [r for r in bundle.ranked if r.evaluation.eligible]
    rec: RankedHospital | None = (
        eligible[0] if eligible else (bundle.ranked[0] if bundle.ranked else None)
    )

    rejections: list[str] = []
    for item in bundle.rejected_ineligible:
        joined = "; ".join(item.evaluation.rejection_reasons) or "Protocol/slot check failed"
        rejections.append(f"{item.hospital.short_label}: {joined}")

    if rec is None:
        return ExplainTrace(
            case_id=case_id,
            condition=condition,
            recommended_hospital_id=None,
            recommended_short_label=None,
            readiness_score=0,
            p_ready=0.0,
            confidence=0.0,
            confidence_band="low",
            age_label="none",
            primary_source="none",
            aggregation_method="none",
            responsiveness_state="pending",
            responsiveness_score=0.0,
            eta_range_min=(0.0, 0.0),
            eta_mid_min=0.0,
            formula="E[T_h] = ETA_h + (1 - p_ready_h) * D_h + W_h",
            substituted_math="No candidate hospitals evaluated.",
            expected_time_min=0.0,
            margin_to_next_best_min=0.0,
            time_saved_vs_nearest_min=0.0,
            rejections=rejections,
        )

    alternatives: list[ExplainAlternative] = []
    for alt in bundle.ranked:
        if alt.hospital.id == rec.hospital.id:
            continue
        delta = round(alt.expected_time_min - rec.expected_time_min, 1)
        if not alt.evaluation.eligible:
            reason = "; ".join(alt.evaluation.rejection_reasons)
        elif alt.evaluation.readiness_score < rec.evaluation.readiness_score:
            reason = (
                f"+{delta:.1f} min slower E[T]; lower/staler readiness "
                f"({alt.evaluation.readiness_score}/100, {alt.evaluation.age_label})"
            )
        else:
            reason = (
                f"+{delta:.1f} min slower E[T] due to longer travel corridor "
                f"(ETA mid {alt.eta.mid_min:.0f}m vs {rec.eta.mid_min:.0f}m)"
            )
        alternatives.append(
            ExplainAlternative(
                hospital_id=alt.hospital.id,
                short_label=alt.hospital.short_label,
                rank=alt.rank,
                eligible=alt.evaluation.eligible,
                expected_time_min=alt.expected_time_min,
                delta_vs_recommended_min=delta,
                readiness_score=alt.evaluation.readiness_score,
                confidence=alt.evaluation.confidence,
                confidence_band=alt.evaluation.confidence_band,
                age_label=alt.evaluation.age_label,
                eta_range_min=(alt.eta.range_low_min, alt.eta.range_high_min),
                eta_mid_min=alt.eta.mid_min,
                responsiveness_state=alt.evaluation.responsiveness_state,
                why_not_selected=reason,
            )
        )

    checklist = [
        ExplainResourceItem(
            resource=item.resource,
            capable=item.capable,
            confirmed_available=item.confirmed_available,
            readiness_score=item.readiness_score,
            confidence=item.confidence,
            confidence_band=item.confidence_band,
            age_min=item.age_min,
            source_label=item.source_label,
        )
        for item in rec.evaluation.resource_checklist
    ]

    return ExplainTrace(
        case_id=case_id,
        condition=condition,
        recommended_hospital_id=rec.hospital.id,
        recommended_short_label=rec.hospital.short_label,
        readiness_score=rec.evaluation.readiness_score,
        p_ready=rec.evaluation.p_ready,
        confidence=rec.evaluation.confidence,
        confidence_band=rec.evaluation.confidence_band,
        age_label=rec.evaluation.age_label,
        primary_source=rec.evaluation.primary_source,
        aggregation_method=rec.evaluation.aggregation_method,
        responsiveness_state=rec.evaluation.responsiveness_state,
        responsiveness_score=rec.evaluation.responsiveness_score,
        eta_range_min=(rec.eta.range_low_min, rec.eta.range_high_min),
        eta_mid_min=rec.eta.mid_min,
        formula=rec.expected_time.formula,
        substituted_math=rec.expected_time.substituted,
        expected_time_min=rec.expected_time_min,
        margin_to_next_best_min=bundle.margin_to_next_best_min,
        time_saved_vs_nearest_min=bundle.time_saved_vs_nearest_min,
        resource_checklist=checklist,
        alternatives=alternatives,
        rejections=rejections,
    )
