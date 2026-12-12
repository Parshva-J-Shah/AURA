from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from app.models.errors import AuraError
from app.models.schemas import FeedStatus

SCENARIOS_DIR = Path(__file__).resolve().parent


def list_scenarios() -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    for p in sorted(SCENARIOS_DIR.glob("*.json")):
        data = json.loads(p.read_text(encoding="utf-8"))
        out.append({"id": str(data["scenario_id"]), "title": str(data["title"])})
    return out


def load_scenario_spec(scenario_id: str) -> dict[str, Any]:
    path = SCENARIOS_DIR / f"{scenario_id}.json"
    if not path.exists():
        raise AuraError(
            status=404,
            title="Scenario not found",
            detail=f"Scenario '{scenario_id}' does not exist.",
        )
    data: dict[str, Any] = json.loads(path.read_text(encoding="utf-8"))
    return data


def apply_hospital_overrides(hospitals: dict[str, Any], overrides: dict[str, Any]) -> None:
    for hid, patch in overrides.items():
        hosp = hospitals.get(hid)
        if hosp is None:
            continue
        if "persona" in patch:
            hosp.persona = str(patch["persona"])
        if "feed_status" in patch:
            hosp.feed_status = FeedStatus(str(patch["feed_status"]))
