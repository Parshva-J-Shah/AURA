from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol

from app.models.schemas import (
    ClaimModel,
    ClaimSource,
    Provenance,
    ResourceKey,
    normalize_resource_key,
)


@dataclass(frozen=True)
class SourceObservation:
    hospital_id: str
    resource: ResourceKey
    available: bool
    value: float
    source: ClaimSource
    observed_at_sim: float
    reliability: float
    tau_minutes: float
    p_prior: float
    provenance: Provenance = Provenance.SIMULATED


class ReadinessSource(Protocol):
    """Adapter interface so adding live feeds never changes matching logic."""

    source_kind: ClaimSource

    def to_claim(self, observation: SourceObservation, claim_id: str) -> ClaimModel: ...


class _BaseReadinessAdapter:
    source_kind: ClaimSource
    default_reliability: float
    default_tau_min: float

    def to_claim(self, observation: SourceObservation, claim_id: str) -> ClaimModel:
        return ClaimModel(
            id=claim_id,
            hospital_id=observation.hospital_id,
            resource=observation.resource,
            available=observation.available,
            value=observation.value,
            source=self.source_kind,
            timestamp_min=observation.observed_at_sim,
            reliability=observation.reliability or self.default_reliability,
            tau_minutes=observation.tau_minutes or self.default_tau_min,
            p_prior=observation.p_prior,
            status="CONFIRMED",
            provenance=observation.provenance,
        )


class LiveFeedAdapter(_BaseReadinessAdapter):
    source_kind = ClaimSource.LIVE_FEED
    default_reliability = 0.95
    default_tau_min = 25.0


class HospitalReplyAdapter(_BaseReadinessAdapter):
    source_kind = ClaimSource.HOSPITAL_REPLY
    default_reliability = 0.90
    default_tau_min = 30.0


class CrewReportAdapter(_BaseReadinessAdapter):
    source_kind = ClaimSource.CREW_REPORT
    default_reliability = 0.70
    default_tau_min = 30.0


class TimePatternAdapter(_BaseReadinessAdapter):
    source_kind = ClaimSource.TIME_PATTERN
    default_reliability = 0.25
    default_tau_min = 45.0


class BmcBedDashboardAdapter(LiveFeedAdapter):
    """STUB ADAPTER ONLY (no live external BMC dashboard connection)."""

    stub: bool = True
    note: str = "Documented schema stub aligned with Apr 2026 BMC bed dashboard announcement."

    def parse_feed_payload(
        self, payload: dict[str, Any], default_sim_min: float = 100.0
    ) -> list[ClaimModel]:
        hospital_id = str(payload["hospital_id"])
        sim_min = float(payload.get("sim_time_min", default_sim_min))
        claims: list[ClaimModel] = []
        for idx, res in enumerate(payload.get("resources", [])):
            kind = normalize_resource_key(str(res["kind"]))
            cap = max(1, int(res.get("capacity", 1)))
            used = max(0, int(res.get("confirmed_use", 0)))
            free_ratio = max(0.0, min(1.0, (cap - used) / cap))
            available = bool(res.get("available", False)) and free_ratio > 0.0
            obs = SourceObservation(
                hospital_id=hospital_id,
                resource=kind,
                available=available,
                value=1.0 if available else 0.0,
                source=ClaimSource.LIVE_FEED,
                observed_at_sim=sim_min,
                reliability=self.default_reliability,
                tau_minutes=self.default_tau_min,
                p_prior=0.55,
                provenance=Provenance.SIMULATED,
            )
            claims.append(self.to_claim(obs, f"bmc-stub-{hospital_id}-{kind.value}-{idx}"))
        return claims


ADAPTER_REGISTRY: dict[ClaimSource, ReadinessSource] = {
    ClaimSource.LIVE_FEED: LiveFeedAdapter(),
    ClaimSource.HOSPITAL_REPLY: HospitalReplyAdapter(),
    ClaimSource.CREW_REPORT: CrewReportAdapter(),
    ClaimSource.TIME_PATTERN: TimePatternAdapter(),
}
