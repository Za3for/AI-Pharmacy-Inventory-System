"""Agent 3 — read-only validation and human-readable communication."""
from __future__ import annotations

from datetime import date, datetime
from enum import Enum
from pydantic import BaseModel, ConfigDict, Field

from pharmacy_ai.algorithms.quantities import fractional_allowed, whole_deficit
from pharmacy_ai.algorithms.surplus_deficit import SurplusDeficitResult
from pharmacy_ai.config import PolicyConfig
from pharmacy_ai.contracts.schemas import CalculationTrace, RecommendationContract, RecommendationType
from pharmacy_ai.data_access.models import InventoryBatch
from pharmacy_ai.data_access.repository import InventoryReadRepository
from .decision import DecisionResult, DecisionStatus


class ValidationStatus(str, Enum):
    VALIDATED = "VALIDATED"
    BLOCKED = "BLOCKED"
    MANUAL_REVIEW_REQUIRED = "MANUAL_REVIEW_REQUIRED"


class ValidationResult(BaseModel):
    """Agent 3 result; validated recommendations remain unchanged and read-only."""
    model_config = ConfigDict(frozen=True)

    validation_id: str = Field(min_length=1)
    decision_id: str = Field(min_length=1)
    branch_id: str = Field(min_length=1)
    medicine_id: str = Field(min_length=1)
    status: ValidationStatus
    recommendation: RecommendationContract | None = None
    violations: list[str] = Field(default_factory=list)
    snapshot_at: datetime
    algorithm_version: str = Field(min_length=1)
    calculation_trace: CalculationTrace
    reason: str = Field(min_length=1)


def _blocked(decision: DecisionResult, violations: list[str], steps: list[str]) -> ValidationResult:
    trace = CalculationTrace(inputs={"decision_id": decision.decision_id, "branch_id": decision.branch_id, "medicine_id": decision.medicine_id, "snapshot_at": decision.snapshot_at.isoformat()}, steps=steps, assumptions=["Agent 3 never writes inventory and never approves an operation."], rejected_alternatives=[{"violation": v} for v in violations])
    return ValidationResult(validation_id=f"VAL-{decision.decision_id}", decision_id=decision.decision_id, branch_id=decision.branch_id, medicine_id=decision.medicine_id, status=ValidationStatus.BLOCKED, violations=list(dict.fromkeys(violations)), snapshot_at=decision.snapshot_at, algorithm_version=decision.algorithm_version, calculation_trace=trace, reason="Recommendation blocked: " + "; ".join(dict.fromkeys(violations)))


