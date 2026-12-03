"""N7 evaluation report contract and deterministic report builder."""
from __future__ import annotations

import csv
from datetime import datetime
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field

from pharmacy_ai.contracts.schemas import CalculationTrace
from pharmacy_ai.contracts.pipeline import InventoryPipelineResult
from .metrics import GroundTruthDemand, constraint_pass_metrics, demand_error_metrics


class EvaluationMetric(BaseModel):
    model_config = ConfigDict(frozen=True)

    value: float
    sample_count: int = Field(ge=0)
    passed: bool


class EvaluationFailure(BaseModel):
    model_config = ConfigDict(frozen=True)

    code: str = Field(min_length=1)
    message: str = Field(min_length=1)


class EvaluationReport(BaseModel):
    """Versioned JSON report for one deterministic evaluation snapshot."""
    model_config = ConfigDict(frozen=True)

    report_version: str = Field(default="1.0", min_length=1)
    snapshot_at: datetime
    algorithm_version: str = Field(min_length=1)
    sample_count: int = Field(ge=0)
    metrics: dict[str, EvaluationMetric] = Field(default_factory=dict)
    summary_counts: dict[str, int] = Field(default_factory=dict)
    passed: bool
    failures: list[EvaluationFailure] = Field(default_factory=list)
    calculation_trace: CalculationTrace
    reason: str = Field(min_length=1)

    def to_json(self) -> str:
        return self.model_dump_json()


def load_ground_truth(path: Path | str) -> list[GroundTruthDemand]:
    """Read only the demand ground-truth columns needed by N7."""
    rows: list[GroundTruthDemand] = []
    with Path(path).open("r", encoding="utf-8", newline="") as handle:
        for row in csv.DictReader(handle):
            rows.append(
                GroundTruthDemand(
                    branch_id=row["branch_id"],
                    medicine_id=row["medicine_id"],
                    true_daily_demand=float(row["true_daily_demand"]),
                )
            )
    return rows


def build_evaluation_report(
    demand_results,
    ground_truth: list[GroundTruthDemand],
    *,
    snapshot_at: datetime,
    algorithm_version: str,
    pipelines: list[InventoryPipelineResult] | None = None,
    demand_tolerance: float = 0.25,
    constraint_epsilon: float = 1e-9,
    summary_counts: dict[str, int] | None = None,
) -> EvaluationReport:
    """Build a report without changing config or operational data."""
    demand_results = list(demand_results)
    metrics_raw = demand_error_metrics(demand_results, ground_truth, demand_tolerance)
    if pipelines is not None:
        metrics_raw.update(constraint_pass_metrics(pipelines, constraint_epsilon))
    metrics = {
        name: EvaluationMetric(value=item.value, sample_count=item.sample_count, passed=item.passed)
        for name, item in metrics_raw.items()
    }
    failures = [
        EvaluationFailure(code=name.upper(), message=f"{name} did not meet its configured evaluation criterion")
        for name, metric in metrics.items()
        if not metric.passed
    ]
    sample_count = len(demand_results)
    passed = not failures
    return EvaluationReport(
        snapshot_at=snapshot_at,
        algorithm_version=algorithm_version,
        sample_count=sample_count,
        metrics=metrics,
        summary_counts=dict(sorted((summary_counts or {}).items())),
        passed=passed,
        failures=failures,
        calculation_trace=CalculationTrace(
            inputs={
                "demand_sample_count": sample_count,
                "ground_truth_sample_count": len(ground_truth),
                "pipeline_sample_count": len(pipelines or []),
                "demand_tolerance": demand_tolerance,
                "constraint_epsilon": constraint_epsilon,
            },
            steps=[
                "Matched demand results by (branch_id, medicine_id).",
                "Calculated MAE, RMSE, and tolerance accuracy without external ML libraries.",
                "Checked recommendation constraints when pipeline results were provided.",
            ],
            assumptions=[
                "Evaluation ground truth is isolated under the evaluation module.",
                "Tolerances are evaluation settings, not operational policy values.",
                "No automatic tuning or config mutation is performed.",
            ],
        ),
        reason=("Evaluation passed all configured criteria." if passed else "Evaluation failed one or more configured criteria."),
    )
