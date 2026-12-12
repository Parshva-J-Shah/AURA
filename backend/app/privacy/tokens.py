from __future__ import annotations

import base64
import hashlib
import hmac
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt

from app.models.errors import AuraError
from app.models.schemas import Role


def generate_tokenised_case_id(case_id: str, secret: str, salt: int | str) -> str:
    """Deterministic Base32 HMAC-SHA256 pseudonym; never exposes raw database ID."""
    digest = hmac.new(
        secret.encode("utf-8"),
        f"{case_id}:{salt}".encode(),
        hashlib.sha256,
    ).digest()
    return base64.b32encode(digest[:6]).decode("ascii").rstrip("=")


def issue_demo_jwt(*, role: Role, actor_id: str, secret: str, expires_min: int = 120) -> str:
    now = datetime.now(UTC)
    payload = {
        "sub": actor_id,
        "role": role.value,
        "demo": True,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=expires_min)).timestamp()),
    }
    return str(jwt.encode(payload, secret, algorithm="HS256"))


def verify_demo_jwt(token: str, secret: str) -> dict[str, Any]:
    try:
        decoded: dict[str, Any] = jwt.decode(token, secret, algorithms=["HS256"])
        return decoded
    except jwt.PyJWTError as exc:
        raise AuraError(
            status=401,
            title="Invalid or expired demo token",
            detail="Demo token verification failed.",
        ) from exc


def issue_family_track_token(
    *, case_token_id: str, case_id: str, secret: str, expires_min: int = 180
) -> str:
    now = datetime.now(UTC)
    payload = {
        "kind": "family_track",
        "token_id": case_token_id,
        "case_id": case_id,
        "scope": "destination_eta_only",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=expires_min)).timestamp()),
    }
    return str(jwt.encode(payload, secret, algorithm="HS256"))


def verify_family_track_token(token: str, secret: str) -> dict[str, Any]:
    try:
        decoded: dict[str, Any] = jwt.decode(token, secret, algorithms=["HS256"])
        if decoded.get("kind") != "family_track":
            raise AuraError(
                status=403, title="Invalid token scope", detail="Family token required."
            )
        return decoded
    except jwt.PyJWTError as exc:
        raise AuraError(
            status=401,
            title="Invalid or expired family tracking link",
            detail="Tracking link token is invalid or expired.",
        ) from exc