def validate_decision(
    decision: DecisionResult,
    target: SurplusDeficitResult,
    source_results: list[SurplusDeficitResult],
    repo: InventoryReadRepository,
    config: PolicyConfig,
    as_of: date,
    prefetched_batches_by_id: dict[str, InventoryBatch] | None = None,
    prefetched_controlled_ids: set[str] | None = None,
) -> ValidationResult:
    """Revalidate an Agent 2 decision against a fresh read-only snapshot."""
    if decision.status == DecisionStatus.NO_ACTION and decision.recommendation is None:
        trace = CalculationTrace(inputs={"decision_id": decision.decision_id, "snapshot_at": decision.snapshot_at.isoformat()}, steps=["Confirmed NO_ACTION contains no executable recommendation."], assumptions=["No write operation is performed."])
        return ValidationResult(validation_id=f"VAL-{decision.decision_id}", decision_id=decision.decision_id, branch_id=decision.branch_id, medicine_id=decision.medicine_id, status=ValidationStatus.VALIDATED, snapshot_at=decision.snapshot_at, algorithm_version=decision.algorithm_version, calculation_trace=trace, reason="No action is required; no recommendation was submitted for execution.")
    if decision.recommendation is None:
        return _blocked(decision, ["MISSING_RECOMMENDATION"], ["Decision did not contain an executable recommendation."])
    rec = decision.recommendation
    violations: list[str] = []
    manual_review_needed = bool(decision.requires_manual_review or rec.requires_manual_review)
    if as_of != decision.snapshot_at.date(): violations.append("AS_OF_SNAPSHOT_MISMATCH")
    if rec.snapshot_at != decision.snapshot_at: violations.append("RECOMMENDATION_SNAPSHOT_MISMATCH")
    if rec.algorithm_version != decision.algorithm_version: violations.append("RECOMMENDATION_VERSION_MISMATCH")
    if (rec.branch_id, rec.medicine_id) != (target.branch_id, target.medicine_id): violations.append("RECOMMENDATION_KEY_MISMATCH")
    if rec.requested_quantity <= 0: violations.append("NON_POSITIVE_RECOMMENDATION_QUANTITY")
    if rec.type == RecommendationType.PURCHASE and rec.proposed_sources: violations.append("PURCHASE_HAS_TRANSFER_SOURCES")
    if rec.type == RecommendationType.TRANSFER and rec.uncovered_quantity > 1e-9: violations.append("TRANSFER_HAS_UNCOVERED_QUANTITY")
    is_controlled_med = (
        rec.medicine_id in prefetched_controlled_ids
        if prefetched_controlled_ids is not None
        else any(m.medicine_id == rec.medicine_id and bool(getattr(m, "is_controlled", False)) for m in repo.get_medicines())
    )
    if is_controlled_med and (
        rec.proposed_sources or rec.type in (RecommendationType.TRANSFER, RecommendationType.TRANSFER_AND_PURCHASE)
    ):
        violations.append("CONTROLLED_MEDICINE_TRANSFER_FORBIDDEN")

    source_by_branch = {s.branch_id: s for s in source_results}
    if prefetched_batches_by_id is not None:
        batches_by_id = prefetched_batches_by_id
    else:
        batches_by_id = {}
        for source in source_results:
            for batch in repo.get_batches(branch_id=source.branch_id, medicine_id=source.medicine_id):
                batches_by_id[batch.batch_id] = batch
    seen: set[str] = set()
    allocated = 0.0
    allocated_by_batch: dict[str, float] = {}
    statuses = set(config.batch_status_rules.transferable_statuses.value)
    for proposed in rec.proposed_sources:
        if proposed.batch_id in seen: violations.append("DUPLICATE_BATCH"); continue
        seen.add(proposed.batch_id)
        allocated += proposed.quantity
        allocated_by_batch[proposed.batch_id] = proposed.quantity
        if proposed.branch_id == rec.branch_id: violations.append("SELF_SOURCE_FORBIDDEN")
        source = source_by_branch.get(proposed.branch_id)
        batch = batches_by_id.get(proposed.batch_id)
        if source is None: violations.append("SOURCE_RESULT_MISSING")
        if batch is None: violations.append("BATCH_NOT_FOUND"); continue
        if batch.branch_id != proposed.branch_id or batch.medicine_id != rec.medicine_id: violations.append("BATCH_SCOPE_MISMATCH")
        if batch.status not in statuses: violations.append("BATCH_STATUS_NOT_TRANSFERABLE")
        if batch.expiry_date <= as_of: violations.append("BATCH_EXPIRED")
        if proposed.quantity > batch.unreserved_quantity + 1e-9: violations.append("BATCH_QUANTITY_EXCEEDED")
        if source is not None and source.surplus is not None and proposed.quantity > source.surplus + 1e-9: violations.append("SOURCE_SURPLUS_EXCEEDED")
    if target.deficit is not None and allocated > whole_deficit(target.deficit, fractional_allowed(config)) + 1e-9: violations.append("ALLOCATION_EXCEEDS_DEFICIT")
    if rec.type in (RecommendationType.TRANSFER, RecommendationType.TRANSFER_AND_PURCHASE) and rec.uncovered_quantity < 0: violations.append("NEGATIVE_UNCOVERED_QUANTITY")
    if rec.type == RecommendationType.TRANSFER_AND_PURCHASE and allocated == 0: violations.append("COMBINED_TYPE_WITHOUT_TRANSFER")
    if rec.type == RecommendationType.TRANSFER and allocated == 0: violations.append("TRANSFER_WITHOUT_SOURCE")
    if violations:
        return _blocked(decision, violations, ["Read current batches and source results.", f"Rechecked {len(rec.proposed_sources)} proposed source item(s).", "Blocked recommendation because at least one validation rule failed."])
    if manual_review_needed:
        trace = CalculationTrace(inputs={"decision_id": decision.decision_id, "recommendation_id": rec.recommendation_id, "allocated_quantity": allocated, "source_count": len({p.branch_id for p in rec.proposed_sources}), "snapshot_at": decision.snapshot_at.isoformat()}, steps=["Re-read current batches through the read-only repository.", "Verified recommendation identity, snapshot, and algorithm version.", f"Verified {len(rec.proposed_sources)} source item(s), total allocation={allocated:.4f}.", "All hard validation rules passed; human manual review is required before approval."], assumptions=["Agent 3 does not reserve, dispatch, purchase, or mutate inventory."])
        return ValidationResult(validation_id=f"VAL-{decision.decision_id}", decision_id=decision.decision_id, branch_id=decision.branch_id, medicine_id=decision.medicine_id, status=ValidationStatus.MANUAL_REVIEW_REQUIRED, recommendation=rec, snapshot_at=decision.snapshot_at, algorithm_version=decision.algorithm_version, calculation_trace=trace, reason="Recommendation passed hard validation rules and requires manual review before approval.")
    trace = CalculationTrace(inputs={"decision_id": decision.decision_id, "recommendation_id": rec.recommendation_id, "allocated_quantity": allocated, "source_count": len({p.branch_id for p in rec.proposed_sources}), "snapshot_at": decision.snapshot_at.isoformat()}, steps=["Re-read current batches through the read-only repository.", "Verified recommendation identity, snapshot, and algorithm version.", f"Verified {len(rec.proposed_sources)} source item(s), total allocation={allocated:.4f}.", "Recommendation passed Agent 3 validation; Backend must still revalidate at write time."], assumptions=["Agent 3 does not reserve, dispatch, purchase, or mutate inventory."])
    return ValidationResult(validation_id=f"VAL-{decision.decision_id}", decision_id=decision.decision_id, branch_id=decision.branch_id, medicine_id=decision.medicine_id, status=ValidationStatus.VALIDATED, recommendation=rec, snapshot_at=decision.snapshot_at, algorithm_version=decision.algorithm_version, calculation_trace=trace, reason="Recommendation passed read-only validation and may proceed to the approval workflow.")


