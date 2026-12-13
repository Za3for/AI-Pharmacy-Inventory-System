"""N3: deterministic effective stock, deficit, and surplus calculations."""
from __future__ import annotations
from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Any
from pydantic import BaseModel, ConfigDict, Field
from pharmacy_ai.config import PolicyConfig
from pharmacy_ai.contracts.schemas import CalculationTrace
from pharmacy_ai.data_access.models import ConfirmedTransfer, InventoryBatch, OpenPurchaseOrder
from pharmacy_ai.data_access.repository import InventoryReadRepository
from .demand_average import DemandAverageResult

class SurplusDeficitResult(BaseModel):
    model_config = ConfigDict(frozen=True)
    branch_id: str = Field(min_length=1)
    medicine_id: str = Field(min_length=1)
    snapshot_at: datetime
    algorithm_version: str = Field(min_length=1)
    average_daily_demand: float | None = Field(default=None, ge=0.0)
    target_stock: float | None = Field(default=None, ge=0.0)
    retention_stock: float | None = Field(default=None, ge=0.0)
    base_available_stock: float = Field(ge=0.0)
    incoming_transfer_quantity: float = Field(ge=0.0)
    open_purchase_order_quantity: float = Field(ge=0.0)
    outgoing_transfer_quantity: float = Field(ge=0.0)
    effective_available_stock: float = Field(ge=0.0)
    deficit: float | None = Field(default=None, ge=0.0)
    surplus: float | None = Field(default=None, ge=0.0)
    is_valid_for_recommendation: bool
    is_valid_source: bool
    data_quality_flags: list[str] = Field(default_factory=list)
    calculation_trace: CalculationTrace
    reason: str = Field(min_length=1)

def _base_stock(batches: list[InventoryBatch], as_of: date, statuses: set[str]) -> float:
    return sum(b.unreserved_quantity for b in batches if b.quantity > 0 and b.unreserved_quantity > 0 and b.status in statuses and b.expiry_date > as_of)

def _in_window(expected: date | None, as_of: date, horizon: int) -> bool:
    return expected is not None and as_of <= expected <= as_of + timedelta(days=horizon)

def _incoming(transfers: list[ConfirmedTransfer], branch_id: str, medicine_id: str, as_of: date, horizon: int) -> tuple[float, list[dict[str, Any]], list[str]]:
    total, accepted, rejected = 0.0, [], []
    for t in transfers:
        if t.destination_branch_id != branch_id or t.medicine_id != medicine_id: continue
        if t.quantity <= 0: rejected.append(f"{t.transfer_id}: non-positive quantity")
        elif t.expected_arrival_date is None: rejected.append(f"{t.transfer_id}: missing expected_arrival_date")
        elif not _in_window(t.expected_arrival_date, as_of, horizon): rejected.append(f"{t.transfer_id}: expected arrival outside horizon")
        else:
            total += t.quantity
            accepted.append({"transfer_id": t.transfer_id, "quantity": t.quantity, "expected_arrival_date": t.expected_arrival_date.isoformat(), "status": t.status})
    return total, accepted, rejected

def _outgoing(transfers: list[ConfirmedTransfer], batches: list[InventoryBatch], branch_id: str, medicine_id: str) -> tuple[float, list[dict[str, Any]], list[str]]:
    reserved = {b.batch_id: b.reserved_quantity for b in batches}; used: defaultdict[str, float] = defaultdict(float)
    total, accepted, rejected = 0.0, [], []
    for t in transfers:
        if t.source_branch_id != branch_id or t.medicine_id != medicine_id: continue
        if t.quantity <= 0: rejected.append(f"{t.transfer_id}: non-positive quantity"); continue
        offset = 0.0
        if t.batch_id in reserved:
            offset = min(t.quantity, max(0.0, reserved[t.batch_id] - used[t.batch_id])); used[t.batch_id] += offset
        net = max(0.0, t.quantity - offset); total += net
        accepted.append({"transfer_id": t.transfer_id, "quantity": t.quantity, "batch_id": t.batch_id, "reservation_offset": offset, "net_deduction": net, "status": t.status})
    return total, accepted, rejected

