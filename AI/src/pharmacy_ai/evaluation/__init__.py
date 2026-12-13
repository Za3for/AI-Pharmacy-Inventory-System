"""Evaluation-only utilities; operational algorithms must not import this package."""

from .backtester import BacktestItemResult, BacktestReport, run_historical_backtest
from .metrics import GroundTruthDemand, MetricValue, constraint_pass_metrics, demand_error_metrics
from .report import EvaluationFailure, EvaluationMetric, EvaluationReport, build_evaluation_report, load_ground_truth
from .runner import run_full_synthetic_evaluation

__all__ = [
    "BacktestItemResult",
    "BacktestReport",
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
    "run_historical_backtest",
]
