from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from pharmacy_ai.algorithms import (
    SurplusDeficitResult,
    calculate_surplus_deficit,
)
from pharmacy_ai.config import load_policy_config
from pharmacy_ai.contracts.schemas import CalculationTrace
from pharmacy_ai.data_access import (
    ConfirmedTransfer,
    CsvDataRepository,
    InventoryBatch,
    OpenPurchaseOrder,
)
from pharmacy_ai.algorithms import DemandAverageResult

AS_OF = date(2026, 12, 1)


def _n2(branch: str = "BR-1", medicine: str = "MED-X", *, add=2.0, target=28.0, retention=14.0) -> DemandAverageResult:
    return DemandAverageResult(
        branch_id=branch, medicine_id=medicine,
        snapshot_at=datetime.combine(AS_OF, datetime.min.time(), tzinfo=timezone.utc),
        algorithm_version="1.0.0-test", demand_window_days=30,
        stockout_handling_mode="exclude_stockout_days", valid_days=30,
        stockout_days=0, total_units_sold=60.0, average_daily_demand=add,
        available_stock=0.0, days_of_cover=0.0 if add else None,
        lead_time_days=3, lead_time_stock=6.0 if add else 0.0,
        safety_stock=10.0 if add else 0.0, target_stock=target,
        retention_stock=retention, daily_std_dev=0.0,
        coefficient_of_variation=0.0, volatility_level="LOW",
        is_reliable=True, calculation_trace=CalculationTrace(), reason="test",
    )


def test_g6_counts_on_time_incoming_and_po_but_excludes_late_po() -> None:
    repo = CsvDataRepository(Path(__file__).parents[1] / "data" / "synthetic")
    result = calculate_surplus_deficit(_n2(medicine="MED-G6"), repo, load_policy_config(), AS_OF)
    assert result.base_available_stock == 8.0
    assert result.incoming_transfer_quantity == 10.0
    assert result.open_purchase_order_quantity == 6.0
    assert result.effective_available_stock == 24.0
    assert result.deficit == 4.0
    assert result.surplus == 0.0
    assert result.is_valid_source is False
    assert any("PO-G6-LATE" in item["reason"] for item in result.calculation_trace.rejected_alternatives)


def test_expired_batches_are_not_available_and_retention_is_protected() -> None:
    class Repo:
        def get_batches(self, branch_id=None, medicine_id=None):
            return [
                InventoryBatch(batch_id="expired", branch_id="BR-1", medicine_id="MED-X", batch_number="E", quantity=100, expiry_date=AS_OF - timedelta(days=1), status="AVAILABLE"),
                InventoryBatch(batch_id="ok", branch_id="BR-1", medicine_id="MED-X", batch_number="O", quantity=20, expiry_date=AS_OF + timedelta(days=30), status="AVAILABLE"),
            ]
        def get_confirmed_transfers(self, branch_id=None, medicine_id=None, statuses=None): return []
        def get_open_purchase_orders(self, branch_id=None, medicine_id=None): return []

    result = calculate_surplus_deficit(_n2(), Repo(), load_policy_config(), AS_OF)
    assert result.base_available_stock == 20.0
    assert result.effective_available_stock == 20.0
    assert result.deficit == 8.0
    assert result.surplus == 0.0
    assert result.is_valid_source is False


def test_reserved_outgoing_transfer_is_not_deducted_twice() -> None:
    class Repo:
        def get_batches(self, branch_id=None, medicine_id=None):
            return [InventoryBatch(batch_id="B", branch_id="BR-1", medicine_id="MED-X", batch_number="1", quantity=50, reserved_quantity=10, expiry_date=AS_OF + timedelta(days=30), status="AVAILABLE")]
        def get_confirmed_transfers(self, branch_id=None, medicine_id=None, statuses=None):
            return [ConfirmedTransfer(transfer_id="T", source_branch_id="BR-1", destination_branch_id="BR-2", medicine_id="MED-X", batch_id="B", quantity=10, status="IN_TRANSIT", expected_arrival_date=AS_OF + timedelta(days=2))]
        def get_open_purchase_orders(self, branch_id=None, medicine_id=None): return []

    result = calculate_surplus_deficit(_n2(), Repo(), load_policy_config(), AS_OF)
    assert result.base_available_stock == 40.0
    assert result.outgoing_transfer_quantity == 0.0
    assert result.effective_available_stock == 40.0


def test_missing_n2_targets_blocks_recommendation() -> None:
    class Repo:
        def get_batches(self, branch_id=None, medicine_id=None): return []
        def get_confirmed_transfers(self, branch_id=None, medicine_id=None, statuses=None): return []
        def get_open_purchase_orders(self, branch_id=None, medicine_id=None): return []

    result = calculate_surplus_deficit(_n2(add=None, target=None, retention=None), Repo(), load_policy_config(), AS_OF)
    assert result.deficit is None and result.surplus is None
    assert result.is_valid_for_recommendation is False
    assert "DEMAND_UNAVAILABLE" in result.data_quality_flags
