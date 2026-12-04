"""Full deterministic synthetic evaluation runner for N7."""
from __future__ import annotations

from collections import Counter
from datetime import date
from pathlib import Path

from pharmacy_ai.agents import DecisionStatus, ValidationStatus
from pharmacy_ai.algorithms import calculate_all_demand_metrics, calculate_all_surplus_deficit
from pharmacy_ai.config import PolicyConfig, load_policy_config
from pharmacy_ai.pipeline import run_inventory_pipeline_batch
from pharmacy_ai.synthetic import generate_synthetic_dataset

from .report import EvaluationReport, build_evaluation_report, load_ground_truth


def run_full_synthetic_evaluation(
    data_dir: Path | str,
    eval_dir: Path | str,
    *,
    as_of: date,
    seed: int = 42,
    config: PolicyConfig | None = None,
) -> EvaluationReport:
    """Generate and evaluate the complete deterministic synthetic snapshot."""
    if not isinstance(as_of, date):
        raise TypeError("as_of must be an explicit date")
    policy = config or load_policy_config()
    generated_data, generated_eval = generate_synthetic_dataset(data_dir, eval_dir, as_of=as_of, seed=seed)
    from pharmacy_ai.data_access import CsvDataRepository

    repo = CsvDataRepository(generated_data)
    truth = load_ground_truth(generated_eval / "ground_truth_demand.csv")
    demand_results = calculate_all_demand_metrics(repo, policy, as_of)
    n3_results = calculate_all_surplus_deficit(demand_results, repo, policy, as_of)
    if len(demand_results) != len(truth):
        raise ValueError(f"demand/ground-truth count mismatch: {len(demand_results)} != {len(truth)}")
    if len({(r.branch_id, r.medicine_id) for r in demand_results}) != len(demand_results):
        raise ValueError("duplicate demand result key")
    if len({(r.branch_id, r.medicine_id) for r in truth}) != len(truth):
        raise ValueError("duplicate ground-truth key")
    n3_by_key = {(r.branch_id, r.medicine_id): r for r in n3_results}
    pipelines = run_inventory_pipeline_batch(demand_results, n3_results, repo, policy, as_of)
    for pipeline in pipelines:
        if pipeline.snapshot_at != pipeline.demand.snapshot_at or pipeline.algorithm_version != policy.algorithm_version:
            raise ValueError(f"pipeline identity mismatch for {pipeline.demand.branch_id}/{pipeline.demand.medicine_id}")

    decision_counts = Counter(p.decision.status.value for p in pipelines)
    validation_counts = Counter(p.validation.status.value for p in pipelines)
    summary_counts = {
        "pipeline_case_count": len(pipelines),
        "decision_no_action_count": decision_counts[DecisionStatus.NO_ACTION.value],
        "decision_transfer_count": decision_counts[DecisionStatus.TRANSFER.value],
        "decision_purchase_count": decision_counts[DecisionStatus.PURCHASE.value],
        "decision_transfer_and_purchase_count": decision_counts[DecisionStatus.TRANSFER_AND_PURCHASE.value],
        "decision_manual_review_count": decision_counts[DecisionStatus.MANUAL_REVIEW_REQUIRED.value],
        "validation_validated_count": validation_counts[ValidationStatus.VALIDATED.value],
        "validation_blocked_count": validation_counts[ValidationStatus.BLOCKED.value],
        "validation_manual_review_count": validation_counts[ValidationStatus.MANUAL_REVIEW_REQUIRED.value],
    }
    return build_evaluation_report(
        demand_results,
        truth,
        snapshot_at=demand_results[0].snapshot_at,
        algorithm_version=policy.algorithm_version,
        pipelines=pipelines,
        summary_counts=summary_counts,
    )
