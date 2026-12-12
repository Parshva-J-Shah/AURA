from __future__ import annotations

import csv
from pathlib import Path
from typing import Any

from app.config import get_settings


def load_bmc_hospitals_csv(data_dir: Path | None = None) -> list[dict[str, Any]]:
    """Load BMC/MCGM reference ward metadata CSV snapshot (offline)."""
    target = (data_dir or get_settings().data_dir) / "bmc_hospitals.csv"
    with target.open("r", encoding="utf-8", newline="") as fh:
        reader = csv.DictReader(fh)
        rows: list[dict[str, Any]] = []
        for row in reader:
            rows.append(
                {
                    "hospital_id": row["hospital_id"],
                    "bmc_name": row["bmc_name"],
                    "ward": row["ward"],
                    "ownership": row["ownership"],
                    "lat": float(row["lat"]),
                    "lng": float(row["lng"]),
                    "live_availability_note": row["live_availability_note"],
                    "provenance": "real",
                }
            )
        return rows
