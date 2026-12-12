from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request
from pydantic import BaseModel

from app.deps import get_container
from app.models.schemas import Provenance, Role
from app.privacy.tokens import issue_demo_jwt, issue_family_track_token

router = APIRouter(prefix="/v1/auth", tags=["auth"])


class DemoLoginRequest(BaseModel):
    role: Role
    actor_id: str = "demo-user"
    case_id: str | None = None


@router.post("/demo-login", summary="Issue prototype HS256 demo JWT (not production identity)")
async def demo_login(body: DemoLoginRequest, request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    secret = container.settings.jwt_secret
    token = issue_demo_jwt(role=body.role, actor_id=body.actor_id, secret=secret)
    resp: dict[str, Any] = {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "provenance": Provenance.SIMULATED.value,
        "access_token": token,
        "token_type": "bearer",
        "role": body.role.value,
        "note": "Demo authentication only; not production identity management.",
    }
    if body.role == Role.FAMILY and body.case_id and body.case_id in w.cases:
        c = w.cases[body.case_id]
        resp["family_track_token"] = issue_family_track_token(
            case_token_id=c.token_id,
            case_id=c.id,
            secret=container.settings.token_secret,
        )
    return resp
