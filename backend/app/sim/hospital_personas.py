from __future__ import annotations

from dataclasses import dataclass

from app.models.schemas import HandshakeState


@dataclass(frozen=True)
class HospitalPersonaProfile:
    """
    Internal simulator behaviour profiles used so the reliability rule has signal to learn.
    Persona names are internal only and never presented as real-world hospital traits.
    """

    key: str
    reply_delay_min: float
    preferred_handshake: HandshakeState | None
    contradiction_probability: float
    feed_drop_probability: float


PERSONA_PROFILES: dict[str, HospitalPersonaProfile] = {
    "reliable": HospitalPersonaProfile(
        key="reliable",
        reply_delay_min=0.5,
        preferred_handshake=HandshakeState.ACCEPTED,
        contradiction_probability=0.05,
        feed_drop_probability=0.02,
    ),
    "slow": HospitalPersonaProfile(
        key="slow",
        reply_delay_min=3.2,
        preferred_handshake=HandshakeState.NEED_5_MIN,
        contradiction_probability=0.12,
        feed_drop_probability=0.10,
    ),
    "silent": HospitalPersonaProfile(
        key="silent",
        reply_delay_min=99.0,
        preferred_handshake=None,
        contradiction_probability=0.25,
        feed_drop_probability=0.60,
    ),
    "overclaimer": HospitalPersonaProfile(
        key="overclaimer",
        reply_delay_min=0.8,
        preferred_handshake=HandshakeState.ACCEPTED,
        contradiction_probability=0.72,
        feed_drop_probability=0.15,
    ),
    "flaky": HospitalPersonaProfile(
        key="flaky",
        reply_delay_min=2.0,
        preferred_handshake=HandshakeState.ACCEPTED,
        contradiction_probability=0.30,
        feed_drop_probability=0.55,
    ),
}
