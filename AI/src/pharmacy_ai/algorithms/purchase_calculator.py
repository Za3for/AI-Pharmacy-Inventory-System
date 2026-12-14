"""N5 — deterministic purchase quantity calculation after transfer allocation."""
from __future__ import annotations

from datetime import date, timedelta
from math import ceil, lcm
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from pharmacy_ai.config import PolicyConfig
from pharmacy_ai.contracts.schemas import (
    CalculationSummary,
    CalculationTrace,
    RecommendationContract,
    RecommendationType,
)
from pharmacy_ai.data_access.repository import InventoryReadRepository
from .surplus_deficit import SurplusDeficitResult


class PurchaseCalculationResult(BaseModel):
    """Auditable N5 calculation, with an optional backend recommendation."""
    model_config = ConfigDict(frozen=True)

    branch_id: str = Field(min_length=1)
    medicine_id: str = Field(min_length=1)
    snapshot_at: object
    algorithm_version: str = Field(min_length=1)
    initial_uncovered_quantity: float = Field(ge=0.0)
    timely_open_po_quantity: float = Field(ge=0.0)
    net_purchase_need: float = Field(ge=0.0)
    purchase_quantity: float = Field(ge=0.0)
    pack_size: int | None = Field(default=None, ge=1)
    supplier_moq: float | None = Field(default=None, ge=0.0)
    expected_need_date: date | None = None
    data_quality_flags: list[str] = Field(default_factory=list)
    requires_manual_review: bool
    calculation_trace: CalculationTrace
    reason: str = Field(min_length=1)


