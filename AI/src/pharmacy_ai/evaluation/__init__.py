"""Evaluation-only utilities; operational algorithms must not import this package."""

from .metrics import GroundTruthDemand, MetricValue, constraint_pass_metrics, demand_error_metrics
from .report import EvaluationFailure, EvaluationMetric, EvaluationReport, build_evaluation_report, load_ground_truth
from .runner import run_full_synthetic_evaluation

__all__ = [
    "GroundTruthDemand",
    "MetricValue",
    "constraint_pass_metrics",
    "demand_error_metrics",
    "EvaluationFailure",
    "EvaluationMetric",
    "EvaluationReport",
    "build_evaluation_report",
    "load_ground_truth",
    "run_full_synthetic_evaluation",
]
