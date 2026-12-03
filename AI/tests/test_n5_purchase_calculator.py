from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from pharmacy_ai.algorithms import (
    SurplusDeficitResult,
    calculate_purchase_recommendation,
    to_purchase_recommendation,
)
from pharmacy_ai.config import load_policy_config
from pharmacy_ai.contracts import CalculationTrace, RecommendationType
from pharmacy_ai.data_access import Medicine, OpenPurchaseOrder

AS_OF = date(2026, 12, 1)


def target(*, deficit=20.0, effective=10.0, add=2.0, target=30.0):
    return SurplusDeficitResult(
        branch_id="BR-1", medicine_id="M", snapshot_at=datetime.combine(AS_OF, datetime.max.time(), tzinfo=timezone.utc),
        algorithm_version="1.0-test", average_daily_demand=add, target_stock=target, retention_stock=10,
        base_available_stock=effective, incoming_transfer_quantity=0, open_purchase_order_quantity=0,
        outgoing_transfer_quantity=0, effective_available_stock=effective, deficit=deficit, surplus=0,
        is_valid_for_recommendation=True, is_valid_source=False, calculation_trace=CalculationTrace(), reason="fixture",
    )


class Repo:
    def __init__(self, orders=None, pack_size=10):
        self.orders = orders or []
        self.medicine = Medicine(medicine_id="M", name="Medicine", pack_size=pack_size)
    def get_open_purchase_orders(self, branch_id=None, medicine_id=None): return list(self.orders)
    def get_medicines(self): return [self.medicine]


def test_uncovered_need_is_rounded_and_po_is_not_double_subtracted():
    po = OpenPurchaseOrder(purchase_order_id="PO-1", branch_id="BR-1", medicine_id="M", ordered_quantity=5, expected_arrival_date=AS_OF + timedelta(days=3), status="ORDERED")
    result = calculate_purchase_recommendation(target(deficit=20, effective=10), None, Repo([po]), load_policy_config(), AS_OF)
    assert result is not None
    assert result.initial_uncovered_quantity == 20
    assert result.timely_open_po_quantity == 5
    assert result.net_purchase_need == 20
    assert result.purchase_quantity == 20
    assert "OPEN_PO_ALREADY_INCLUDED_IN_N3" in result.data_quality_flags


def test_transfer_uncovered_quantity_drives_purchase_and_contract():
    result = calculate_purchase_recommendation(target(deficit=20), None, Repo([], pack_size=1), load_policy_config(), AS_OF)
    assert result is not None
    recommendation = to_purchase_recommendation(result, target(deficit=20))
    assert recommendation.type == RecommendationType.PURCHASE
    assert recommendation.requested_quantity == 20
    assert recommendation.proposed_sources == []


def test_late_and_missing_po_are_not_treated_as_timely_supply():
    orders = [
        OpenPurchaseOrder(purchase_order_id="LATE", branch_id="BR-1", medicine_id="M", ordered_quantity=5, expected_arrival_date=AS_OF + timedelta(days=30), status="ORDERED"),
        OpenPurchaseOrder(purchase_order_id="UNKNOWN", branch_id="BR-1", medicine_id="M", ordered_quantity=5, expected_arrival_date=None, status="ORDERED"),
    ]
    result = calculate_purchase_recommendation(target(deficit=7), None, Repo(orders, pack_size=1), load_policy_config(), AS_OF)
    assert result is not None
    assert result.timely_open_po_quantity == 0
    assert "LATE_OPEN_PO_EXCLUDED" in result.data_quality_flags
    assert "MISSING_PO_ARRIVAL_DATE" in result.data_quality_flags
    assert result.requires_manual_review is True


def test_no_purchase_recommendation_when_transfer_covers_need():
    transfer = to_purchase_recommendation  # keep test explicit that N5 emits no purchase object
    class Covered:
        uncovered_quantity = 0.0
    assert calculate_purchase_recommendation(target(deficit=10), Covered(), Repo(), load_policy_config(), AS_OF) is None
