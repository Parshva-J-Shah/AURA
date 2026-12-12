from __future__ import annotations

from app.models.errors import AuraError
from app.models.schemas import CaseState

ALLOWED_TRANSITIONS: dict[CaseState, frozenset[CaseState]] = {
    CaseState.CALL_RECEIVED: frozenset({CaseState.ELIGIBILITY_FILTER, CaseState.CANCELLED}),
    CaseState.ELIGIBILITY_FILTER: frozenset({CaseState.RANKED, CaseState.CANCELLED}),
    CaseState.RANKED: frozenset({CaseState.ALERTED, CaseState.CANCELLED}),
    CaseState.ALERTED: frozenset(
        {
            CaseState.AWAITING_REPLY,
            CaseState.EN_ROUTE,
            CaseState.DIVERTED,
            CaseState.ARRIVED,
            CaseState.CANCELLED,
        }
    ),
    CaseState.AWAITING_REPLY: frozenset(
        {
            CaseState.EN_ROUTE,
            CaseState.UNCONFIRMED_ESCALATED,
            CaseState.DIVERTED,
            CaseState.ARRIVED,
            CaseState.CANCELLED,
        }
    ),
    CaseState.UNCONFIRMED_ESCALATED: frozenset(
        {
            CaseState.EN_ROUTE,
            CaseState.DIVERTED,
            CaseState.AWAITING_REPLY,
            CaseState.ARRIVED,
            CaseState.CANCELLED,
        }
    ),
    CaseState.EN_ROUTE: frozenset({CaseState.DIVERTED, CaseState.ARRIVED, CaseState.CANCELLED}),
    CaseState.DIVERTED: frozenset({CaseState.EN_ROUTE, CaseState.ARRIVED, CaseState.CANCELLED}),
    CaseState.ARRIVED: frozenset({CaseState.CLOSED, CaseState.CANCELLED}),
    CaseState.CLOSED: frozenset(),
    CaseState.CANCELLED: frozenset(),
}


def allowed_next_states(current: CaseState) -> list[str]:
    return sorted(s.value for s in ALLOWED_TRANSITIONS.get(current, frozenset()))


def assert_transition_allowed(current: CaseState, target: CaseState) -> CaseState:
    """Validate explicit case state machine transition; raise HTTP 409 on illegal move."""
    if current == target:
        return target
    allowed = ALLOWED_TRANSITIONS.get(current, frozenset())
    if target not in allowed:
        raise AuraError(
            status=409,
            title="Illegal case state transition",
            detail=(f"Cannot transition case from {current.value} to {target.value}."),
            error_type="https://aura.mumbai/errors/illegal-transition",
            extra={
                "current_state": current.value,
                "requested_state": target.value,
                "allowed_next_states": allowed_next_states(current),
            },
        )
    return target
