"""Tests for Fix #1: cross-recommendation shared capacity ledger and batch validation."""

from __future__ import annotations

from datetime import date, timedelta
from pathlib import Path

import pytest

from pharmacy_ai.agents import (
    DecisionResult,
    DecisionStatus,
    ValidationStatus,
    validate_decisions_batch,
)
from pharmacy_ai.algorithms import (
    calculate_all_demand_metrics,
    calculate_all_surplus_deficit,
    optimize_transfers_for_medicine,
)
from pharmacy_ai.config import load_policy_config
from pharmacy_ai.contracts import (
    CalculationSummary,
    CalculationTrace,
    ProposedSource,
    RecommendationContract,
    RecommendationType,
)
from pharmacy_ai.data_access import CsvDataRepository
from pharmacy_ai.synthetic import generate_synthetic_dataset

AS_OF = date(2026, 12, 1)


def test_med_g1_no_double_allocation_across_targets(tmp_path: Path) -> None:
    data_dir, _ = generate_synthetic_dataset(tmp_path / "data", tmp_path / "eval", as_of=AS_OF, seed=42)
    repo = CsvDataRepository(data_dir)
    cfg = load_policy_config()

    n2 = calculate_all_demand_metrics(repo, cfg, AS_OF)
    n3 = calculate_all_surplus_deficit(n2, repo, cfg, AS_OF)

    g1_n3 = [r for r in n3 if r.medicine_id == "MED-G1"]
    g1_n2_by_branch = {r.branch_id: r for r in n2 if r.medicine_id == "MED-G1"}
    recs = optimize_transfers_for_medicine(g1_n3, g1_n3, repo, cfg, AS_OF, demand_by_branch=g1_n2_by_branch)

    assert set(recs.keys()) == {"BR-1", "BR-3"}
    assert [(s.batch_id, s.quantity) for s in recs["BR-1"].proposed_sources] == [
        ("B-G1-OLD", 10.0),
        ("B-G1-NEW", 14.0),
    ]
    assert [(s.batch_id, s.quantity) for s in recs["BR-3"].proposed_sources] == [
        ("B-G1-NEW", 7.0),
    ]

    total_old = sum(s.quantity for r in recs.values() for s in r.proposed_sources if s.batch_id == "B-G1-OLD")
    total_new = sum(s.quantity for r in recs.values() for s in r.proposed_sources if s.batch_id == "B-G1-NEW")
    assert total_old == pytest.approx(10.0)
    assert total_new == pytest.approx(21.0)
    assert total_old + total_new == pytest.approx(31.0)


def test_competing_targets_respect_remaining_source_surplus(tmp_path: Path) -> None:
    data_dir, _ = generate_synthetic_dataset(tmp_path / "data", tmp_path / "eval", as_of=AS_OF, seed=42)
    repo = CsvDataRepository(data_dir)
    cfg = load_policy_config()

    n2 = calculate_all_demand_metrics(repo, cfg, AS_OF)
    n3 = calculate_all_surplus_deficit(n2, repo, cfg, AS_OF)

    # MED-G1 BR-2 has surplus=36. Inflate BR-3 deficit to 20 -> total demand 24 + 20 = 44 > 36
    g1_n3 = []
    for r in n3:
        if r.medicine_id != "MED-G1":
            continue
        if r.branch_id == "BR-3":
            g1_n3.append(r.model_copy(update={"deficit": 20.0}))
        else:
            g1_n3.append(r)

    g1_n2_by_branch = {r.branch_id: r for r in n2 if r.medicine_id == "MED-G1"}
    recs = optimize_transfers_for_medicine(g1_n3, g1_n3, repo, cfg, AS_OF, demand_by_branch=g1_n2_by_branch)

    br1_alloc = sum(s.quantity for s in recs["BR-1"].proposed_sources)
    br3_alloc = sum(s.quantity for s in recs["BR-3"].proposed_sources)
    assert br1_alloc == pytest.approx(24.0)
    assert br3_alloc == pytest.approx(12.0)
    assert recs["BR-3"].uncovered_quantity == pytest.approx(8.0)


def test_agent3_batch_validation_blocks_cross_rec_overallocation(tmp_path: Path) -> None:
    data_dir, _ = generate_synthetic_dataset(tmp_path / "data", tmp_path / "eval", as_of=AS_OF, seed=42)
    repo = CsvDataRepository(data_dir)
    cfg = load_policy_config()

    n2 = calculate_all_demand_metrics(repo, cfg, AS_OF)
    n3 = calculate_all_surplus_deficit(n2, repo, cfg, AS_OF)
    n3_by_key = {(r.branch_id, r.medicine_id): r for r in n3}

    snap = n3_by_key[("BR-1", "MED-G1")].snapshot_at
    ver = cfg.algorithm_version
    trace = CalculationTrace(inputs={}, steps=["test"], assumptions=["test"])

    # Both decisions individually claim B-G1-OLD (unreserved=10): 10 + 7 = 17 > 10
    rec1 = RecommendationContract(
        recommendation_id="REC-BR-1-MED-G1",
        branch_id="BR-1",
        medicine_id="MED-G1",
        type=RecommendationType.TRANSFER,
        requested_quantity=10.0,
        proposed_sources=[ProposedSource(branch_id="BR-2", batch_id="B-G1-OLD", quantity=10.0)],
        uncovered_quantity=0.0,
        calculation=CalculationSummary(average_daily_demand=2.0, days_of_cover=2.0, target_stock=28.0),
        snapshot_at=snap,
        algorithm_version=ver,
        calculation_trace=trace,
        reason="Test 1",
    )
    rec2 = RecommendationContract(
        recommendation_id="REC-BR-3-MED-G1",
        branch_id="BR-3",
        medicine_id="MED-G1",
        type=RecommendationType.TRANSFER,
        requested_quantity=7.0,
        proposed_sources=[ProposedSource(branch_id="BR-2", batch_id="B-G1-OLD", quantity=7.0)],
        uncovered_quantity=0.0,
        calculation=CalculationSummary(average_daily_demand=1.0, days_of_cover=7.0, target_stock=14.0),
        snapshot_at=snap,
        algorithm_version=ver,
        calculation_trace=trace,
        reason="Test 2",
    )
    dec1 = DecisionResult(
        decision_id="DEC-1", branch_id="BR-1", medicine_id="MED-G1",
        status=DecisionStatus.TRANSFER, recommendation=rec1,
        snapshot_at=snap, algorithm_version=ver, requires_manual_review=False,
        calculation_trace=trace, reason="Test 1",
    )
    dec2 = DecisionResult(
        decision_id="DEC-2", branch_id="BR-3", medicine_id="MED-G1",
        status=DecisionStatus.TRANSFER, recommendation=rec2,
        snapshot_at=snap, algorithm_version=ver, requires_manual_review=False,
        calculation_trace=trace, reason="Test 2",
    )

    vals = validate_decisions_batch([dec1, dec2], n3_by_key, repo, cfg, AS_OF)
    assert vals[0].status == ValidationStatus.VALIDATED
    assert vals[1].status == ValidationStatus.BLOCKED
    assert "CROSS_REC_BATCH_EXCEEDED" in vals[1].violations
