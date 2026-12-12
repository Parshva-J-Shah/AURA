from __future__ import annotations

from dataclasses import dataclass

from app.models.schemas import FloodSpotModel, WeatherMode, normalize_weather_mode


@dataclass(frozen=True)
class WeatherTransitionEffect:
    weather_mode: WeatherMode
    rainfall_mm_hr: float
    activated_flood_ids: tuple[str, ...]
    cleared_flood_ids: tuple[str, ...]
    speed_note: str


def apply_weather_to_flood_spots(
    *,
    weather_mode: WeatherMode | str,
    rainfall_mm_hr: float,
    flood_spots: dict[str, FloodSpotModel],
    explicit_flood_ids: list[str] | None = None,
) -> WeatherTransitionEffect:
    """Apply documented SIM weather state to BMC flood zones cleanly."""
    mode = normalize_weather_mode(weather_mode)
    activated: list[str] = []
    cleared: list[str] = []

    if mode in (WeatherMode.CLEAR, WeatherMode.OVERCAST, WeatherMode.LIGHT_RAIN):
        for fid, spot in flood_spots.items():
            if spot.flooded:
                spot.flooded = False
                cleared.append(fid)
        return WeatherTransitionEffect(
            weather_mode=mode,
            rainfall_mm_hr=rainfall_mm_hr,
            activated_flood_ids=(),
            cleared_flood_ids=tuple(cleared),
            speed_note="Dry / light weather: flood zone penalties cleared.",
        )

    # Heavy rain or floodAlert
    target_ids = set(explicit_flood_ids or [])
    if not target_ids:
        if mode == WeatherMode.HEAVY_RAIN:
            target_ids = {"flood-sion", "flood-milan"}
        else:
            target_ids = {"flood-hindmata", "flood-sion", "flood-milan"}

    for fid in target_ids:
        target_spot = flood_spots.get(fid)
        if target_spot is not None and not target_spot.flooded:
            target_spot.flooded = True
            activated.append(fid)

    return WeatherTransitionEffect(
        weather_mode=mode,
        rainfall_mm_hr=rainfall_mm_hr,
        activated_flood_ids=tuple(activated),
        cleared_flood_ids=(),
        speed_note=f"Monsoon SIM ({rainfall_mm_hr:.0f} mm/h): corridor penalties active.",
    )
