from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

import pytest

from pharmacy_ai.algorithms import DemandAverageResult, SurplusDeficitResult, optimize_transfer
from pharmacy_ai.config import load_policy_config
from pharmacy_ai.contracts import CalculationTrace, RecommendationType
from pharmacy_ai.data_access import InventoryBatch, Medicine

AS_OF = date(2026, 12, 1)


def n2(branch: str, med: str = "M", add: float = 2.0, target: float = 20.0, stock: float = 0.0) -> DemandAverageResult:
    return DemandAverageResult(
        branch_id=branch, medicine_id=med, snapshot_at=datetime.combine(AS_OF, datetime.max.time(), tzinfo=timezone.utc),
        algorithm_version="1.0-test", demand_window_days=30, stockout_handling_mode="exclude_stockout_days",
        valid_days=30, stockout_days=0, total_units_sold=60, average_daily_demand=add, available_stock=stock,
        days_of_cover=stock / add if add else None, lead_time_days=3, lead_time_stock=add * 3,
        safety_stock=add * 5, target_stock=target, retention_stock=add * 2, daily_std_dev=0,
        coefficient_of_variation=0, volatility_level="LOW", is_reliable=True,
        calculation_trace=CalculationTrace(), reason="fixture",
    )


def n3(branch: str, *, surplus: float, stock: float = 30.0, deficit: float = 10.0, target: float = 20.0, med: str = "M") -> SurplusDeficitResult:
    return SurplusDeficitResult(
        branch_id=branch, medicine_id=med, snapshot_at=datetime.combine(AS_OF, datetime.max.time(), tzinfo=timezone.utc),
        algorithm_version="1.0-test", average_daily_demand=2, target_stock=target, retention_stock=10,
        base_available_stock=stock, incoming_transfer_quantity=0, open_purchase_order_quantity=0,
        outgoing_transfer_quantity=0, effective_available_stock=stock, deficit=deficit, surplus=surplus,
        is_valid_for_recommendation=True, is_valid_source=surplus > 0, calculation_trace=CalculationTrace(), reason="fixture",
    )


class Repo:
    def __init__(self, batches, medicines=None):
        self.batches = batches
        self.medicines = medicines or [Medicine(medicine_id="M", name="Medicine", pack_size=1)]
    def get_medicines(self): return list(self.medicines)
    def get_batches(self, branch_id=None, medicine_id=None):
        return [b for b in self.batches if (branch_id is None or b.branch_id == branch_id) and (medicine_id is None or b.medicine_id == medicine_id)]


def batch(batch_id, branch, expiry, quantity, received_days=0, status="AVAILABLE"):
    return InventoryBatch(batch_id=batch_id, branch_id=branch, medicine_id="M", batch_number=batch_id, quantity=quantity, expiry_date=expiry, status=status, received_at=datetime.now(timezone.utc) - timedelta(days=received_days))


def test_fefo_and_full_transfer_from_one_source():
    repo = Repo([batch("late", "S1", AS_OF + timedelta(days=120), 20), batch("early", "S1", AS_OF + timedelta(days=40), 10)])
    rec = optimize_transfer(n3("T", surplus=0, stock=0, deficit=20), [n3("S1", surplus=20, stock=30)], repo, load_policy_config(), AS_OF)
    assert rec.type == RecommendationType.TRANSFER
    assert rec.uncovered_quantity == 0
    assert [(x.batch_id, x.quantity) for x in rec.proposed_sources] == [("early", 10), ("late", 10)]


def test_multisource_split_respects_max_sources_and_uncovered_quantity():
    batches = [batch("a", "S1", AS_OF + timedelta(days=120), 8), batch("b", "S2", AS_OF + timedelta(days=120), 8), batch("c", "S3", AS_OF + timedelta(days=120), 20)]
    rec = optimize_transfer(n3("T", surplus=0, stock=0, deficit=30, target=30), [n3("S1", surplus=8, stock=18), n3("S2", surplus=8, stock=18), n3("S3", surplus=20, stock=30)], Repo(batches), load_policy_config(), AS_OF)
    assert len({x.branch_id for x in rec.proposed_sources}) <= 3
    assert sum(x.quantity for x in rec.proposed_sources) <= rec.requested_quantity
    assert rec.uncovered_quantity == pytest.approx(rec.requested_quantity - sum(x.quantity for x in rec.proposed_sources))


def test_insufficient_shelf_life_is_rejected_and_purchase_needed():
    repo = Repo([batch("soon", "S1", AS_OF + timedelta(days=20), 20)])
    rec = optimize_transfer(n3("T", surplus=0, stock=0, deficit=20, target=20), [n3("S1", surplus=20, stock=20)], repo, load_policy_config(), AS_OF)
    assert rec.type == RecommendationType.PURCHASE
    assert rec.proposed_sources == []
    assert rec.uncovered_quantity == 20
    assert rec.requires_manual_review is True


def test_invalid_target_demand_is_blocked():
    target = n2("T")
    target = target.model_copy(update={"average_daily_demand": None, "target_stock": None, "retention_stock": None})
    # N4 receives N3, whose missing targets must block optimization.
    invalid = n3("T", surplus=0).model_copy(update={"is_valid_for_recommendation": False, "target_stock": None, "retention_stock": None})
    with pytest.raises(ValueError, match="unavailable"):
        optimize_transfer(invalid, [], Repo([]), load_policy_config(), AS_OF)