def _round_up_pack(quantity: float, pack_size: int, mode: str, allow_fractional: bool = False) -> float:
    if mode == "exact_units" or (pack_size <= 1 and allow_fractional):
        return quantity
    step = max(1, pack_size)
    if mode == "round_up_to_pack":
        return float(ceil(quantity / step) * step)
    if mode == "round_down_to_pack":
        return float((quantity // step) * step)
    return float(round(quantity / step) * step)


def calculate_purchase_recommendation(
    target: SurplusDeficitResult,
    transfer_recommendation: RecommendationContract | None,
    repo: InventoryReadRepository,
    config: PolicyConfig,
    as_of: date,
) -> PurchaseCalculationResult | None:
    """Calculate N5 purchase need; return None when no purchase is needed."""
    if not target.is_valid_for_recommendation or target.deficit is None:
        raise ValueError("Cannot calculate purchase: target N3 demand/deficit is unavailable")
    uncovered = transfer_recommendation.uncovered_quantity if transfer_recommendation is not None else target.deficit
    uncovered = max(0.0, min(uncovered, target.deficit))
    if uncovered <= 0.0:
        return None

    flags: list[str] = []
    # N3 already counts timely open POs in effective_available_stock; inspect them for trace only.
    orders = repo.get_open_purchase_orders(branch_id=target.branch_id, medicine_id=target.medicine_id)
    horizon = config.inventory_policy.open_po_max_arrival_days.value
    timely_po = 0.0
    rejected: list[dict[str, Any]] = []
    for order in orders:
        remaining = order.remaining_quantity
        if remaining <= 0:
            rejected.append({"purchase_order_id": order.purchase_order_id, "reason": "fully received"})
        elif order.expected_arrival_date is None:
            flags.append("MISSING_PO_ARRIVAL_DATE")
            rejected.append({"purchase_order_id": order.purchase_order_id, "reason": "missing expected arrival date"})
        elif as_of <= order.expected_arrival_date <= as_of + timedelta(days=horizon):
            timely_po += remaining
        else:
            flags.append("LATE_OPEN_PO_EXCLUDED")
            rejected.append({"purchase_order_id": order.purchase_order_id, "reason": "arrival outside configured horizon"})
    flags.append("OPEN_PO_ALREADY_INCLUDED_IN_N3")

    medicines = [m for m in repo.get_medicines() if m.medicine_id == target.medicine_id]
    medicine = medicines[0] if medicines else None
    pack_size = medicine.pack_size if medicine is not None else None
    if pack_size is None:
        flags.append("PACK_SIZE_UNAVAILABLE")
        pack_size = 1

    moqs = [o.supplier_moq for o in orders if o.supplier_moq is not None and o.supplier_moq > 0]
    supplier_moq = max(moqs) if moqs else None
    if supplier_moq is None:
        flags.append("SUPPLIER_MOQ_UNAVAILABLE")
    net_need = uncovered
    quantity_before_pack = max(net_need, supplier_moq or 0.0)
    if supplier_moq is not None and supplier_moq > net_need:
        flags.append("MOQ_INCREASED_QUANTITY")
    rounding = config.rounding_and_pack_policy
    order_multiple = 1
    op_fn = getattr(repo, "get_branch_orderpoints", None)
    if callable(op_fn):
        ops = op_fn(branch_id=target.branch_id, medicine_id=target.medicine_id)
        if ops and ops[0].order_multiple > 1:
            order_multiple = int(ops[0].order_multiple)
            flags.append("M7_ORDER_MULTIPLE_APPLIED")
    effective_pack = lcm(max(1, int(pack_size)), max(1, int(order_multiple)))
    purchase_quantity = _round_up_pack(quantity_before_pack, effective_pack, rounding.pack_size_rounding_mode.value)
    if purchase_quantity < net_need:
        purchase_quantity = _round_up_pack(net_need, effective_pack, "round_up_to_pack")
    if purchase_quantity <= 0.0:
        return None

    expected_need_date = None
    if target.average_daily_demand is None:
        flags.append("DEMAND_UNAVAILABLE")
    elif target.average_daily_demand > 0:
        days = int(target.effective_available_stock / target.average_daily_demand)
        expected_need_date = as_of + timedelta(days=max(0, days))
    else:
        flags.append("ZERO_DEMAND_NO_NEED_DATE")

    trace = CalculationTrace(
        inputs={"branch_id": target.branch_id, "medicine_id": target.medicine_id, "as_of": as_of.isoformat(), "initial_uncovered_quantity": uncovered, "timely_open_po_quantity": timely_po, "n3_effective_available_stock": target.effective_available_stock, "pack_size": pack_size, "supplier_moq": supplier_moq, "arrival_horizon_days": horizon},
        steps=["Used N4 uncovered quantity as the purchase need after transfers.", "Did not subtract timely open POs again because N3 already included them in effective_available_stock.", f"Net purchase need = {net_need:.4f}.", f"Applied MOQ before pack rounding: {quantity_before_pack:.4f}.", f"Final purchase quantity = {purchase_quantity:.4f}.", f"Expected need date = {expected_need_date.isoformat() if expected_need_date else 'None'}.",],
        assumptions=["No supplier or price is invented; this result is quantity-only.", "Open POs already counted by N3 are not counted again in N5.", f"Pack rounding mode is {rounding.pack_size_rounding_mode.value} ({rounding.pack_size_rounding_mode.status})."],
        rejected_alternatives=rejected,
    )
    manual = bool(supplier_moq is not None or flags or target.data_quality_flags)
    reason = f"Purchase need after transfers is {net_need:.2f}; proposed quantity is {purchase_quantity:.2f}."
    return PurchaseCalculationResult(branch_id=target.branch_id, medicine_id=target.medicine_id, snapshot_at=target.snapshot_at, algorithm_version=target.algorithm_version, initial_uncovered_quantity=uncovered, timely_open_po_quantity=timely_po, net_purchase_need=net_need, purchase_quantity=purchase_quantity, pack_size=pack_size, supplier_moq=supplier_moq, expected_need_date=expected_need_date, data_quality_flags=list(dict.fromkeys(flags + target.data_quality_flags)), requires_manual_review=manual, calculation_trace=trace, reason=reason)


def to_purchase_recommendation(result: PurchaseCalculationResult, target: SurplusDeficitResult) -> RecommendationContract:
    """Convert a positive N5 result to the shared recommendation contract."""
    if result.purchase_quantity <= 0:
        raise ValueError("Cannot create a purchase recommendation with zero quantity")
    return RecommendationContract(
        recommendation_id=f"PUR-{result.branch_id}-{result.medicine_id}-{result.snapshot_at.date().isoformat()}",
        branch_id=result.branch_id, medicine_id=result.medicine_id, type=RecommendationType.PURCHASE,
        requested_quantity=result.purchase_quantity, proposed_sources=[], uncovered_quantity=result.purchase_quantity,
        calculation=CalculationSummary(average_daily_demand=target.average_daily_demand or 0.0, days_of_cover=None, target_stock=target.target_stock or 0.0),
        snapshot_at=result.snapshot_at, algorithm_version=result.algorithm_version,
        requires_manual_review=result.requires_manual_review, calculation_trace=result.calculation_trace,
        reason=result.reason,
    )
