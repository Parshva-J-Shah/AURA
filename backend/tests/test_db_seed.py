from __future__ import annotations

import json
from pathlib import Path

import jsonschema
import pytest
from sqlalchemy import func, select

from app.cities.loader import load_city_pack
from app.config import get_settings
from app.ingest.adapters import BmcBedDashboardAdapter
from app.ingest.bmc_opendata import load_bmc_hospitals_csv
from app.ingest.flood_spots import load_flood_spots_geojson
from app.ingest.osm_hospitals import load_osm_hospitals_snapshot
from app.models.db import (
    CaseORM,
    ClaimORM,
    EventORM,
    HospitalORM,
    SoftHoldORM,
    build_async_engine,
    build_session_factory,
)
from app.models.schemas import ResourceKey, normalize_resource_key
from scripts.seed import seed_database


def test_mumbai_city_pack_and_snapshots() -> None:
    settings = get_settings()
    city = load_city_pack("mumbai")
    assert city.city_id == "mumbai"
    assert city.get_hourly_multiplier(18) == 2.03
    assert len(city.flood_spots) == 8

    hospitals = load_osm_hospitals_snapshot(settings.data_dir)
    assert len(hospitals) == 6
    real_pins = [h for h in hospitals if not h["isIllustrativeScenario"]]
    assert all(h["geoProvenance"] == "real" for h in real_pins)

    bmc_rows = load_bmc_hospitals_csv(settings.data_dir)
    assert len(bmc_rows) >= 5
    floods = load_flood_spots_geojson(settings.data_dir)
    assert all(f["approximate"] is True and f["geo_provenance"] == "real" for f in floods)


def test_hospital_feed_schema_and_stub_adapter() -> None:
    settings = get_settings()
    schema_path = settings.data_dir / "schemas" / "hospital-feed.json"
    schema = json.loads(schema_path.read_text(encoding="utf-8"))
    sample_payload = {
        "hospital_id": "hosp-b",
        "observed_at": "2026-12-12T10:00:00Z",
        "sim_time_min": 96,
        "source": "liveFeed",
        "provenance": "simulated",
        "resources": [{"kind": "cathLab", "available": True, "capacity": 1, "confirmed_use": 0}],
    }
    jsonschema.validate(instance=sample_payload, schema=schema)
    claims = BmcBedDashboardAdapter().parse_feed_payload(sample_payload)
    assert len(claims) == 1
    assert claims[0].resource == ResourceKey.CATH_LAB
    assert claims[0].available is True


def test_resource_alias_normalization() -> None:
    assert normalize_resource_key("cath_lab") == ResourceKey.CATH_LAB
    assert normalize_resource_key("icu_bed") == ResourceKey.ICU
    assert normalize_resource_key("ccu_bed") == ResourceKey.CCU
    assert normalize_resource_key("OT") == ResourceKey.OT


@pytest.mark.asyncio
async def test_seed_database_idempotent(tmp_path: Path) -> None:
    db_path = tmp_path / "test_seed.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"

    first = await seed_database(database_url=db_url, reset=True)
    second = await seed_database(database_url=db_url, reset=True)
    assert first == second
    assert first["hospitals"] == 6
    assert first["cases"] == 3

    engine = build_async_engine(db_url)
    factory = build_session_factory(engine)
    async with factory() as session:
        hosp_n = await session.scalar(select(func.count(HospitalORM.id)))
        claim_n = await session.scalar(select(func.count(ClaimORM.id)))
        case_n = await session.scalar(select(func.count(CaseORM.id)))
        hold_n = await session.scalar(select(func.count(SoftHoldORM.id)))
        ev_n = await session.scalar(select(func.count(EventORM.seq)))
    await engine.dispose()

    assert hosp_n == 6
    assert claim_n >= 7
    assert case_n == 3
    assert hold_n == 3
    assert ev_n == 3
