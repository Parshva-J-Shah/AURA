from __future__ import annotations

from pathlib import Path
from typing import Any

import yaml
from pydantic import BaseModel, Field

from app.models.schemas import EngineAssumptionsModel

CITIES_DIR = Path(__file__).resolve().parent


class HourCongestionConfig(BaseModel):
    hour: int
    label: str
    multiplier: float
    congestion_pct: int


class FloodSpotConfig(BaseModel):
    id: str
    name: str
    ward: str
    lat: float
    lng: float
    radius_meters: int
    severity_weight: float
    sim_penalty_min: float
    approximate: bool = True
    snapped_to_osm: bool = True


class ConditionProtocolConfig(BaseModel):
    label: str
    emoji: str
    required: list[str]
    preferred: list[str]
    primary_bottleneck: str
    checklist_note: str
    default_playbook: dict[str, str | bool] = Field(default_factory=dict)


class CityPackConfig(BaseModel):
    city_id: str
    city_name: str
    country: str = "IN"
    abdm_hfr_ready: bool = True
    demo_only: bool = False
    operators: list[str]
    languages: list[str]
    assumptions: EngineAssumptionsModel
    base_free_flow_kmh: float = 38.0
    hourly_congestion: list[HourCongestionConfig]
    flood_spots: list[FloodSpotConfig]
    capability_matrix: dict[str, ConditionProtocolConfig] = Field(default_factory=dict)

    def get_hourly_multiplier(self, hour_of_day: int) -> float:
        h = ((int(hour_of_day) % 24) + 24) % 24
        for row in self.hourly_congestion:
            if row.hour == h:
                return row.multiplier
        return 1.5


def load_city_pack(city_id: str = "mumbai") -> CityPackConfig:
    path = CITIES_DIR / f"{city_id}.yaml"
    if not path.exists():
        raise FileNotFoundError(f"City pack YAML not found: {path}")
    raw: dict[str, Any] = yaml.safe_load(path.read_text(encoding="utf-8"))
    return CityPackConfig.model_validate(raw)
