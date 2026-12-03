from __future__ import annotations

import json
from datetime import date
from pathlib import Path

from pharmacy_ai.evaluation import run_full_synthetic_evaluation


AS_OF = date(2026, 12, 1)


def test_full_runner_evaluates_all_45_pairs_and_is_deterministic(tmp_path: Path):
    report_1 = run_full_synthetic_evaluation(
        tmp_path / "data-1", tmp_path / "eval-1", as_of=AS_OF, seed=42
    )
    report_2 = run_full_synthetic_evaluation(
        tmp_path / "data-2", tmp_path / "eval-2", as_of=AS_OF, seed=42
    )

    assert report_1.sample_count == 45
    assert report_1.summary_counts["pipeline_case_count"] == 45
    assert sum(
        report_1.summary_counts[key]
        for key in (
            "decision_no_action_count",
            "decision_transfer_count",
            "decision_purchase_count",
            "decision_transfer_and_purchase_count",
            "decision_manual_review_count",
        )
    ) == 45
    assert sum(
        report_1.summary_counts[key]
        for key in (
            "validation_validated_count",
            "validation_blocked_count",
            "validation_manual_review_count",
        )
    ) == 45
    assert json.loads(report_1.to_json()) == json.loads(report_2.to_json())
    assert report_1.metrics["demand_mae"].sample_count == 45


def test_full_runner_writes_only_synthetic_snapshot_files(tmp_path: Path):
    data_dir = tmp_path / "data"
    eval_dir = tmp_path / "eval"
    report = run_full_synthetic_evaluation(data_dir, eval_dir, as_of=AS_OF, seed=42)

    assert report.summary_counts["pipeline_case_count"] == 45
    assert sorted(path.name for path in data_dir.glob("*.csv")) == [
        "branches.csv",
        "inventory_batches.csv",
        "inventory_transactions.csv",
        "medicines.csv",
        "purchase_orders.csv",
        "sales_history.csv",
        "transfers.csv",
    ]
    assert (eval_dir / "ground_truth_demand.csv").exists()
