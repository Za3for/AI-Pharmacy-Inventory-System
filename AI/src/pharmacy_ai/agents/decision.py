"""Agent 2 — deterministic decision orchestration for transfer and purchase recommendations."""
from __future__ import annotations

from datetime import date, datetime
from enum import Enum
from pydantic import BaseModel, ConfigDict, Field

from pharmacy_ai.algorithms.demand_average import DemandAverageResult
from pharmacy_ai.algorithms.purchase_calculator import PurchaseCalculationResult, calculate_purchase_recommendation, to_purchase_recommendation
from pharmacy_ai.algorithms.quantities import fractional_allowed, whole_deficit
from pharmacy_ai.algorithms.surplus_deficit import SurplusDeficitResult
from pharmacy_ai.algorithms.transfer_optimizer import optimize_transfer
from pharmacy_ai.config import PolicyConfig
from pharmacy_ai.contracts.schemas import (
    CalculationTrace,
    RecommendationContract,
    RecommendationType,
    partition_data_quality_flags,
)
from pharmacy_ai.data_access.repository import InventoryReadRepository


class DecisionStatus(str, Enum):
    NO_ACTION = "NO_ACTION"
    TRANSFER = "TRANSFER"
    PURCHASE = "PURCHASE"
    TRANSFER_AND_PURCHASE = "TRANSFER_AND_PURCHASE"
    MANUAL_REVIEW_REQUIRED = "MANUAL_REVIEW_REQUIRED"


class DecisionResult(BaseModel):
    """Agent 2 output; recommendation is absent for no-action/manual-review cases."""
    model_config = ConfigDict(frozen=True)

    decision_id: str = Field(min_length=1)
    branch_id: str = Field(min_length=1)
    medicine_id: str = Field(min_length=1)
    status: DecisionStatus
    recommendation: RecommendationContract | None = None
    transfer_recommendation: RecommendationContract | None = None
    purchase_recommendation: RecommendationContract | None = None
    snapshot_at: datetime
    algorithm_version: str = Field(min_length=1)
    requires_manual_review: bool
    lost_sales_units: float = Field(default=0.0, ge=0.0)
    priority_score: float = Field(default=0.0, ge=0.0)
    data_quality_flags: list[str] = Field(default_factory=list)
    calculation_trace: CalculationTrace
    reason: str = Field(min_length=1)


def _manual(target: SurplusDeficitResult, reason: str, flags: list[str], steps: list[str]) -> DecisionResult:
    trace = CalculationTrace(inputs={"branch_id": target.branch_id, "medicine_id": target.medicine_id, "snapshot_at": target.snapshot_at.isoformat()}, steps=steps, assumptions=["No automatic recommendation is returned when validation fails."],)
    return DecisionResult(decision_id=f"DEC-{target.branch_id}-{target.medicine_id}-{target.snapshot_at.date().isoformat()}", branch_id=target.branch_id, medicine_id=target.medicine_id, status=DecisionStatus.MANUAL_REVIEW_REQUIRED, snapshot_at=target.snapshot_at, algorithm_version=target.algorithm_version, requires_manual_review=True, data_quality_flags=list(dict.fromkeys(flags)), calculation_trace=trace, reason=reason)


def _validate_inputs(demand: DemandAverageResult, target: SurplusDeficitResult, sources: list[SurplusDeficitResult]) -> list[str]:
    errors: list[str] = []
    if (demand.branch_id, demand.medicine_id) != (target.branch_id, target.medicine_id): errors.append("TARGET_KEY_MISMATCH")
    if demand.snapshot_at != target.snapshot_at: errors.append("SNAPSHOT_MISMATCH")
    if demand.algorithm_version != target.algorithm_version: errors.append("ALGORITHM_VERSION_MISMATCH")
    if target.target_stock is None or target.retention_stock is None: errors.append("TARGET_POLICY_UNAVAILABLE")
    for source in sources:
        if source.medicine_id != target.medicine_id: errors.append("SOURCE_MEDICINE_MISMATCH")
        if source.snapshot_at != target.snapshot_at: errors.append("SOURCE_SNAPSHOT_MISMATCH")
        if source.algorithm_version != target.algorithm_version: errors.append("SOURCE_ALGORITHM_VERSION_MISMATCH")
        if source.branch_id == target.branch_id: errors.append("SELF_SOURCE_FORBIDDEN")
    return errors


