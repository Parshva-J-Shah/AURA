from __future__ import annotations

import asyncio
import hashlib
import json
from typing import Any

from sqlalchemy import delete

from app.cities.loader import load_city_pack
from app.config import get_settings
from app.ingest.bmc_opendata import load_bmc_hospitals_csv
from app.ingest.flood_spots import load_flood_spots_geojson
from app.ingest.osm_hospitals import load_osm_hospitals_snapshot
from app.models.db import (
    AmbulanceORM,
    Base,
    CaseORM,
    ClaimORM,
    ConsentORM,
    DisclosureRecordORM,
    EventORM,
    HandshakeORM,
    HospitalORM,
    ReliabilityStatORM,
    ResourceConfirmationORM,
    ResponsivenessStatORM,
    ScenarioRunORM,
    SoftHoldORM,
    build_async_engine,
    build_session_factory,
    session_scope,
)


def _canonical_event_hash(prev_hash: str, row: dict[str, Any]) -> str:
    payload = json.dumps(
        {
            "id": row["id"],
            "sim_ts": row["sim_ts"],
            "wall_ts": row["wall_ts"],
            "type": row["type"],
            "cause_id": row["cause_id"],
            "actor_role": row["actor_role"],
            "case_id": row["case_id"],
            "payload_json": row["payload_json"],
            "provenance": row["provenance"],
        },
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=True,
    )
    return hashlib.sha256(f"{prev_hash}{payload}".encode()).hexdigest()