def explain_validation(result: ValidationResult) -> str:
    """Return a deterministic, read-only human-readable explanation."""
    if result.status == ValidationStatus.VALIDATED:
        return f"Validation {result.validation_id}: recommendation is valid for {result.branch_id}/{result.medicine_id}. {result.reason}"
    if result.status == ValidationStatus.MANUAL_REVIEW_REQUIRED:
        return f"Validation {result.validation_id}: manual review required for {result.branch_id}/{result.medicine_id}. {result.reason}"
    return f"Validation {result.validation_id}: recommendation is blocked for {result.branch_id}/{result.medicine_id}. Violations: {', '.join(result.violations)}."


def validate_decisions_batch(
    decisions: list[DecisionResult],
    n3_by_key: dict[tuple[str, str], SurplusDeficitResult],
    repo: InventoryReadRepository,
    config: PolicyConfig,
    as_of: date,
) -> list[ValidationResult]:
    """Validate a full batch of decisions, enforcing cross-recommendation batch and source surplus caps."""
    n3_by_med: dict[str, list[SurplusDeficitResult]] = {}
    for res in n3_by_key.values():
        n3_by_med.setdefault(res.medicine_id, []).append(res)

    batches_by_id: dict[str, InventoryBatch] = {b.batch_id: b for b in repo.get_batches()}
    controlled_ids: set[str] = {
        m.medicine_id for m in repo.get_medicines() if bool(getattr(m, "is_controlled", False))
    }
    allocated_by_batch_total: dict[str, float] = {}
    allocated_by_source_total: dict[tuple[str, str], float] = {}
    results: list[ValidationResult] = []

    for decision in decisions:
        target = n3_by_key[(decision.branch_id, decision.medicine_id)]
        sources = [s for s in n3_by_med.get(decision.medicine_id, []) if s.branch_id != decision.branch_id]
        single = validate_decision(
            decision,
            target,
            sources,
            repo,
            config,
            as_of,
            prefetched_batches_by_id=batches_by_id,
            prefetched_controlled_ids=controlled_ids,
        )

        rec = decision.recommendation
        if rec is None or not rec.proposed_sources:
            results.append(single)
            continue

        cross_violations: list[str] = []
        source_by_branch = {s.branch_id: s for s in sources}
        proposed_by_source: dict[str, float] = {}
        for proposed in rec.proposed_sources:
            batch = batches_by_id.get(proposed.batch_id)
            if batch is not None:
                new_batch_total = allocated_by_batch_total.get(proposed.batch_id, 0.0) + proposed.quantity
                if new_batch_total > batch.unreserved_quantity + 1e-9:
                    cross_violations.append("CROSS_REC_BATCH_EXCEEDED")
            proposed_by_source[proposed.branch_id] = proposed_by_source.get(proposed.branch_id, 0.0) + proposed.quantity

        for src_branch, qty in proposed_by_source.items():
            source = source_by_branch.get(src_branch)
            if source is not None and source.surplus is not None:
                new_src_total = allocated_by_source_total.get((src_branch, rec.medicine_id), 0.0) + qty
                if new_src_total > source.surplus + 1e-9:
                    cross_violations.append("CROSS_REC_SOURCE_SURPLUS_EXCEEDED")

        if cross_violations:
            merged_violations = list(dict.fromkeys(single.violations + cross_violations))
            results.append(
                _blocked(
                    decision,
                    merged_violations,
                    list(single.calculation_trace.steps) + [
                        f"Cross-recommendation check failed: {', '.join(dict.fromkeys(cross_violations))}."
                    ],
                )
            )
            continue

        for proposed in rec.proposed_sources:
            allocated_by_batch_total[proposed.batch_id] = (
                allocated_by_batch_total.get(proposed.batch_id, 0.0) + proposed.quantity
            )
            allocated_by_source_total[(proposed.branch_id, rec.medicine_id)] = (
                allocated_by_source_total.get((proposed.branch_id, rec.medicine_id), 0.0) + proposed.quantity
            )
        results.append(single)

    return results
