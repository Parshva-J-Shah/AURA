from __future__ import annotations

from copy import deepcopy
from typing import Any, cast

from app.models.events import EventEnvelope

# Fields banned across ALL roles by privacy-by-design (DPDP-aligned prototype)
GLOBAL_FORBIDDEN_PII_KEYS = frozenset(
    {"patient_name", "name_pii", "phone", "mobile", "aadhaar", "email", "address"}
)

# Medical fields redacted for family tracking role
MEDICAL_FIELDS = frozenset(
    {
        "condition",
        "severity",
        "age_band",
        "ageBand",
        "playbook",
        "vitals",
        "clinical_notes",
        "resource_checklist",
        "primary_bottleneck",
        "diagnosis",
        "ecgFinding",
        "spo2Pct",
    }
)


def _strip_keys(obj: Any, blocked_keys: frozenset[str]) -> Any:
    if isinstance(obj, dict):
        out: dict[str, Any] = {}
        for k, v in obj.items():
            if k in blocked_keys:
                continue
            out[k] = _strip_keys(v, blocked_keys)
        return out
    if isinstance(obj, list):
        return [_strip_keys(item, blocked_keys) for item in obj]
    return obj


def redact_payload_for_role(
    payload: dict[str, Any], *, role: str, disclosure_tier: int = 3
) -> dict[str, Any]:
    """Centralized serializer-layer role & tier redactor."""
    cleaned = cast(dict[str, Any], _strip_keys(deepcopy(payload), GLOBAL_FORBIDDEN_PII_KEYS))

    if role == "family":
        return cast(dict[str, Any], _strip_keys(cleaned, MEDICAL_FIELDS))

    if role == "hospital" and disclosure_tier < 2:
        cleaned = cast(
            dict[str, Any],
            _strip_keys(cleaned, frozenset({"playbook", "vitals", "vitals_and_playbook"})),
        )

    return cleaned


def redact_event_for_role(event: EventEnvelope, role: str) -> EventEnvelope:
    """Apply role redaction before pushing any WebSocket/SSE/audit event."""
    if role == "family":
        safe_payload = redact_payload_for_role(event.payload, role="family", disclosure_tier=0)
        return event.model_copy(update={"payload": safe_payload})
    if role == "hospital":
        tier = int(event.payload.get("disclosure_tier", 1))
        safe_payload = redact_payload_for_role(event.payload, role="hospital", disclosure_tier=tier)
        return event.model_copy(update={"payload": safe_payload})
    return event.model_copy(
        update={"payload": redact_payload_for_role(event.payload, role=role, disclosure_tier=3)}
    )