async def seed_database(database_url: str | None = None, reset: bool = True) -> dict[str, int]:
    """Populate SQLite/Postgres schema with deterministic initial Mumbai demo snapshot."""
    settings = get_settings()
    city = load_city_pack(settings.city)
    hospitals = load_osm_hospitals_snapshot(settings.data_dir)
    _ = load_bmc_hospitals_csv(settings.data_dir)
    _ = load_flood_spots_geojson(settings.data_dir)

    engine = build_async_engine(database_url)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    factory = build_session_factory(engine)
    async with session_scope(factory) as session:
        if reset:
            for model in [
                EventORM,
                DisclosureRecordORM,
                ConsentORM,
                SoftHoldORM,
                HandshakeORM,
                ResourceConfirmationORM,
                ClaimORM,
                AmbulanceORM,
                CaseORM,
                ReliabilityStatORM,
                ResponsivenessStatORM,
                ScenarioRunORM,
                HospitalORM,
            ]:
                await session.execute(delete(model))

        claims_count = 0
        conf_count = 0
        for h in hospitals:
            session.add(
                HospitalORM(
                    id=h["id"],
                    name=h["name"],
                    short_label=h["shortLabel"],
                    area=h["area"],
                    zone=h.get("zone", "Central"),
                    ward=h.get("ward", "Unknown"),
                    lat=float(h["lat"]),
                    lng=float(h["lng"]),
                    type=h["type"],
                    is_illustrative_scenario=bool(h.get("isIllustrativeScenario", False)),
                    capabilities_json=h["capabilities"],
                    capacity_json=h["capacity"],
                    confirmed_use_json=h["confirmedUse"],
                    feed_status=h["feedStatus"],
                    persona=h.get("persona", "reliable"),
                    door_to_treatment_min=float(h["doorToTreatmentMin"]),
                    detour_penalty_min=float(h["detourPenaltyMin"]),
                    base_eta_json=(
                        {
                            "range": h["baseEtaMinRange"],
                            "mid": h["baseEtaMidMin"],
                        }
                        if "baseEtaMinRange" in h
                        else None
                    ),
                    provenance=h.get("geoProvenance", "simulated"),
                )
            )

        await session.flush()

        for h in hospitals:
            stats = h.get("reliabilityStats", {"confirmed": 0, "contradicted": 0})
            c_n = int(stats["confirmed"])
            x_n = int(stats["contradicted"])
            total_n = c_n + x_n
            r_curr = max(0.30, min(0.98, (c_n + 0.85 * 5) / (total_n + 5))) if total_n > 0 else 0.75
            session.add(
                ReliabilityStatORM(
                    id=f"rel-{h['id']}-hospitalReply",
                    hospital_id=h["id"],
                    source="hospitalReply",
                    confirmed_n=c_n,
                    contradicted_n=x_n,
                    r_current=round(r_curr, 4),
                )
            )
            session.add(
                ResponsivenessStatORM(
                    hospital_id=h["id"],
                    replied_in_time_n=1 if h.get("responsiveness") == "accepted" else 0,
                    total_n=1 if h.get("responsiveness") == "accepted" else 0,
                    median_reply_s=28.0 if h.get("responsiveness") == "accepted" else 0.0,
                )
            )

            for cl in h.get("claims", []):
                claims_count += 1
                session.add(
                    ClaimORM(
                        id=cl["id"],
                        hospital_id=h["id"],
                        resource=cl["resource"],
                        available=bool(cl["available"]),
                        value=float(cl["value"]),
                        source=cl["source"],
                        observed_at_sim=float(cl["timestampMin"]),
                        reliability=float(cl["reliability"]),
                        tau_minutes=float(cl["tauMinutes"]),
                        p_prior=float(cl["pPrior"]),
                        status="CONFIRMED",
                        provenance="simulated",
                    )
                )
                if cl["source"] == "hospitalReply" and cl["available"]:
                    conf_count += 1
                    session.add(
                        ResourceConfirmationORM(
                            id=f"rc-{cl['id']}",
                            hospital_id=h["id"],
                            resource=cl["resource"],
                            available=True,
                            state="CONFIRMED",
                            confirmed_by_role="hospital",
                            confirmed_at_sim=float(cl["timestampMin"]),
                            expires_at_sim=float(cl["timestampMin"]) + 30.0,
                            provenance="simulated",
                        )
                    )

        cardiac_pb = dict(city.capability_matrix["cardiac"].default_playbook)
        stroke_pb = dict(city.capability_matrix["stroke"].default_playbook)
        trauma_pb = dict(city.capability_matrix["trauma"].default_playbook)

        seeded_cases = [
            CaseORM(
                id="case-demo-01",
                token_id="demo-01",
                condition="cardiac",
                age_band="55-64 yrs",
                severity="critical",
                location_name="Ghatkopar East (LBS / Pant Nagar)",
                lat=19.086,
                lng=72.9082,
                state="AWAITING_REPLY",
                primary_hospital_id="hosp-b",
                backup_hospital_id="hosp-c",
                baseline_nearest_id="hosp-a",
                disclosure_tier=1,
                green_corridor_status="none",
                playbook_json=cardiac_pb,
                pnr_json={
                    "junctionName": "Dadar TT Flyover",
                    "timeRemainingMin": 8.0,
                    "marginMin": 8.6,
                    "triggered": False,
                },
                created_at_sim=98.0,
                is_golden=True,
                provenance="simulated",
            ),
            CaseORM(
                id="case-stroke-02",
                token_id="trk-02",
                condition="stroke",
                age_band="65-74 yrs",
                severity="critical",
                location_name="Andheri West (SV Road)",
                lat=19.1197,
                lng=72.8465,
                state="EN_ROUTE",
                primary_hospital_id="hosp-lilavati",
                backup_hospital_id="hosp-kem",
                baseline_nearest_id="hosp-lilavati",
                disclosure_tier=2,
                green_corridor_status="requested",
                playbook_json=stroke_pb,
                pnr_json={
                    "junctionName": "Milan Subway Junction",
                    "timeRemainingMin": 6.0,
                    "marginMin": 6.4,
                    "triggered": False,
                },
                created_at_sim=94.0,
                is_golden=False,
                provenance="simulated",
            ),
            CaseORM(
                id="case-trauma-03",
                token_id="trk-03",
                condition="trauma",
                age_band="25-34 yrs",
                severity="urgent",
                location_name="Bhandup / Mulund Link",
                lat=19.142,
                lng=72.937,
                state="EN_ROUTE",
                primary_hospital_id="hosp-fortis",
                backup_hospital_id="hosp-c",
                baseline_nearest_id="hosp-fortis",
                disclosure_tier=1,
                green_corridor_status="none",
                playbook_json=trauma_pb,
                pnr_json={
                    "junctionName": "Mulund Check Naka",
                    "timeRemainingMin": 5.0,
                    "marginMin": 5.2,
                    "triggered": False,
                },
                created_at_sim=96.0,
                is_golden=False,
                provenance="simulated",
            ),
        ]
        session.add_all(seeded_cases)
        await session.flush()

        session.add_all(
            [
                HandshakeORM(
                    id="hs-demo-01-b",
                    case_id="case-demo-01",
                    hospital_id="hosp-b",
                    state="PENDING",
                    asked_at_sim=99.0,
                    timeout_at_sim=104.0,
                ),
                HandshakeORM(
                    id="hs-demo-01-c",
                    case_id="case-demo-01",
                    hospital_id="hosp-c",
                    state="PENDING",
                    asked_at_sim=99.0,
                    timeout_at_sim=104.0,
                ),
                HandshakeORM(
                    id="hs-stroke-02-lil",
                    case_id="case-stroke-02",
                    hospital_id="hosp-lilavati",
                    state="ACCEPTED",
                    asked_at_sim=94.0,
                    replied_at_sim=94.5,
                    timeout_at_sim=99.0,
                ),
            ]
        )

        ambulances = [
            AmbulanceORM(
                id="amb-108-01",
                callsign="MH-01-108-A1",
                operator="MEMS108",
                lat=19.078,
                lng=72.899,
                bearing=225.0,
                speed_kmh=21.0,
                status="en_route",
                case_id="case-demo-01",
                route_key="ghatkopar->hosp-b",
                progress=0.14,
                connectivity="online",
                last_seen_sim=100.0,
                extrapolated=False,
                provenance="simulated",
            ),
            AmbulanceORM(
                id="amb-pvt-02",
                callsign="PVT-CARD-07",
                operator="private",
                lat=19.103,
                lng=72.8438,
                bearing=185.0,
                speed_kmh=24.0,
                status="en_route",
                case_id="case-stroke-02",
                route_key="andheri->hosp-lilavati",
                progress=0.35,
                connectivity="online",
                last_seen_sim=100.0,
                extrapolated=False,
                provenance="simulated",
            ),
            AmbulanceORM(
                id="amb-ngo-03",
                callsign="NGO-TRM-12",
                operator="NGO",
                lat=19.1495,
                lng=72.9395,
                bearing=20.0,
                speed_kmh=27.0,
                status="en_route",
                case_id="case-trauma-03",
                route_key="mulund->hosp-fortis",
                progress=0.45,
                connectivity="online",
                last_seen_sim=100.0,
                extrapolated=False,
                provenance="simulated",
            ),
            AmbulanceORM(
                id="amb-108-04",
                callsign="MH-01-108-D4",
                operator="MEMS108",
                lat=19.021,
                lng=72.8398,
                bearing=160.0,
                speed_kmh=0.0,
                status="idle",
                case_id=None,
                route_key="dadar->hosp-kem",
                progress=0.0,
                connectivity="online",
                last_seen_sim=100.0,
                extrapolated=False,
                provenance="simulated",
            ),
            AmbulanceORM(
                id="amb-108-05",
                callsign="MH-01-108-S5",
                operator="MEMS108",
                lat=19.048,
                lng=72.868,
                bearing=140.0,
                speed_kmh=0.0,
                status="idle",
                case_id=None,
                route_key="ghatkopar->hosp-c",
                progress=0.0,
                connectivity="online",
                last_seen_sim=100.0,
                extrapolated=False,
                provenance="simulated",
            ),
            AmbulanceORM(
                id="amb-ngo-06",
                callsign="NGO-CARE-19",
                operator="NGO",
                lat=19.0764,
                lng=72.891,
                bearing=250.0,
                speed_kmh=0.0,
                status="idle",
                case_id=None,
                route_key="ghatkopar->hosp-a",
                progress=0.0,
                connectivity="online",
                last_seen_sim=100.0,
                extrapolated=False,
                provenance="simulated",
            ),
        ]
        session.add_all(ambulances)

        session.add_all(
            [
                SoftHoldORM(
                    id="hold-case-demo-01-hosp-b-cathLab",
                    case_id="case-demo-01",
                    ambulance_id="amb-108-01",
                    hospital_id="hosp-b",
                    resource="cathLab",
                    status="active",
                    created_at_sim=100.0,
                    expires_at_sim=110.0,
                ),
                SoftHoldORM(
                    id="hold-case-demo-01-hosp-c-cathLab",
                    case_id="case-demo-01",
                    ambulance_id="amb-108-01",
                    hospital_id="hosp-c",
                    resource="cathLab",
                    status="active",
                    created_at_sim=100.0,
                    expires_at_sim=110.0,
                ),
                SoftHoldORM(
                    id="hold-case-stroke-02-hosp-lilavati-ct",
                    case_id="case-stroke-02",
                    ambulance_id="amb-pvt-02",
                    hospital_id="hosp-lilavati",
                    resource="ct",
                    status="active",
                    created_at_sim=95.0,
                    expires_at_sim=105.0,
                ),
            ]
        )

        session.add_all(
            [
                ConsentORM(
                    id="con-demo-01",
                    case_id="case-demo-01",
                    purpose="emergency_dispatch_coordination",
                    basis="synthetic_prototype",
                    granted_at_sim=98.0,
                    expires_at_sim=98.0 + 1440.0,
                ),
                DisclosureRecordORM(
                    id="disc-demo-01-t1",
                    case_id="case-demo-01",
                    field="condition,ageBand",
                    tier=1,
                    disclosed_to_role="hospital",
                    disclosed_at_sim=99.0,
                    reason="Initial ~15m pre-alert disclosure (no PII)",
                ),
            ]
        )

        seed_events_raw = [
            {
                "id": "evt-seed-001",
                "sim_ts": 98.0,
                "wall_ts": "2026-12-12T10:00:00Z",
                "type": "case.created",
                "cause_id": "cause-seed-01",
                "actor_role": "dispatcher",
                "case_id": "case-demo-01",
                "payload_json": json.dumps({"tokenId": "demo-01", "condition": "cardiac"}),
                "provenance": "simulated",
            },
            {
                "id": "evt-seed-002",
                "sim_ts": 99.0,
                "wall_ts": "2026-12-12T10:00:01Z",
                "type": "case.ranked",
                "cause_id": "cause-seed-01",
                "actor_role": "admin",
                "case_id": "case-demo-01",
                "payload_json": json.dumps({"primary": "hosp-b", "expectedTimeMin": 42.2}),
                "provenance": "derived",
            },
            {
                "id": "evt-seed-003",
                "sim_ts": 100.0,
                "wall_ts": "2026-12-12T10:00:02Z",
                "type": "hold.placed",
                "cause_id": "cause-seed-01",
                "actor_role": "admin",
                "case_id": "case-demo-01",
                "payload_json": json.dumps({"primaryHold": "hosp-b", "backupHold": "hosp-c"}),
                "provenance": "simulated",
            },
        ]
        prev_hash = "0" * 64
        for row in seed_events_raw:
            ev_hash = _canonical_event_hash(prev_hash, row)
            session.add(EventORM(**row, prev_hash=prev_hash, hash=ev_hash))
            prev_hash = ev_hash

        session.add(
            ScenarioRunORM(
                id="run-seed-ghatkopar",
                scenario_id="ghatkopar-golden",
                seed=settings.seed,
                params_hash="baseline",
                started_at_wall="2026-12-12T10:00:00Z",
                final_chain_hash=prev_hash,
            )
        )

    await engine.dispose()
    return {
        "hospitals": len(hospitals),
        "claims": claims_count,
        "resource_confirmations": conf_count,
        "cases": len(seeded_cases),
        "ambulances": len(ambulances),
        "events": len(seed_events_raw),
    }


def main() -> None:
    counts = asyncio.run(seed_database())
    print(f"Seeded backend/data/aura.db: {counts}")


if __name__ == "__main__":
    main()
