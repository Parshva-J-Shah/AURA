from __future__ import annotations

import json
import logging
import re
from contextvars import ContextVar
from datetime import UTC, datetime
from typing import Any

request_id_ctx: ContextVar[str] = ContextVar("request_id", default="-")

# Patterns redacted defensively so PII / tokens never enter logs
_PHONE_RE = re.compile(r"(?:\+91[\-\s]?|(?<!\d))[6-9]\d{9}\b")
_BEARER_RE = re.compile(r"Bearer\s+[A-Za-z0-9\-_\.]+", re.IGNORECASE)
_SENSITIVE_KEY_RE = re.compile(
    r"(patient_name|phone|mobile|aadhaar|aadhar|address|email|family_token|jwt)",
    re.IGNORECASE,
)


def scrub_text(text: str) -> str:
    """Scrub potential PII or bearer secrets from arbitrary log strings."""
    cleaned = _BEARER_RE.sub("Bearer [REDACTED]", text)
    cleaned = _PHONE_RE.sub("[REDACTED_PHONE]", cleaned)
    return cleaned


def scrub_dict(data: Any) -> Any:
    """Recursively redact forbidden PII/token fields from log payloads."""
    if isinstance(data, dict):
        out: dict[str, Any] = {}
        for key, value in data.items():
            if _SENSITIVE_KEY_RE.search(str(key)):
                out[key] = "[REDACTED]"
            else:
                out[key] = scrub_dict(value)
        return out
    if isinstance(data, list):
        return [scrub_dict(item) for item in data]
    if isinstance(data, str):
        return scrub_text(data)
    return data


class PiiScrubbingJsonFormatter(logging.Formatter):
    """Structured JSON formatter that removes any accidental PII or credentials."""

    def format(self, record: logging.LogRecord) -> str:
        msg = scrub_text(record.getMessage())
        payload: dict[str, Any] = {
            "ts": datetime.now(UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "request_id": request_id_ctx.get(),
            "msg": msg,
        }
        extra_data = getattr(record, "extra_data", None)
        if isinstance(extra_data, dict):
            payload["data"] = scrub_dict(extra_data)
        if record.exc_info:
            payload["exc"] = scrub_text(self.formatException(record.exc_info))
        return json.dumps(payload, separators=(",", ":"), ensure_ascii=True)


def configure_logging(level: int = logging.INFO) -> logging.Logger:
    logger = logging.getLogger("aura")
    logger.setLevel(level)
    if not logger.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(PiiScrubbingJsonFormatter())
        logger.addHandler(handler)
    logger.propagate = False
    return logger
