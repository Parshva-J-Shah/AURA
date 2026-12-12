from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta


@dataclass
class SimClock:
    """Injectable simulation clock so engine code never touches wall-clock datetime.now()."""

    sim_time_min: float = 100.0
    speed_multiplier: float = 1.0
    paused: bool = False
    epoch_wall: datetime = datetime(2026, 12, 12, 10, 0, 0, tzinfo=UTC)
    base_sim_min: float = 100.0

    def now_min(self) -> float:
        return self.sim_time_min

    def advance(self, delta_min: float) -> float:
        if not self.paused:
            self.sim_time_min = round(self.sim_time_min + delta_min * self.speed_multiplier, 6)
        return self.sim_time_min

    def set_time(self, sim_time_min: float) -> None:
        self.sim_time_min = sim_time_min

    def wall_ts_iso(self) -> str:
        delta_s = (self.sim_time_min - self.base_sim_min) * 60.0
        dt = self.epoch_wall + timedelta(seconds=delta_s)
        return dt.isoformat().replace("+00:00", "Z")
