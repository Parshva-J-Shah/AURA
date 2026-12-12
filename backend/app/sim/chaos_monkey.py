from __future__ import annotations

from app.services.world import WorldService

CHAOS_MONKEY_POOL: tuple[str, ...] = (
    "heavy_rain",
    "hospital_a_icu_full",
    "specialist_leaves",
    "signal_lost",
    "hindmata_flooded",
)


def pick_seeded_chaos_event(world: WorldService) -> str:
    return world.rng.pick_random(CHAOS_MONKEY_POOL)
