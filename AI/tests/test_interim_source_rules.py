"""Tests for Fix #4: interim source rules (no deficit>0 source, on-hand only capacity)."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

import pytest

from pharmacy_ai.algorithms import DemandAverageResult, calculate_surplus_deficit
from pharmacy_ai.config import load_policy_config
from pharmacy_ai.contracts import CalculationTrace
from pharmacy_ai.data_access import ConfirmedTransfer, InventoryBatch, OpenPurchaseOrder

AS_OF = date(2026, 12, 1)
SNAP = datetime.combine(AS_OF, datetime.max.time(), tzinfo=timezone.utc)


class _Repo:
    def __init__(self, batches, transfers=None, orders=None):
        self._batches = batches
        self._transfers = transfers or []
        self._orders = orders or []

    def get_branches(self):
        return []

    def get_medicines(self):
        return []

    def get_batches(self, branch_id=None, medicine_id=None):
        return [b for b in self._batches if b.branch_id == branch_id and b.medicine_id == medicine_id]

    def get_sales_history(self, start_date=None, end_date=None, branch_id=None, medicine_id=None):
        return []

    def get_inventory_transactions(self, start_at=None, end_at=None, branch_id=None, medicine_id=None):
        return []

    def get_confirmed_transfers(self, branch_id=None, medicine_id=None, statuses=None):
        return self._transfers

    def get_open_purchase_orders(self, branch_id=None, medicine_id=None):
        return self._orders


def _demand(branch: str, stock: float, add: float = 2.0) -> DemandAverageResult:
    return DemandAverageResult(
        branch_id=branch, medicine_id="M", snapshot_at=SNAP, algorithm_version="1.0.0",
        demand_window_days=30, stockout_handling_mode="exclude_stockout_days",
        valid_days=30, stockout_days=0, total_units_sold=add * 30,
        average_daily_demand=add, available_stock=stock, days_of_cover=stock / add,
        lead_time_days=3, lead_time_stock=add * 3, safety_stock=add * 5,
        target_stock=add * 14, retention_stock=add * 7,
        daily_std_dev=0.0, coefficient_of_variation=0.0, volatility_level="LOW",
        is_reliable=True, data_quality_flags=[], calculation_trace=CalculationTrace(), reason="fixture",
    )


def test_branch_with_deficit_cannot_be_source() -> None:
    cfg = load_policy_config()
    batch = InventoryBatch(
        batch_id="B1", branch_id="BR-2", medicine_id="M", batch_number="L1",
        quantity=24.0, expiry_date=AS_OF + timedelta(days=90), status="AVAILABLE",
    )
    res = calculate_surplus_deficit(_demand("BR-2", 24.0, add=2.0), _Repo([batch]), cfg, AS_OF)
    assert res.deficit == pytest.approx(4.0)
    assert res.surplus == pytest.approx(0.0)
    assert res.is_valid_source is False


def test_in_transit_and_open_po_do_not_inflate_source_surplus() -> None:
    cfg = load_policy_config()
    batch = InventoryBatch(
        batch_id="B1", branch_id="BR-2", medicine_id="M", batch_number="L1",
        quantity=10.0, expiry_date=AS_OF + timedelta(days=90), status="AVAILABLE",
    )
    in_tr = ConfirmedTransfer(
        transfer_id="TR-1", source_branch_id="BR-1", destination_branch_id="BR-2",
        medicine_id="M", quantity=15.0, status="IN_TRANSIT",
        expected_arrival_date=AS_OF + timedelta(days=2),
    )
    open_po = OpenPurchaseOrder(
        purchase_order_id="PO-1", branch_id="BR-2", medicine_id="M",
        ordered_quantity=10.0, status="ORDERED",
        expected_arrival_date=AS_OF + timedelta(days=3),
    )
    # on_hand=10 < retention=14, even though effective=35 > target=28 -> surplus MUST be 0
    res = calculate_surplus_deficit(_demand("BR-2", 10.0, add=2.0), _Repo([batch], [in_tr], [open_po]), cfg, AS_OF)
    assert res.effective_available_stock == pytest.approx(35.0)
    assert res.deficit == pytest.approx(0.0)
    assert res.surplus == pytest.approx(0.0)
    assert res.is_valid_source is False
