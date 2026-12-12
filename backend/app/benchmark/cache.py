from __future__ import annotations

import hashlib
import json
from typing import Any

from app import __version__


def compute_benchmark_cache_key(
    *,
    seed: int,
    total_cases: int,
    params: dict[str, Any],
) -> str:
    payload = json.dumps(
        {
            "version": __version__,
            "seed": seed,
            "total_cases": total_cases,
            "params": params,
        },
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=True,
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()
