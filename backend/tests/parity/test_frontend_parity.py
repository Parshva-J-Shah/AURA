from __future__ import annotations

from scripts.check_frontend_parity import check_parity, ensure_parity_fixture


def test_50_case_frontend_python_parity_within_tolerance() -> None:
    cases = ensure_parity_fixture()
    assert len(cases) == 50
    report = check_parity(tolerance_min=0.1)
    assert report["algorithmic_parity_ok"] is True
    assert report["max_algorithmic_delta_min"] <= 0.1
    assert report["max_canonical_delta_min"] <= 0.25