def _purchase_orders(orders: list[OpenPurchaseOrder], branch_id: str, medicine_id: str, as_of: date, horizon: int) -> tuple[float, list[dict[str, Any]], list[str]]:
    total, accepted, rejected = 0.0, [], []
    for po in orders:
        if po.branch_id != branch_id or po.medicine_id != medicine_id: continue
        remaining = po.remaining_quantity
        if remaining <= 0: rejected.append(f"{po.purchase_order_id}: no remaining quantity")
        elif po.expected_arrival_date is None: rejected.append(f"{po.purchase_order_id}: missing expected_arrival_date")
        elif not _in_window(po.expected_arrival_date, as_of, horizon): rejected.append(f"{po.purchase_order_id}: expected arrival outside horizon")
        else:
            total += remaining
            accepted.append({"purchase_order_id": po.purchase_order_id, "remaining_quantity": remaining, "expected_arrival_date": po.expected_arrival_date.isoformat(), "status": po.status})
    return total, accepted, rejected

def _calculate_surplus_deficit_from_data(
    demand_result: DemandAverageResult,
    batches: list[InventoryBatch],
    transfers: list[ConfirmedTransfer],
    orders: list[OpenPurchaseOrder],
    config: PolicyConfig,
    as_of: date,
) -> SurplusDeficitResult:
    branch_id, medicine_id = demand_result.branch_id, demand_result.medicine_id
    inv = config.inventory_policy; horizon = inv.open_po_max_arrival_days.value
    base = _base_stock(batches, as_of, set(config.batch_status_rules.transferable_statuses.value))
    incoming, in_rows, in_rejected = _incoming(transfers, branch_id, medicine_id, as_of, horizon)
    outgoing, out_rows, out_rejected = _outgoing(transfers, batches, branch_id, medicine_id)
    po, po_rows, po_rejected = _purchase_orders(orders, branch_id, medicine_id, as_of, horizon)
    include_in = inv.count_confirmed_incoming_transfers_as_effective_stock.value; include_out = inv.count_confirmed_outgoing_transfers_as_deduction.value; include_po = inv.count_open_purchase_orders_as_effective_stock.value
    counted_in = incoming if include_in else 0.0; counted_out = outgoing if include_out else 0.0; counted_po = po if include_po else 0.0
    effective = max(0.0, base + counted_in + counted_po - counted_out)
    source_on_hand = max(0.0, base - counted_out)
    flags = list(demand_result.data_quality_flags)
    valid = demand_result.average_daily_demand is not None and demand_result.target_stock is not None and demand_result.retention_stock is not None
    if not valid:
        flags.append("DEMAND_UNAVAILABLE")
        deficit = surplus = None
    else:
        deficit = max(0.0, demand_result.target_stock - effective)
        if getattr(demand_result, "has_consumption_spike", False):
            surplus = 0.0
        else:
            surplus = 0.0 if deficit > 0.0 else max(0.0, source_on_hand - demand_result.retention_stock)
    rejected = ([{"kind": "incoming_transfer", "reason": x} for x in in_rejected] + [{"kind": "purchase_order", "reason": x} for x in po_rejected] + [{"kind": "outgoing_transfer", "reason": x} for x in out_rejected])
    if getattr(demand_result, "has_consumption_spike", False):
        rejected.append({"kind": "spike_freeze", "reason": "SPIKE_FREEZE_SOURCE_BLOCKED: unusual consumption spike freezes outgoing transfers."})
    trace = CalculationTrace(inputs={"branch_id": branch_id, "medicine_id": medicine_id, "as_of": as_of.isoformat(), "base_available_stock": base, "source_on_hand_stock": source_on_hand, "incoming_transfer_quantity": incoming, "open_purchase_order_quantity": po, "outgoing_transfer_quantity": outgoing, "effective_available_stock": effective, "arrival_horizon_days": horizon}, steps=["Summed positive, unreserved, non-expired transferable batches.", f"Effective stock = {base:.4f} + {counted_in:.4f} + {counted_po:.4f} - {counted_out:.4f} = {effective:.4f}.", f"Source on-hand stock = max(0, {base:.4f} - {counted_out:.4f}) = {source_on_hand:.4f}.", "Deficit = max(0, target_stock - effective_available_stock).", "Interim source rule: surplus = 0 when deficit > 0, else max(0, source_on_hand - retention_stock).", f"Accepted incoming transfers: {len(in_rows)}; outgoing considered: {len(out_rows)}; accepted POs: {len(po_rows)}."], assumptions=["Repository transfer/PO methods are read-only semantic views.", f"Arrival horizon is {horizon} days ({inv.open_po_max_arrival_days.status}).", f"Count flags: incoming={include_in}, outgoing={include_out}, open_po={include_po}.", "Interim policy: branches with deficit > 0 cannot act as sources, and source capacity uses on-hand stock only.", "A matching batch reservation offsets an outgoing transfer once to prevent double deduction.", "An outgoing transfer without a matching batch reservation is deducted in full."], rejected_alternatives=rejected)
    reason = "Deficit and surplus were not calculated because N2 did not provide reliable demand targets." if not valid else f"Effective stock={effective:.2f}; deficit={deficit:.2f}; surplus={surplus:.2f}; retention stock={demand_result.retention_stock:.2f}."
    return SurplusDeficitResult(branch_id=branch_id, medicine_id=medicine_id, snapshot_at=demand_result.snapshot_at, algorithm_version=demand_result.algorithm_version, average_daily_demand=demand_result.average_daily_demand, target_stock=demand_result.target_stock, retention_stock=demand_result.retention_stock, base_available_stock=base, incoming_transfer_quantity=incoming, open_purchase_order_quantity=po, outgoing_transfer_quantity=outgoing, effective_available_stock=effective, deficit=deficit, surplus=surplus, is_valid_for_recommendation=valid, is_valid_source=bool(valid and deficit is not None and deficit <= 0.0 and surplus is not None and surplus > 0.0), data_quality_flags=list(dict.fromkeys(flags)), calculation_trace=trace, reason=reason)


