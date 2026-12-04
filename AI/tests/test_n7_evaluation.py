from __future__ import annotations

import json
from datetime import datetime, timezone

import pytest

from pharmacy_ai.agents import ValidationStatus
from pharmacy_ai.config import load_policy_config
from pharmacy_ai.evaluation import (
    GroundTruthDemand,
    build_evaluation_report,
    constraint_pass_metrics,
    demand_error_metrics,
)
from pharmacy_ai.pipeline import run_inventory_pipeline

from test_agent2_decision import AS_OF, Repo, b, demand, n3


SNAPSHOT = datetime(2026, 12, 1, 23, 59, 59, tzinfo=timezone.utc)


def test_demand_metrics_are_deterministic_and_calculable():
    result = demand()
    metrics = demand_error_metrics(
        [result], [GroundTruthDemand("T", "M", 2.0)], tolerance=0.25
    )

    assert metrics["demand_mae"].value == pytest.approx(0.0)
    assert metrics["demand_rmse"].value == pytest.approx(0.0)
    assert metrics["demand_within_tolerance_rate"].value == pytest.approx(1.0)
    assert metrics["demand_within_tolerance_rate"].passed is True


def test_report_serializes_and_fails_when_tolerance_is_not_met():
    report = build_evaluation_report(
        [demand()],
        [GroundTruthDemand("T", "M", 3.0)],
        snapshot_at=SNAPSHOT,
        algorithm_version="1.0-test",
        demand_tolerance=0.25,
    )

    assert report.passed is False
    assert "DEMAND_WITHIN_TOLERANCE_RATE" in {failure.code for failure in report.failures}
    first = json.loads(report.to_json())
    second = json.loads(report.to_json())
    assert first == second
    assert first["report_version"] == "1.0"


def test_constraint_metric_accepts_validated_transfer_pipeline():
    repo = Repo([b("S", 10)])
    target = n3("T", 10, 10, 0)
    source = n3("S", 0, 20, 10)
    pipeline = run_inventory_pipeline(
        demand(), target, [source], repo, load_policy_config(), AS_OF
    )

    assert pipeline.validation.status == ValidationStatus.VALIDATED
    metric = constraint_pass_metrics([pipeline])["constraint_pass_rate"]
    assert metric.value == pytest.approx(1.0)
    assert metric.passed is True


def test_missing_ground_truth_is_rejected():
    with pytest.raises(ValueError, match="missing evaluable demand rows"):
        demand_error_metrics([demand()], [])