def _final_trace(target: SurplusDeficitResult, steps: list[str], flags: list[str], rejected: list[dict]) -> CalculationTrace:
    return CalculationTrace(inputs={"branch_id": target.branch_id, "medicine_id": target.medicine_id, "snapshot_at": target.snapshot_at.isoformat(), "deficit": target.deficit}, steps=steps, assumptions=["Agent 2 only coordinates read-only deterministic algorithms.", "Backend/Agent 3 must revalidate before reservation, dispatch, or purchase execution."], rejected_alternatives=rejected)


def decide_inventory_action(
    demand: DemandAverageResult,
    target: SurplusDeficitResult,
    sources: list[SurplusDeficitResult],
    repo: InventoryReadRepository,
    config: PolicyConfig,
    as_of: date,
    *,
    precomputed_transfer: RecommendationContract | None = None,
    lost_sales_units: float = 0.0,
    med_criticality: int = 1,
    is_controlled: bool | None = None,
) -> DecisionResult:
    """Run Agent 2 for one target branch/medicine snapshot."""
    decision_id = f"DEC-{target.branch_id}-{target.medicine_id}-{target.snapshot_at.date().isoformat()}"
    errors = _validate_inputs(demand, target, sources)
    if as_of != target.snapshot_at.date(): errors.append("AS_OF_SNAPSHOT_MISMATCH")
    if not target.is_valid_for_recommendation or demand.average_daily_demand is None: errors.append("DEMAND_UNAVAILABLE")
    blocking_flags, info_flags = partition_data_quality_flags(
        demand.data_quality_flags + target.data_quality_flags
    )
    if blocking_flags:
        errors.extend(blocking_flags)
    if errors:
        return _manual(target, "Automatic decision blocked because snapshot, policy, or demand validation failed.", errors + info_flags, ["Validated target N2/N3 identity and snapshot.", f"Blocked with flags: {', '.join(dict.fromkeys(errors))}."])
    if target.deficit is None or target.deficit <= 0:
        trace = _final_trace(target, ["Validated matching N2/N3 snapshot.", "Target deficit is zero; no transfer or purchase recommendation created."], info_flags, [])
        return DecisionResult(decision_id=decision_id, branch_id=target.branch_id, medicine_id=target.medicine_id, status=DecisionStatus.NO_ACTION, snapshot_at=target.snapshot_at, algorithm_version=target.algorithm_version, requires_manual_review=False, data_quality_flags=info_flags, calculation_trace=trace, reason="No action is required because target deficit is zero.")

    controlled = (
        bool(is_controlled)
        if is_controlled is not None
        else any(
            m.medicine_id == target.medicine_id and bool(getattr(m, "is_controlled", False))
            for m in repo.get_medicines()
        )
    )
    cap = whole_deficit(target.deficit, fractional_allowed(config))
    if controlled:
        transfer = None
        allocated = 0.0
        remaining = cap
        steps = [
            "Validated matching N2/N3 snapshot.",
            f"Target deficit = {target.deficit:.4f}.",
            "Controlled substance (is_controlled=1): inter-branch transfer is strictly forbidden; routing directly to purchase evaluation.",
        ]
    else:
        transfer = precomputed_transfer if precomputed_transfer is not None else optimize_transfer(target, sources, repo, config, as_of)
        allocated = sum(item.quantity for item in transfer.proposed_sources)
        if allocated > cap + 1e-9 or transfer.uncovered_quantity < -1e-9:
            return _manual(target, "N4 returned an unsafe allocation that exceeds the target deficit.", ["INVALID_N4_ALLOCATION"], ["Validated N2/N3 snapshot.", "Rejected N4 allocation because it exceeded the target deficit."])
        remaining = max(0.0, cap - allocated)
        if abs(remaining - transfer.uncovered_quantity) > 1e-6:
            return _manual(target, "N4 uncovered quantity does not match its proposed source allocation.", ["N4_UNCOVERED_MISMATCH"], [f"N4 allocated {allocated:.4f}; expected uncovered {remaining:.4f}; received {transfer.uncovered_quantity:.4f}."])
        steps = ["Validated matching N2/N3 snapshot.", f"Target deficit = {target.deficit:.4f}.", f"N4 allocated {allocated:.4f} units from {len(transfer.proposed_sources)} batch source item(s)."]
    lost_units = max(0.0, float(lost_sales_units or 0.0))
    priority_score = round(float(target.deficit) + (lost_units * 10.0) + (max(1, int(med_criticality)) * 25.0), 2)
    lost_tag = f" [LOST_SALES_PRIORITY: {lost_units:g} units]" if lost_units > 0 else ""
    if lost_units > 0:
        steps.append(f"Lost sales priority boost applied: {lost_units:g} unit(s) logged in lost_sales_log (priority_score={priority_score:.2f}).")
    flags: list[str] = list(info_flags)
    if controlled:
        flags.append("CONTROLLED_TRANSFER_FORBIDDEN")
    purchase: RecommendationContract | None = None
    purchase_result: PurchaseCalculationResult | None = None
    if remaining > 0:
        # M7 (P-06, P-22): Block new cash purchase if another branch holds untransferred surplus or dead stock
        # (Skipped for controlled substances because inter-branch transfer is legally prohibited.)
        if not controlled and transfer is not None:
            allocated_by_branch: dict[str, float] = {}
            for prop in transfer.proposed_sources:
                allocated_by_branch[prop.branch_id] = allocated_by_branch.get(prop.branch_id, 0.0) + prop.quantity
            trapped_branches = [
                s.branch_id
                for s in sources
                if (
                    max(0.0, float(s.surplus or 0.0)) - allocated_by_branch.get(s.branch_id, 0.0) > 1e-6
                    or (
                        s.base_available_stock > 0
                        and (s.average_daily_demand == 0.0 or "ZERO_DEMAND" in s.data_quality_flags)
                        and allocated_by_branch.get(s.branch_id, 0.0) <= 0.0
                    )
                )
            ]
            if trapped_branches:
                return _manual(
                    target,
                    f"Overstocking trap (M7 P-06/P-22): new cash purchase blocked because branch(es) {', '.join(trapped_branches)} hold unused surplus/dead stock. Rebalance or review holding cost first.",
                    ["OVERSTOCK_TRAP_BLOCKED_PURCHASE"],
                    steps + [f"Blocked new cash purchase: unused surplus/dead stock detected in branch(es) {', '.join(trapped_branches)}."],
                )
        purchase_result = calculate_purchase_recommendation(target, transfer, repo, config, as_of)
        if purchase_result is None:
            return _manual(target, "N5 returned no purchase result for a positive uncovered quantity.", ["INVALID_N5_RESULT"], steps + ["N5 was expected but returned no result."])
        purchase = to_purchase_recommendation(purchase_result, target)
        flags.extend(purchase_result.data_quality_flags)
        steps.append(f"N5 calculated purchase quantity = {purchase_result.purchase_quantity:.4f}.")
        final = transfer.model_copy(update={"type": RecommendationType.TRANSFER_AND_PURCHASE, "uncovered_quantity": purchase_result.purchase_quantity, "requires_manual_review": True, "reason": f"Transfer allocated {allocated:.2f}; purchase quantity {purchase_result.purchase_quantity:.2f} covers the remaining need.{lost_tag}"}) if (allocated > 0 and transfer is not None) else purchase.model_copy(update={"reason": f"{purchase.reason}{lost_tag}"})
        status = DecisionStatus.TRANSFER_AND_PURCHASE if allocated > 0 else DecisionStatus.PURCHASE
        steps.append(f"Final type = {status.value}.")
        transfer_rejected = transfer.calculation_trace.rejected_alternatives if transfer is not None else []
        trace = _final_trace(target, steps, flags, transfer_rejected + purchase.calculation_trace.rejected_alternatives)
        final = final.model_copy(update={"calculation_trace": trace})
        return DecisionResult(decision_id=decision_id, branch_id=target.branch_id, medicine_id=target.medicine_id, status=status, recommendation=final, transfer_recommendation=transfer if allocated > 0 else None, purchase_recommendation=purchase, snapshot_at=target.snapshot_at, algorithm_version=target.algorithm_version, requires_manual_review=True, lost_sales_units=lost_units, priority_score=priority_score, data_quality_flags=list(dict.fromkeys(flags)), calculation_trace=trace, reason=f"Transfer allocated {allocated:.2f}; purchase covers {purchase_result.purchase_quantity:.2f}.{lost_tag}")
    steps.append("N4 covered the full deficit; N5 was not called.")
    trace = _final_trace(target, steps, flags, transfer.calculation_trace.rejected_alternatives)
    final = transfer.model_copy(update={"calculation_trace": trace, "reason": f"{transfer.reason}{lost_tag}"})
    return DecisionResult(decision_id=decision_id, branch_id=target.branch_id, medicine_id=target.medicine_id, status=DecisionStatus.TRANSFER, recommendation=final, transfer_recommendation=final, snapshot_at=target.snapshot_at, algorithm_version=target.algorithm_version, requires_manual_review=transfer.requires_manual_review, lost_sales_units=lost_units, priority_score=priority_score, data_quality_flags=flags, calculation_trace=trace, reason=f"Transfer covers the full target deficit.{lost_tag}")
