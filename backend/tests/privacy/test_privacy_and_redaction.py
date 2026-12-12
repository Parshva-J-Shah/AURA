from __future__ import annotations

from pathlib import Path

import httpx
import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from app.config import get_settings
from app.main import create_app
from app.models.schemas import CaseState
from app.privacy.redaction import MEDICAL_FIELDS, redact_payload_for_role
from app.privacy.retention import run_retention_janitor
from app.privacy.scrubber import sanitize_log_record
from scripts.seed import seed_database


@given(
    role=st.sampled_from(["family", "hospital", "crew", "dispatcher", "judge"]),
    patient_name=st.text(min_size=1, max_size=20),
    phone=st.from_regex(r"\+91[6-9]\d{9}", fullmatch=True),
)
@settings(max_examples=40)
def test_role_redactor_fuzzing_never_leaks_pii_or_family_medical(
    role: str, patient_name: str, phone: str
) -> None:
    sample = {
        "token_id": "demo-01",
        "patient_name": patient_name,
        "phone": phone,
        "condition": "cardiac",
        "severity": "critical",
        "ageBand": "55-64 yrs",
        "playbook": {"ecgFinding": "STEMI"},
        "destination": {"hospital_name": "Hospital B"},
        "eta_mid_min": 26.0,
    }
    redacted = redact_payload_for_role(sample, role=role, disclosure_tier=1)
    assert "patient_name" not in redacted
    assert "phone" not in redacted
    if role == "family":
        for med_key in MEDICAL_FIELDS:
            assert med_key not in redacted
        assert "destination" in redacted
        assert "eta_mid_min" in redacted
    if role == "hospital":
        # Tier 1 must withhold tier-2 playbook vitals
        assert "playbook" not in redacted


def test_log_scrubber_strips_phone_and_jwt() -> None:
    msg, extra = sanitize_log_record(
        "Dispatch call +919820112233 with header Bearer eyJhbGciOiJIUzI1NiJ9.abc.def",
        {"patient_name": "Test Person", "mobile": "9876543210", "safe": "ok"},
    )
    assert "9820112233" not in msg
    assert "eyJhbGci" not in msg
    assert extra["patient_name"] == "[REDACTED]"
    assert extra["mobile"] == "[REDACTED]"
    assert extra["safe"] == "ok"


@pytest.mark.asyncio
async def test_family_endpoint_and_retention_expiry(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_path = tmp_path / "phase9_privacy.db"
    db_url = f"sqlite+aiosqlite:///{db_path.as_posix()}"
    await seed_database(database_url=db_url, reset=True)
    monkeypatch.setenv("AURA_DATABASE_URL", db_url)
    get_settings.cache_clear()

    app = create_app()
    async with app.router.lifespan_context(app):
        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            auth = (
                await client.post(
                    "/v1/auth/demo-login",
                    json={"role": "family", "actor_id": "fam-1", "case_id": "case-demo-01"},
                )
            ).json()
            fam_jwt = auth["family_track_token"]

            for endpoint in ["/v1/track/demo-01", f"/v1/track/{fam_jwt}"]:
                res = await client.get(endpoint)
                assert res.status_code == 200
                body = res.json()
                assert "destination" in body
                assert "eta_mid_min" in body
                for banned in ("condition", "severity", "playbook", "patient_name", "phone"):
                    assert banned not in body

            prov = (await client.get("/v1/trust/provenance")).json()
            assert len(prov["matrix"]) >= 6
            assert "Not live hospital data" in prov["global_notice"]

            priv = (await client.get("/v1/trust/privacy")).json()
            assert (
                "DPDP" in priv["alignment_statement"]
                or "Digital Personal Data Protection" in priv["alignment_statement"]
            )

            container = app.state.container
            demo_case = container.world.cases["case-demo-01"]
            demo_case.state = CaseState.CLOSED
            demo_case.closed_at_min = 100.0
            container.world.clock.set_time(100.0 + 25 * 60.0)
            purged = await run_retention_janitor(container.world, retention_hours=24)
            assert "case-demo-01" in purged
            assert demo_case.playbook == {}
    get_settings.cache_clear()
