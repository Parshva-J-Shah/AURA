from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request

from app.deps import get_container
from app.models.schemas import EngineAssumptionsModel, Provenance

router = APIRouter(prefix="/v1/trust", tags=["trust"])


@router.get("/provenance", summary="Full Real vs Simulated provenance matrix")
async def get_provenance_matrix(request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "provenance": Provenance.DERIVED.value,
        "global_notice": (
            "Hospital capability/availability data in this prototype is simulated to a "
            "documented schema. Not live hospital data."
        ),
        "matrix": [
            {
                "dataset": "Mumbai Road Network & Hospital Locations (Map Pins)",
                "source": "OpenStreetMap Overpass snapshot",
                "provenance": Provenance.REAL.value,
            },
            {
                "dataset": "Hospital & Ward Reference Metadata",
                "source": "BMC / MCGM Open Data CSV snapshot",
                "provenance": Provenance.REAL.value,
            },
            {
                "dataset": "Flood-Prone Waterlogging Spots",
                "source": "BMC chronic waterlogging list (approximate coordinates)",
                "provenance": Provenance.REAL.value,
                "penalty_weights_provenance": Provenance.ASSUMPTION.value,
            },
            {
                "dataset": "Hourly Traffic Congestion Multipliers",
                "source": "TomTom Mumbai-calibrated assumption curve",
                "provenance": Provenance.ASSUMPTION.value,
            },
            {
                "dataset": "Bed / Specialist / Equipment Readiness & Replies",
                "source": "Simulated schema feed & responder personas",
                "provenance": Provenance.SIMULATED.value,
            },
            {
                "dataset": "Ambulance GPS Positions & Benchmark Outcomes",
                "source": "Simulated movement & Monte Carlo seeded runner",
                "provenance": Provenance.SIMULATED.value,
            },
        ],
        "deliberately_excluded": [
            "Real Hospital Information System (HIS) integration (published schema + stub only)",
            "Deep-learning bed forecasting (no real training data; uses transparent decay rule)",
            "Predictive ambulance staging (future work)",
            "Production identity management (demo HS256 tokens only)",
        ],
    }


@router.get("/assumptions", summary="Get tunable simulator assumptions")
async def get_assumptions(request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "provenance": Provenance.ASSUMPTION.value,
        "note": "Assumption parameters, tunable in simulator.",
        "assumptions": w.assumptions.model_dump(mode="json", by_alias=False),
    }


@router.put("/assumptions", summary="Update tunable simulator assumptions")
async def update_assumptions(body: EngineAssumptionsModel, request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    w.assumptions = body
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "provenance": Provenance.ASSUMPTION.value,
        "assumptions": w.assumptions.model_dump(mode="json", by_alias=False),
    }


@router.get("/privacy", summary="DPDP-aligned privacy-by-design architecture & retention rules")
async def get_privacy_policy(request: Request) -> dict[str, Any]:
    container = get_container(request)
    w = container.world
    return {
        "request_id": getattr(request.state, "request_id", None),
        "sim_ts": w.clock.now_min(),
        "provenance": Provenance.DERIVED.value,
        "alignment_statement": (
            "Designed to align with principles of India's Digital Personal Data Protection Act, "
            "2023 (data minimization, purpose limitation, pseudonymisation, retention expiry). "
            "All patient data in this prototype is synthetic."
        ),
        "tiers": [
            {"tier": 0, "trigger": "Family link", "fields": ["destination_hospital", "eta"]},
            {"tier": 1, "trigger": "~15 min out", "fields": ["condition_class", "age_band"]},
            {"tier": 2, "trigger": "~5 min out", "fields": ["vitals_summary", "playbook"]},
            {"tier": 3, "trigger": "At door", "fields": ["arrival_bay_handover_token"]},
        ],
        "retention_hours": container.settings.retention_hours,
        "no_pii_stored": ["patient_name", "phone_number", "email", "aadhaar"],
    }
