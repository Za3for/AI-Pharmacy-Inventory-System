"""Deterministic read-only chatbot tools backed by the repository contract."""
from __future__ import annotations

from datetime import date

from pharmacy_ai.agents.monitoring import generate_monitoring_alerts
from pharmacy_ai.algorithms.demand_average import calculate_demand_metrics
from pharmacy_ai.algorithms.surplus_deficit import calculate_surplus_deficit
from pharmacy_ai.config import PolicyConfig
from pharmacy_ai.contracts.pipeline import InventoryPipelineResult
from pharmacy_ai.data_access.data_quality_report import build_data_quality_summary
from pharmacy_ai.data_access.repository import InventoryReadRepository

from .contracts import (
    AlertListResult,
    BatchAvailability,
    BatchStatusItem,
    BatchStatusResult,
    DataQualityResult,
    InventoryStatusResult,
    RecommendationExplanation,
)


def _require_key(value: str, name: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{name} must be a non-empty string")
    return value.strip()


def get_inventory_status(
    repo: InventoryReadRepository,
    config: PolicyConfig,
    branch_id: str,
    medicine_id: str,
    as_of: date,
) -> InventoryStatusResult:
    """Read N2/N3 inventory status for one branch/medicine snapshot."""
    branch_id = _require_key(branch_id, "branch_id")
    medicine_id = _require_key(medicine_id, "medicine_id")
    demand = calculate_demand_metrics(branch_id, medicine_id, repo, config, as_of)
    stock = calculate_surplus_deficit(demand, repo, config, as_of)
    return InventoryStatusResult(
        branch_id=branch_id,
        medicine_id=medicine_id,
        as_of=as_of,
        demand=demand,
        stock=stock,
        snapshot_at=demand.snapshot_at,
        algorithm_version=demand.algorithm_version,
        calculation_trace=stock.calculation_trace,
        reason=stock.reason,
    )


def get_branch_alerts(
    repo: InventoryReadRepository,
    config: PolicyConfig,
    branch_id: str,
    as_of: date,
    medicine_id: str | None = None,
) -> AlertListResult:
    """Read Agent 1 alerts for one branch, optionally scoped to one medicine."""
    branch_id = _require_key(branch_id, "branch_id")
    if medicine_id is not None:
        medicine_id = _require_key(medicine_id, "medicine_id")
    demand_results = [
        calculate_demand_metrics(branch_id, medicine_id, repo, config, as_of)
    ] if medicine_id else [
        calculate_demand_metrics(branch_id, med.medicine_id, repo, config, as_of)
        for med in sorted(repo.get_medicines(), key=lambda item: item.medicine_id)
        if med.is_active
    ]
    n3_results = [calculate_surplus_deficit(result, repo, config, as_of) for result in demand_results]
    batches = repo.get_batches(branch_id=branch_id, medicine_id=medicine_id)
    alerts = generate_monitoring_alerts(demand_results, n3_results, batches, config, as_of)
    resolved_medicine = medicine_id or ("*" if not demand_results else demand_results[0].medicine_id)
    snapshot = demand_results[0].snapshot_at if demand_results else calculate_demand_metrics(branch_id, medicine_id or "UNKNOWN", repo, config, as_of).snapshot_at
    version = demand_results[0].algorithm_version if demand_results else config.algorithm_version
    return AlertListResult(
        branch_id=branch_id,
        medicine_id=resolved_medicine,
        as_of=as_of,
        alerts=alerts,
        snapshot_at=snapshot,
        algorithm_version=version,
        reason=f"Returned {len(alerts)} deterministic Agent 1 alert(s) from the read-only snapshot.",
    )


def get_batch_status(
    repo: InventoryReadRepository,
    config: PolicyConfig,
    branch_id: str,
    medicine_id: str,
    as_of: date,
) -> BatchStatusResult:
    """Classify batches without reserving, transferring, or mutating them."""
    branch_id = _require_key(branch_id, "branch_id")
    medicine_id = _require_key(medicine_id, "medicine_id")
    transferable = set(config.batch_status_rules.transferable_statuses.value)
    items: list[BatchStatusItem] = []
    for batch in sorted(repo.get_batches(branch_id, medicine_id), key=lambda item: (item.expiry_date, item.batch_id)):
        days_left = (batch.expiry_date - as_of).days
        if batch.quantity <= 0:
            availability, reason = BatchAvailability.EMPTY, "Batch has no physical quantity."
        elif days_left <= 0:
            availability, reason = BatchAvailability.EXPIRED, "Batch is expired and cannot be transferred."
        elif batch.status not in transferable:
            availability, reason = BatchAvailability.UNAVAILABLE, f"Batch status {batch.status!r} is not transferable."
        elif batch.unreserved_quantity <= 0 and batch.reserved_quantity > 0:
            availability, reason = BatchAvailability.RESERVED, "All physical quantity is reserved."
        else:
            availability, reason = BatchAvailability.TRANSFERABLE, "Batch is available, unexpired, and has unreserved quantity."
        items.append(BatchStatusItem(batch_id=batch.batch_id, branch_id=batch.branch_id, medicine_id=batch.medicine_id, availability=availability, quantity=batch.quantity, unreserved_quantity=batch.unreserved_quantity, expiry_date=batch.expiry_date, days_until_expiry=days_left, status=batch.status, reason=reason))
    return BatchStatusResult(branch_id=branch_id, medicine_id=medicine_id, as_of=as_of, batches=items, algorithm_version=config.algorithm_version, reason=f"Classified {len(items)} batch(es) without changing repository state.")


def explain_recommendation(pipeline: InventoryPipelineResult) -> RecommendationExplanation:
    """Create a deterministic explanation; this function does not call an LLM."""
    decision = pipeline.decision
    validation = pipeline.validation
    rec = decision.recommendation
    if rec is None:
        text = f"Decision {decision.status.value}: no executable recommendation was created. {decision.reason}"
    else:
        sources = ", ".join(f"{item.branch_id}/{item.batch_id}={item.quantity:g}" for item in rec.proposed_sources) or "none"
        text = (f"Decision {decision.status.value}: requested {rec.requested_quantity:g} unit(s), "
                f"sources [{sources}], uncovered {rec.uncovered_quantity:g}. "
                f"Validation {validation.status.value}. {validation.reason}")
    return RecommendationExplanation(decision_id=decision.decision_id, branch_id=decision.branch_id, medicine_id=decision.medicine_id, status=decision.status.value, validation_status=validation.status.value, text=text, snapshot_at=pipeline.snapshot_at, algorithm_version=pipeline.algorithm_version, violations=validation.violations)


def get_data_quality_summary(repo: InventoryReadRepository, as_of: date) -> DataQualityResult:
    """Return the existing read-only data-quality summary as JSON-compatible data."""
    summary = build_data_quality_summary(repo, as_of)
    return DataQualityResult(as_of=as_of, summary=summary.model_dump(mode="json"), reason="Returned a read-only data-quality summary; no operational data was changed.")
