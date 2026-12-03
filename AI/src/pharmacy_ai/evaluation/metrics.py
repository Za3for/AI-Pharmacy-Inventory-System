"""Deterministic evaluation metrics for N7; never imported by operational modules."""
from __future__ import annotations

from dataclasses import dataclass
from math import isfinite, sqrt
from typing import Iterable

from pharmacy_ai.algorithms.demand_average import DemandAverageResult
from pharmacy_ai.algorithms.quantities import whole_deficit
from pharmacy_ai.contracts.pipeline import InventoryPipelineResult


@dataclass(frozen=True)
class GroundTruthDemand:
    branch_id: str
    medicine_id: str
    true_daily_demand: float


@dataclass(frozen=True)
class MetricValue:
    value: float
    sample_count: int
    passed: bool


def demand_error_metrics(
    results: Iterable[DemandAverageResult],
    ground_truth: Iterable[GroundTruthDemand],
    tolerance: float = 0.25,
) -> dict[str, MetricValue]:
    """Calculate MAE, RMSE, and tolerance accuracy for matching demand rows."""
    if tolerance < 0:
        raise ValueError("tolerance must be non-negative")
    truth_by_key = {(row.branch_id, row.medicine_id): row.true_daily_demand for row in ground_truth}
    errors: list[float] = []
    missing: list[tuple[str, str]] = []
    for result in results:
        key = (result.branch_id, result.medicine_id)
        if key not in truth_by_key or result.average_daily_demand is None:
            missing.append(key)
            continue
        estimate = result.average_daily_demand
        truth = truth_by_key[key]
        if not isfinite(estimate) or not isfinite(truth):
            raise ValueError(f"non-finite demand value for {key}")
        errors.append(abs(estimate - truth))
    if missing:
        raise ValueError(f"missing evaluable demand rows: {missing}")
    if not errors:
        raise ValueError("no demand rows available for evaluation")
    mae = sum(errors) / len(errors)
    rmse = sqrt(sum(error * error for error in errors) / len(errors))
    accuracy = sum(error <= tolerance for error in errors) / len(errors)
    return {
        "demand_mae": MetricValue(mae, len(errors), True),
        "demand_rmse": MetricValue(rmse, len(errors), True),
        "demand_within_tolerance_rate": MetricValue(accuracy, len(errors), accuracy == 1.0),
    }


def constraint_pass_metrics(
    pipelines: Iterable[InventoryPipelineResult],
    epsilon: float = 1e-9,
    allow_fractional_units: bool = False,
) -> dict[str, MetricValue]:
    """Evaluate safety constraints on pipeline recommendations."""
    if epsilon < 0:
        raise ValueError("epsilon must be non-negative")
    rows = list(pipelines)
    if not rows:
        return {"constraint_pass_rate": MetricValue(1.0, 0, True)}
    passed = 0
    for pipeline in rows:
        rec = pipeline.decision.recommendation
        if pipeline.validation.status.value == "BLOCKED" or pipeline.validation.violations:
            continue
        if rec is None:
            passed += 1
            continue
        allocated = sum(item.quantity for item in rec.proposed_sources)
        source_by_branch = {item.branch_id: item for item in pipeline.sources}
        safe = allocated <= whole_deficit(pipeline.target.deficit or 0.0, allow_fractional_units) + epsilon
        safe = safe and rec.uncovered_quantity >= -epsilon
        for item in rec.proposed_sources:
            source = source_by_branch.get(item.branch_id)
            safe = safe and source is not None and item.quantity <= (source.surplus or 0.0) + epsilon
        if safe:
            passed += 1
    rate = passed / len(rows)
    return {"constraint_pass_rate": MetricValue(rate, len(rows), passed == len(rows))}
