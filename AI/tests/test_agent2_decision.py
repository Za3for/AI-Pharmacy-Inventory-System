from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from pharmacy_ai.agents import DecisionStatus, decide_inventory_action
from pharmacy_ai.algorithms import DemandAverageResult, SurplusDeficitResult
from pharmacy_ai.config import load_policy_config
from pharmacy_ai.contracts import CalculationTrace
from pharmacy_ai.data_access import InventoryBatch, Medicine

AS_OF = date(2026, 12, 1)


def demand(branch="T"):
    return DemandAverageResult(branch_id=branch, medicine_id="M", snapshot_at=datetime.combine(AS_OF, datetime.max.time(), tzinfo=timezone.utc), algorithm_version="1.0-test", demand_window_days=30, stockout_handling_mode="exclude_stockout_days", valid_days=30, stockout_days=0, total_units_sold=60, average_daily_demand=2, available_stock=10, days_of_cover=5, lead_time_days=3, lead_time_stock=6, safety_stock=10, target_stock=20, retention_stock=10, daily_std_dev=0, coefficient_of_variation=0, volatility_level="LOW", is_reliable=True, calculation_trace=CalculationTrace(), reason="fixture")


def n3(branch, deficit, stock, surplus, *, version="1.0-test"):
    return SurplusDeficitResult(branch_id=branch, medicine_id="M", snapshot_at=datetime.combine(AS_OF, datetime.max.time(), tzinfo=timezone.utc), algorithm_version=version, average_daily_demand=2, target_stock=20, retention_stock=10, base_available_stock=stock, incoming_transfer_quantity=0, open_purchase_order_quantity=0, outgoing_transfer_quantity=0, effective_available_stock=stock, deficit=deficit, surplus=surplus, is_valid_for_recommendation=True, is_valid_source=surplus > 0, calculation_trace=CalculationTrace(), reason="fixture")


class Repo:
    def __init__(self, batches): self.batches = batches
    def get_medicines(self): return [Medicine(medicine_id="M", name="Medicine", pack_size=1)]
    def get_batches(self, branch_id=None, medicine_id=None): return [b for b in self.batches if (branch_id is None or b.branch_id == branch_id) and (medicine_id is None or b.medicine_id == medicine_id)]
    def get_open_purchase_orders(self, branch_id=None, medicine_id=None): return []


def b(branch, quantity):
    return InventoryBatch(batch_id=f"B-{branch}", branch_id=branch, medicine_id="M", batch_number="1", quantity=quantity, expiry_date=AS_OF + timedelta(days=120), status="AVAILABLE")


def test_no_action_does_not_create_zero_recommendation():
    result = decide_inventory_action(demand(), n3("T", 0, 20, 0), [], Repo([]), load_policy_config(), AS_OF)
    assert result.status == DecisionStatus.NO_ACTION
    assert result.recommendation is None


def test_transfer_only_when_n4_covers_deficit():
    result = decide_inventory_action(demand(), n3("T", 10, 10, 0), [n3("S", 0, 20, 10)], Repo([b("S", 10)]), load_policy_config(), AS_OF)
    assert result.status == DecisionStatus.TRANSFER
    assert result.recommendation is not None
    assert result.recommendation.proposed_sources
    assert result.purchase_recommendation is None


def test_partial_transfer_invokes_n5_and_returns_combined_decision():
    result = decide_inventory_action(demand(), n3("T", 10, 10, 0), [n3("S", 0, 15, 5)], Repo([b("S", 5)]), load_policy_config(), AS_OF)
    assert result.status == DecisionStatus.TRANSFER_AND_PURCHASE
    assert result.transfer_recommendation is not None
    assert result.purchase_recommendation is not None
    assert result.recommendation is not None
    assert result.purchase_recommendation.requested_quantity == 5


def test_snapshot_mismatch_blocks_automatic_decision():
    bad = n3("T", 10, 10, 0).model_copy(update={"snapshot_at": datetime(2026, 12, 2, 23, 59, 59, tzinfo=timezone.utc)})
    result = decide_inventory_action(demand(), bad, [], Repo([]), load_policy_config(), AS_OF)
    assert result.status == DecisionStatus.MANUAL_REVIEW_REQUIRED
    assert result.recommendation is None
    assert "SNAPSHOT_MISMATCH" in result.data_quality_flags
