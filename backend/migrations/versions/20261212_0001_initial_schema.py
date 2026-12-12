"""Initial AURA backend schema.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-12 00:01:00
"""
from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0001_initial_schema"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "hospitals",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("short_label", sa.String(80), nullable=False),
        sa.Column("area", sa.String(120), nullable=False),
        sa.Column("zone", sa.String(64), nullable=False),
        sa.Column("ward", sa.String(64), nullable=False),
        sa.Column("lat", sa.Float(), nullable=False),
        sa.Column("lng", sa.Float(), nullable=False),
        sa.Column("type", sa.String(24), nullable=False),
        sa.Column("is_illustrative_scenario", sa.Boolean(), nullable=False),
        sa.Column("capabilities_json", sa.JSON(), nullable=False),
        sa.Column("capacity_json", sa.JSON(), nullable=False),
        sa.Column("confirmed_use_json", sa.JSON(), nullable=False),
        sa.Column("feed_status", sa.String(16), nullable=False),
        sa.Column("persona", sa.String(32), nullable=False),
        sa.Column("door_to_treatment_min", sa.Float(), nullable=False),
        sa.Column("detour_penalty_min", sa.Float(), nullable=False),
        sa.Column("base_eta_json", sa.JSON(), nullable=True),
        sa.Column("provenance", sa.String(24), nullable=False),
    )

    op.create_table(
        "claims",
        sa.Column("id", sa.String(96), primary_key=True),
        sa.Column(
            "hospital_id",
            sa.String(64),
            sa.ForeignKey("hospitals.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("resource", sa.String(32), nullable=False),
        sa.Column("available", sa.Boolean(), nullable=False),
        sa.Column("value", sa.Float(), nullable=False),
        sa.Column("source", sa.String(32), nullable=False),
        sa.Column("observed_at_sim", sa.Float(), nullable=False),
        sa.Column("reliability", sa.Float(), nullable=False),
        sa.Column("tau_minutes", sa.Float(), nullable=False),
        sa.Column("p_prior", sa.Float(), nullable=False),
        sa.Column("status", sa.String(24), nullable=False),
        sa.Column("provenance", sa.String(24), nullable=False),
    )
    op.create_index("ix_claims_hospital_id", "claims", ["hospital_id"])
    op.create_index("ix_claims_resource", "claims", ["resource"])

    op.create_table(
        "resource_confirmations",
        sa.Column("id", sa.String(96), primary_key=True),
        sa.Column(
            "hospital_id",
            sa.String(64),
            sa.ForeignKey("hospitals.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("resource", sa.String(32), nullable=False),
        sa.Column("available", sa.Boolean(), nullable=False),
        sa.Column("state", sa.String(24), nullable=False),
        sa.Column("confirmed_by_role", sa.String(32), nullable=False),
        sa.Column("confirmed_at_sim", sa.Float(), nullable=False),
        sa.Column("expires_at_sim", sa.Float(), nullable=False),
        sa.Column("provenance", sa.String(24), nullable=False),
    )
    op.create_index("ix_resconf_hospital_id", "resource_confirmations", ["hospital_id"])

    op.create_table(
        "cases",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("token_id", sa.String(64), unique=True, nullable=False),
        sa.Column("condition", sa.String(32), nullable=False),
        sa.Column("age_band", sa.String(32), nullable=False),
        sa.Column("severity", sa.String(24), nullable=False),
        sa.Column("location_name", sa.String(160), nullable=False),
        sa.Column("lat", sa.Float(), nullable=False),
        sa.Column("lng", sa.Float(), nullable=False),
        sa.Column("state", sa.String(32), nullable=False),
        sa.Column("primary_hospital_id", sa.String(64), nullable=True),
        sa.Column("backup_hospital_id", sa.String(64), nullable=True),
        sa.Column("baseline_nearest_id", sa.String(64), nullable=True),
        sa.Column("disclosure_tier", sa.Integer(), nullable=False),
        sa.Column("green_corridor_status", sa.String(24), nullable=False),
        sa.Column("playbook_json", sa.JSON(), nullable=False),
        sa.Column("pnr_json", sa.JSON(), nullable=False),
        sa.Column("created_at_sim", sa.Float(), nullable=False),
        sa.Column("closed_at_sim", sa.Float(), nullable=True),
        sa.Column("is_golden", sa.Boolean(), nullable=False),
        sa.Column("provenance", sa.String(24), nullable=False),
    )
    op.create_index("ix_cases_condition", "cases", ["condition"])
    op.create_index("ix_cases_state", "cases", ["state"])

    op.create_table(
        "handshakes",
        sa.Column("id", sa.String(96), primary_key=True),
        sa.Column(
            "case_id",
            sa.String(64),
            sa.ForeignKey("cases.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "hospital_id",
            sa.String(64),
            sa.ForeignKey("hospitals.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("state", sa.String(24), nullable=False),
        sa.Column("reason", sa.String(240), nullable=True),
        sa.Column("asked_at_sim", sa.Float(), nullable=False),
        sa.Column("replied_at_sim", sa.Float(), nullable=True),
        sa.Column("timeout_at_sim", sa.Float(), nullable=False),
    )
    op.create_index("ix_handshakes_case_id", "handshakes", ["case_id"])
    op.create_index("ix_handshakes_hospital_id", "handshakes", ["hospital_id"])

    op.create_table(
        "ambulances",
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("callsign", sa.String(64), nullable=False),
        sa.Column("operator", sa.String(24), nullable=False),
        sa.Column("lat", sa.Float(), nullable=False),
        sa.Column("lng", sa.Float(), nullable=False),
        sa.Column("bearing", sa.Float(), nullable=False),
        sa.Column("speed_kmh", sa.Float(), nullable=False),
        sa.Column("status", sa.String(24), nullable=False),
        sa.Column("case_id", sa.String(64), nullable=True),
        sa.Column("route_key", sa.String(120), nullable=True),
        sa.Column("progress", sa.Float(), nullable=False),
        sa.Column("connectivity", sa.String(24), nullable=False),
        sa.Column("last_seen_sim", sa.Float(), nullable=False),
        sa.Column("extrapolated", sa.Boolean(), nullable=False),
        sa.Column("provenance", sa.String(24), nullable=False),
    )

    op.create_table(
        "soft_holds",
        sa.Column("id", sa.String(96), primary_key=True),
        sa.Column("case_id", sa.String(64), nullable=False),
        sa.Column("ambulance_id", sa.String(64), nullable=False),
        sa.Column(
            "hospital_id",
            sa.String(64),
            sa.ForeignKey("hospitals.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("resource", sa.String(32), nullable=False),
        sa.Column("status", sa.String(24), nullable=False),
        sa.Column("created_at_sim", sa.Float(), nullable=False),
        sa.Column("expires_at_sim", sa.Float(), nullable=False),
        sa.Column("released_reason", sa.String(160), nullable=True),
    )
    op.create_index("ix_soft_holds_case_id", "soft_holds", ["case_id"])
    op.create_index("ix_soft_holds_hospital_id", "soft_holds", ["hospital_id"])
    op.create_index("ix_soft_holds_resource", "soft_holds", ["resource"])
    op.create_index("ix_soft_holds_status", "soft_holds", ["status"])

    op.create_table(
        "events",
        sa.Column("seq", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("id", sa.String(96), unique=True, nullable=False),
        sa.Column("sim_ts", sa.Float(), nullable=False),
        sa.Column("wall_ts", sa.String(64), nullable=False),
        sa.Column("type", sa.String(64), nullable=False),
        sa.Column("cause_id", sa.String(64), nullable=True),
        sa.Column("actor_role", sa.String(32), nullable=False),
        sa.Column("case_id", sa.String(64), nullable=True),
        sa.Column("payload_json", sa.Text(), nullable=False),
        sa.Column("provenance", sa.String(24), nullable=False),
        sa.Column("prev_hash", sa.String(64), nullable=False),
        sa.Column("hash", sa.String(64), nullable=False),
    )
    op.create_index("ix_events_type", "events", ["type"])
    op.create_index("ix_events_cause_id", "events", ["cause_id"])
    op.create_index("ix_events_case_id", "events", ["case_id"])

    op.create_table(
        "disclosure_records",
        sa.Column("id", sa.String(96), primary_key=True),
        sa.Column("case_id", sa.String(64), nullable=False),
        sa.Column("field", sa.String(64), nullable=False),
        sa.Column("tier", sa.Integer(), nullable=False),
        sa.Column("disclosed_to_role", sa.String(32), nullable=False),
        sa.Column("disclosed_at_sim", sa.Float(), nullable=False),
        sa.Column("reason", sa.String(160), nullable=False),
    )
    op.create_index("ix_disclosure_case_id", "disclosure_records", ["case_id"])

    op.create_table(
        "consents",
        sa.Column("id", sa.String(96), primary_key=True),
        sa.Column("case_id", sa.String(64), nullable=False),
        sa.Column("purpose", sa.String(160), nullable=False),
        sa.Column("basis", sa.String(64), nullable=False),
        sa.Column("granted_at_sim", sa.Float(), nullable=False),
        sa.Column("expires_at_sim", sa.Float(), nullable=False),
        sa.Column("purged_at_sim", sa.Float(), nullable=True),
    )
    op.create_index("ix_consents_case_id", "consents", ["case_id"])

    op.create_table(
        "reliability_stats",
        sa.Column("id", sa.String(96), primary_key=True),
        sa.Column("hospital_id", sa.String(64), nullable=False),
        sa.Column("source", sa.String(32), nullable=False),
        sa.Column("confirmed_n", sa.Integer(), nullable=False),
        sa.Column("contradicted_n", sa.Integer(), nullable=False),
        sa.Column("r_current", sa.Float(), nullable=False),
    )
    op.create_index("ix_rel_stats_hospital_id", "reliability_stats", ["hospital_id"])

    op.create_table(
        "responsiveness_stats",
        sa.Column("hospital_id", sa.String(64), primary_key=True),
        sa.Column("replied_in_time_n", sa.Integer(), nullable=False),
        sa.Column("total_n", sa.Integer(), nullable=False),
        sa.Column("median_reply_s", sa.Float(), nullable=False),
    )

    op.create_table(
        "scenario_runs",
        sa.Column("id", sa.String(96), primary_key=True),
        sa.Column("scenario_id", sa.String(64), nullable=False),
        sa.Column("seed", sa.Integer(), nullable=False),
        sa.Column("params_hash", sa.String(64), nullable=False),
        sa.Column("started_at_wall", sa.String(64), nullable=False),
        sa.Column("final_chain_hash", sa.String(64), nullable=False),
    )

    op.create_table(
        "benchmark_cache",
        sa.Column("cache_key", sa.String(64), primary_key=True),
        sa.Column("result_json", sa.Text(), nullable=False),
        sa.Column("created_at_wall", sa.String(64), nullable=False),
    )

    op.create_table(
        "idempotency_keys",
        sa.Column("key", sa.String(128), primary_key=True),
        sa.Column("endpoint", sa.String(120), nullable=False),
        sa.Column("request_hash", sa.String(64), nullable=False),
        sa.Column("status_code", sa.Integer(), nullable=False),
        sa.Column("response_json", sa.Text(), nullable=False),
        sa.Column("created_at_wall", sa.String(64), nullable=False),
    )


def downgrade() -> None:
    for table in [
        "idempotency_keys",
        "benchmark_cache",
        "scenario_runs",
        "responsiveness_stats",
        "reliability_stats",
        "consents",
        "disclosure_records",
        "events",
        "soft_holds",
        "ambulances",
        "handshakes",
        "cases",
        "resource_confirmations",
        "claims",
        "hospitals",
    ]:
        op.drop_table(table)
