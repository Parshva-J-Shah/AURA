from __future__ import annotations

from typing import TYPE_CHECKING, Any

from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

if TYPE_CHECKING:
    from fastapi import FastAPI


class ProblemDetail(BaseModel):
    """RFC 9457 Problem Details error payload with optional i18n reason fields."""

    type: str = "about:blank"
    title: str
    status: int
    detail: str
    instance: str | None = None
    request_id: str | None = None
    reason_code: str | None = None
    reason_params: dict[str, Any] = Field(default_factory=dict)
    extra: dict[str, Any] = Field(default_factory=dict)


class AuraError(Exception):
    """Domain error serialized cleanly as RFC 9457 Problem Details."""

    def __init__(
        self,
        *,
        status: int,
        title: str,
        detail: str,
        error_type: str = "https://aura.mumbai/errors/domain",
        reason_code: str | None = None,
        reason_params: dict[str, Any] | None = None,
        extra: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(detail)
        self.status = status
        self.title = title
        self.detail = detail
        self.error_type = error_type
        self.reason_code = reason_code
        self.reason_params = reason_params or {}
        self.extra = extra or {}


def register_exception_handlers(app: FastAPI) -> None:
    async def aura_error_handler(request: Request, exc: Exception) -> JSONResponse:
        assert isinstance(exc, AuraError)
        req_id = getattr(request.state, "request_id", None)
        body = ProblemDetail(
            type=exc.error_type,
            title=exc.title,
            status=exc.status,
            detail=exc.detail,
            instance=str(request.url.path),
            request_id=req_id,
            reason_code=exc.reason_code,
            reason_params=exc.reason_params,
            extra=exc.extra,
        )
        return JSONResponse(
            status_code=exc.status,
            content=body.model_dump(mode="json"),
            media_type="application/problem+json",
        )

    async def validation_error_handler(request: Request, exc: Exception) -> JSONResponse:
        assert isinstance(exc, RequestValidationError)
        req_id = getattr(request.state, "request_id", None)
        body = ProblemDetail(
            type="https://aura.mumbai/errors/validation",
            title="Request validation failed",
            status=422,
            detail="One or more request parameters failed schema validation.",
            instance=str(request.url.path),
            request_id=req_id,
            extra={"errors": exc.errors()},
        )
        return JSONResponse(
            status_code=422,
            content=body.model_dump(mode="json"),
            media_type="application/problem+json",
        )

    app.add_exception_handler(AuraError, aura_error_handler)
    app.add_exception_handler(RequestValidationError, validation_error_handler)
