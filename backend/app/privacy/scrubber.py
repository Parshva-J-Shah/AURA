from __future__ import annotations

from typing import Any

from app.logging import scrub_dict, scrub_text


def sanitize_log_record(
    message: str, extra: dict[str, Any] | None = None
) -> tuple[str, dict[str, Any]]:
    return scrub_text(message), (scrub_dict(extra) if extra else {})
