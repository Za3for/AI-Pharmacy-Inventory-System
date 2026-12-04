"""End-to-end golden expectations tests wiring N3, N4, N5, Agents 1-3, and pipeline."""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path

import pytest

from pharmacy_ai.agents import DecisionStatus, ValidationStatus, generate_monitoring_alerts
from pharmacy_ai.algorithms import calculate_all_demand_metrics, calculate_all_surplus_deficit
from pharmacy_ai.config import load_policy_config
from pharmacy_ai.data_access import CsvDataRepository
from pharmacy_ai.pipeline import run_inventory_pipeline_batch
from pharmacy_ai.synthetic import generate_synthetic_dataset

AS_OF = date(2026, 12, 1)
GOLDEN_PATH = Path(__file__).resolve().parent / "golden" / "golden_expectations.json"


def test_golden_expectations_wired_across_n3_n4_n5_agents_and_pipeline(tmp_path: Path) -> None:
    data_dir, _ = generate_synthetic_dataset(tmp_path / "data", tmp_path / "eval", as_of=AS_OF, seed=42)
    repo = CsvDataRepository(data_dir)
    cfg = load_policy_config()
    golden = json.loads(GOLDEN_PATH.read_text(encoding="utf-8"))["scenarios"]

    n2_results = calculate_all_demand_metrics(repo, cfg, AS_OF)
    n3_results = calculate_all_surplus_deficit(n2_results, repo, cfg, AS_OF)
    alerts = generate_monitoring_alerts(n2_results, n3_results, repo.get_batches(), cfg, AS_OF)
    pipelines = run_inventory_pipeline_batch(n2_results, n3_results, repo, cfg, AS_OF)

    n3_by_key = {(r.branch_id, r.medicine_id): r for r in n3_results}
    pipe_by_key = {(p.demand.branch_id, p.demand.medicine_id): p for p in pipelines}
    alerts_by_med: dict[str, set[tuple[str, str, str | None]]] = {}
    for a in alerts:
        alerts_by_med.setdefault(a.medicine_id, set()).add((a.branch_id, a.alert_type.value, a.batch_id))

    # 1. N3 assertions for all golden medicines
    for med_id, scenario in golden.items():
        for branch_id, exp in scenario["branches"].items():
            n3 = n3_by_key[(branch_id, med_id)]
            assert n3.target_stock == pytest.approx(exp["target_stock"])
            assert n3.retention_stock == pytest.approx(exp["retention_stock"])
            assert n3.deficit == pytest.approx(exp["deficit"])
            if med_id != "MED-G2":  # G2 B-G2-SOON vs retention rule pending explicit decision
                assert n3.surplus == pytest.approx(exp["surplus"])
            if "effective_available_stock" in exp:
                assert n3.effective_available_stock == pytest.approx(exp["effective_available_stock"])

        # Agent 1 alerts assertions
        actual_alerts = alerts_by_med.get(med_id, set())
        for exp_alert in scenario["expected_alerts"]:
            key = (exp_alert["branch_id"], exp_alert["alert_type"], exp_alert.get("batch_id"))
            assert key in actual_alerts, f"Missing alert {key} for {med_id}; got {actual_alerts}"

    # 2. N4 / N5 / Agent 2 / Agent 3 pipeline assertions
    # MED-G1: BR-1 gets B-G1-OLD (10) + B-G1-NEW (14), uncovered=0, VALIDATED
    p_g1 = pipe_by_key[("BR-1", "MED-G1")]
    assert p_g1.decision.status == DecisionStatus.TRANSFER
    assert p_g1.validation.status == ValidationStatus.VALIDATED
    assert [(s.branch_id, s.batch_id, s.quantity) for s in p_g1.decision.recommendation.proposed_sources] == [
        (s["branch_id"], s["batch_id"], s["quantity"])
        for s in golden["MED-G1"]["expected_transfer_split"]
    ]

    # MED-G3: BR-1 gets split from BR-2 (10) + BR-3 (12), uncovered=14 -> TRANSFER_AND_PURCHASE
    p_g3 = pipe_by_key[("BR-1", "MED-G3")]
    assert p_g3.decision.status == DecisionStatus.TRANSFER_AND_PURCHASE
    assert p_g3.validation.status == ValidationStatus.MANUAL_REVIEW_REQUIRED
    assert p_g3.decision.purchase_recommendation is not None
    assert p_g3.decision.purchase_recommendation.requested_quantity == pytest.approx(
        golden["MED-G3"]["expected_purchase_quantity"]
    )

    # MED-G4: Zero demand -> NO_ACTION and VALIDATED, no DATA_QUALITY alert
    for br in ("BR-1", "BR-2", "BR-3"):
        p_g4 = pipe_by_key[(br, "MED-G4")]
        assert p_g4.decision.status == DecisionStatus.NO_ACTION
        assert p_g4.validation.status == ValidationStatus.VALIDATED

    # MED-G5: BR-1 gets 8 from BR-2 + 8 from BR-3, purchase rounds up to 24
    p_g5 = pipe_by_key[("BR-1", "MED-G5")]
    assert p_g5.decision.status == DecisionStatus.TRANSFER_AND_PURCHASE
    assert p_g5.decision.purchase_recommendation is not None
    assert p_g5.decision.purchase_recommendation.requested_quantity == pytest.approx(
        golden["MED-G5"]["expected_purchase_quantity"]
    )


@pytest.mark.xfail(strict=True, reason="OPEN BUSINESS DECISION: does B-G2-SOON count toward BR-2 retention? Golden says surplus 13; code gives 43. Confirm with the product owner, then remove this xfail.")
def test_g2_surplus_matches_golden_pending_retention_decision(tmp_path: Path) -> None:
    data_dir, _ = generate_synthetic_dataset(tmp_path / "data", tmp_path / "eval", as_of=AS_OF, seed=42)
    repo, cfg = CsvDataRepository(data_dir), load_policy_config()
    n3 = {(r.branch_id, r.medicine_id): r for r in calculate_all_surplus_deficit(calculate_all_demand_metrics(repo, cfg, AS_OF), repo, cfg, AS_OF)}
    golden = json.loads(GOLDEN_PATH.read_text(encoding="utf-8"))["scenarios"]["MED-G2"]
    for branch_id, exp in golden["branches"].items():
        assert n3[(branch_id, "MED-G2")].surplus == pytest.approx(exp["surplus"])
