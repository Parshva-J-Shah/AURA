from __future__ import annotations

from app.engine.reliability import apply_reliability_feedback
from app.models.events import DomainEventType
from app.models.schemas import ClaimModel, ClaimSource, FeedStatus, Role, normalize_resource_key
from app.services.world import WorldService
from app.sim.hospital_personas import PERSONA_PROFILES


async def run_feed_daemon_pulse(world: WorldService) -> dict[str, int]:
    """
    Simulated hospital feed pulse:
    - Live/reliable feeds refresh claims periodically.
    - Flaky feeds drop out (feedStatus='stale') without emitting fresh claims,
      causing confidence decay naturally.
    - Overclaimers emit optimistic claims and contradict later when checked.
    """
    now = world.clock.now_min()
    refreshed = 0
    dropped = 0

    for hosp in world.hospitals.values():
        profile = PERSONA_PROFILES.get(hosp.persona, PERSONA_PROFILES["reliable"])
        if hosp.persona == "silent":
            continue

        if world.rng.next_float() < profile.feed_drop_probability:
            if hosp.feed_status == FeedStatus.LIVE:
                hosp.feed_status = FeedStatus.STALE
                dropped += 1
                await world.emit(
                    event_type=DomainEventType.HOSPITAL_CONFIDENCE_CHANGED.value,
                    actor_role=Role.ADMIN,
                    payload={"hospital_id": hosp.id, "feed_status": "stale"},
                )
            continue

        if hosp.feed_status in (FeedStatus.LIVE, FeedStatus.STALE):
            hosp.feed_status = FeedStatus.LIVE
            res_key = normalize_resource_key("ct")
            avail = hosp.capacity.get(res_key.value, 1) > hosp.confirmed_use.get(res_key.value, 0)
            hosp.claims = [c for c in hosp.claims if c.resource != res_key]
            hosp.claims.append(
                ClaimModel(
                    id=world.next_seq_id("feed"),
                    hospital_id=hosp.id,
                    resource=res_key,
                    available=avail,
                    value=0.95 if avail else 0.0,
                    source=ClaimSource.LIVE_FEED,
                    timestamp_min=now,
                    reliability=world.assumptions.r_live_feed,
                    tau_minutes=25.0,
                    p_prior=0.6,
                )
            )
            if hosp.persona == "overclaimer":
                stats, _ = apply_reliability_feedback(
                    hosp.reliability_stats, was_available_as_expected=False
                )
                hosp.reliability_stats = stats
            refreshed += 1
            await world.emit(
                event_type=DomainEventType.HOSPITAL_TWIN_UPDATED.value,
                actor_role=Role.ADMIN,
                payload={"hospital_id": hosp.id, "resource": res_key.value, "source": "liveFeed"},
            )

    return {"refreshed": refreshed, "dropped": dropped}
