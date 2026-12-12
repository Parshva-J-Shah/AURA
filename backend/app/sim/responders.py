from __future__ import annotations

from typing import Any

from app.models.schemas import HandshakeState, normalize_resource_key
from app.services.world import WorldService
from app.sim.hospital_personas import PERSONA_PROFILES


async def run_simulated_responders_step(world: WorldService) -> list[dict[str, Any]]:
    """Advance simulated hospital responder personas cleanly via seeded RNG."""
    now = world.clock.now_min()
    actions: list[dict[str, Any]] = []

    for (case_id, hosp_id), hs in list(world.handshakes.items()):
        if hs.state != HandshakeState.PENDING:
            continue
        hosp = world.hospitals.get(hosp_id)
        if hosp is None:
            continue
        profile = PERSONA_PROFILES.get(hosp.persona, PERSONA_PROFILES["reliable"])
        if profile.preferred_handshake is None:
            continue
        if now - hs.asked_at_sim < profile.reply_delay_min:
            continue

        reply = profile.preferred_handshake
        if reply == HandshakeState.ACCEPTED and world.rng.next_float() < 0.05:
            reply = HandshakeState.DECLINED
        await world.handle_handshake(
            case_id=case_id,
            hospital_id=hosp_id,
            state=reply,
            reason="Simulated staffing delay" if reply == HandshakeState.DECLINED else None,
        )

        # Reliable/Overclaimer personas may also toggle a resource confirmation
        case = world.cases.get(case_id)
        if case is not None and reply == HandshakeState.ACCEPTED:
            protocol = world.city_pack.capability_matrix[case.condition.value]
            res_key = normalize_resource_key(protocol.primary_bottleneck)
            # Overclaimer occasionally claims available initially even when contradicted later
            claimed_avail = True
            await world.set_resource_confirmation(
                hospital_id=hosp_id,
                resource=res_key,
                available=claimed_avail,
                reliability=world.assumptions.r_hospital_reply,
            )
            if world.rng.next_float() < profile.contradiction_probability:
                await world.crew_arrive(
                    case_id, resource=res_key, was_available_as_expected=False, close_case=False
                )
        actions.append({"case_id": case_id, "hospital_id": hosp_id, "reply": reply.value})
    return actions
