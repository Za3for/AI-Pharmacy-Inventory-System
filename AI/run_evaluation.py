from datetime import date
from pathlib import Path

from pharmacy_ai.evaluation import run_full_synthetic_evaluation


report = run_full_synthetic_evaluation(
    data_dir=Path("data/demo_run"),
    eval_dir=Path("eval/demo_run"),
    as_of=date(2026, 12, 1),
    seed=42,
)

print("Passed:", report.passed)
print("Sample count:", report.sample_count)

print("\nMetrics:")
for name, metric in report.metrics.items():
    print(f"- {name}: {metric.value}")

print("\nDecision and validation counts:")
for name, count in report.summary_counts.items():
    print(f"- {name}: {count}")

print("\nReason:")

print(report.reason)

print(report.reason)