def calculate_surplus_deficit(demand_result: DemandAverageResult, repo: InventoryReadRepository, config: PolicyConfig, as_of: date) -> SurplusDeficitResult:
    """Calculate N3 metrics for one N2 result using read-only repository calls."""
    branch_id, medicine_id = demand_result.branch_id, demand_result.medicine_id
    batches = repo.get_batches(branch_id=branch_id, medicine_id=medicine_id)
    transfers = repo.get_confirmed_transfers(branch_id=branch_id, medicine_id=medicine_id)
    orders = repo.get_open_purchase_orders(branch_id=branch_id, medicine_id=medicine_id)
    return _calculate_surplus_deficit_from_data(demand_result, batches, transfers, orders, config, as_of)


def calculate_all_surplus_deficit(demand_results: list[DemandAverageResult], repo: InventoryReadRepository, config: PolicyConfig, as_of: date) -> list[SurplusDeficitResult]:
    """Calculate N3 results in stable branch/medicine order using 3 bulk queries instead of 3*N queries."""
    if not demand_results:
        return []
    batches_by_key: defaultdict[tuple[str, str], list[InventoryBatch]] = defaultdict(list)
    for b in repo.get_batches():
        batches_by_key[(b.branch_id, b.medicine_id)].append(b)
    transfers_by_key: defaultdict[tuple[str, str], list[ConfirmedTransfer]] = defaultdict(list)
    for t in repo.get_confirmed_transfers():
        transfers_by_key[(t.source_branch_id, t.medicine_id)].append(t)
        if t.destination_branch_id != t.source_branch_id:
            transfers_by_key[(t.destination_branch_id, t.medicine_id)].append(t)
    orders_by_key: defaultdict[tuple[str, str], list[OpenPurchaseOrder]] = defaultdict(list)
    for po in repo.get_open_purchase_orders():
        orders_by_key[(po.branch_id, po.medicine_id)].append(po)
    return sorted(
        (
            _calculate_surplus_deficit_from_data(
                r,
                batches_by_key[(r.branch_id, r.medicine_id)],
                transfers_by_key[(r.branch_id, r.medicine_id)],
                orders_by_key[(r.branch_id, r.medicine_id)],
                config,
                as_of,
            )
            for r in demand_results
        ),
        key=lambda r: (r.branch_id, r.medicine_id),
    )
