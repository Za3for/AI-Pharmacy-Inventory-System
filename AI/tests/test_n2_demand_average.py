"""Unit and golden tests for N2: demand_average module."""

from __future__ import annotations

import json
from collections.abc import Sequence
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

from pharmacy_ai.algorithms import (
    VolatilityLevel,
    calculate_all_demand_metrics,
    calculate_demand_metrics,
    evaluate_demand_alerts,
)
from pharmacy_ai.config import (
    AllocationRankingWeightsConfig,
    BatchStatusRulesConfig,
    ConfigParam,
    DemandPolicyConfig,
    ExpiryAndTransferPolicyConfig,
    InventoryPolicyConfig,
    PolicyConfig,
    RoundingAndPackPolicyConfig,
)
from pharmacy_ai.contracts import AlertSeverity, AlertType
from pharmacy_ai.data_access import (
    Branch,
    ConfirmedTransfer,
    CsvDataRepository,
    InventoryBatch,
    InventoryTransaction,
    Medicine,
    OpenPurchaseOrder,
    SaleRecord,
)
from pharmacy_ai.synthetic import generate_synthetic_dataset

AS_OF = date(2026, 12, 1)
GOLDEN_PATH = Path(__file__).resolve().parent / "golden" / "golden_expectations.json"


def _make_pinned_config(
    *,
    stockout_mode: str = "exclude_stockout_days",
    fallback_lookback_days: int | None = None,
    day_boundary_timezone: str = "UTC",
    min_valid_sales_days: int = 7,
) -> PolicyConfig:
    meta = {"status": "pinned test fixture", "todo": "N/A"}
    return PolicyConfig(
        algorithm_version="1.0.0-test",
        demand=DemandPolicyConfig(
            demand_window_days=ConfigParam(value=30, **meta),
            min_valid_sales_days=ConfigParam(value=min_valid_sales_days, **meta),
            fallback_lookback_days=ConfigParam(value=fallback_lookback_days, **meta),
            stockout_handling_mode=ConfigParam(value=stockout_mode, **meta),
            day_boundary_timezone=ConfigParam(value=day_boundary_timezone, **meta),
            volatility_moderate_cv_threshold=ConfigParam(value=0.5, **meta),
            volatility_high_cv_threshold=ConfigParam(value=1.0, **meta),
        ),
        inventory_policy=InventoryPolicyConfig(
            default_lead_time_days=ConfigParam(value=3, **meta),
            branch_lead_time_overrides_days=ConfigParam(value={}, **meta),
            branch_pair_lead_time_overrides_days=ConfigParam(value={}, **meta),
            safety_stock_days=ConfigParam(value=5, **meta),
            cycle_cover_days=ConfigParam(value=6, **meta),
            retention_stock_days=ConfigParam(value=7, **meta),
            count_confirmed_incoming_transfers_as_effective_stock=ConfigParam(value=True, **meta),
            count_confirmed_outgoing_transfers_as_deduction=ConfigParam(value=True, **meta),
            count_open_purchase_orders_as_effective_stock=ConfigParam(value=True, **meta),
            open_po_max_arrival_days=ConfigParam(value=14, **meta),
        ),
        expiry_and_transfer=ExpiryAndTransferPolicyConfig(
            near_expiry_alert_days=ConfigParam(value=60, **meta),
            min_remaining_shelf_life_on_arrival_days=ConfigParam(value=30, **meta),
            min_transfer_quantity=ConfigParam(value=1, **meta),
            max_sources_per_transfer=ConfigParam(value=3, **meta),
        ),
        rounding_and_pack_policy=RoundingAndPackPolicyConfig(
            respect_medicine_pack_size=ConfigParam(value=True, **meta),
            pack_size_rounding_mode=ConfigParam(value="round_up_to_pack", **meta),
            allow_fractional_units=ConfigParam(value=False, **meta),
        ),
        allocation_ranking_weights=AllocationRankingWeightsConfig(
            weight_transferable_surplus=ConfigParam(value=0.3, **meta),
            weight_post_transfer_coverage=ConfigParam(value=0.3, **meta),
            weight_expiry_urgency_fefo=ConfigParam(value=0.25, **meta),
            weight_lead_time=ConfigParam(value=0.15, **meta),
        ),
        batch_status_rules=BatchStatusRulesConfig(
            transferable_statuses=ConfigParam(value=["AVAILABLE"], **meta),
            non_transferable_statuses=ConfigParam(
                value=["EXPIRED", "INVALID", "RESERVED", "UNAVAILABLE", "QUARANTINED"],
                **meta,
            ),
        ),
    )


class _InMemoryRepo:
    """Minimal read-only in-memory repository with call counters for single-pass checks."""

    def __init__(
        self,
        branches: list[Branch],
        medicines: list[Medicine],
        batches: list[InventoryBatch],
        sales: list[SaleRecord],
        transactions: list[InventoryTransaction],
    ) -> None:
        self._branches = branches
        self._medicines = medicines
        self._batches = batches
        self._sales = sales
        self._transactions = transactions
        self.calls: dict[str, int] = {
            "get_branches": 0,
            "get_medicines": 0,
            "get_batches": 0,
            "get_sales_history": 0,
            "get_inventory_transactions": 0,
        }

    def get_branches(self) -> list[Branch]:
        self.calls["get_branches"] += 1
        return list(self._branches)

    def get_medicines(self) -> list[Medicine]:
        self.calls["get_medicines"] += 1
        return list(self._medicines)

    def get_batches(
        self, branch_id: str | None = None, medicine_id: str | None = None
    ) -> list[InventoryBatch]:
        self.calls["get_batches"] += 1
        return [
            b
            for b in self._batches
            if (branch_id is None or b.branch_id == branch_id)
            and (medicine_id is None or b.medicine_id == medicine_id)
        ]

    def get_sales_history(
        self,
        start_date: date | None = None,
        end_date: date | None = None,
        branch_id: str | None = None,
        medicine_id: str | None = None,
    ) -> list[SaleRecord]:
        self.calls["get_sales_history"] += 1
        return [
            s
            for s in self._sales
            if (branch_id is None or s.branch_id == branch_id)
            and (medicine_id is None or s.medicine_id == medicine_id)
            and (start_date is None or s.sale_date >= start_date)
            and (end_date is None or s.sale_date <= end_date)
        ]

    def get_inventory_transactions(
        self,
        start_at: datetime | None = None,
        end_at: datetime | None = None,
        branch_id: str | None = None,
        medicine_id: str | None = None,
    ) -> list[InventoryTransaction]:
        self.calls["get_inventory_transactions"] += 1
        return [
            t
            for t in self._transactions
            if (branch_id is None or t.branch_id == branch_id)
            and (medicine_id is None or t.medicine_id == medicine_id)
            and (start_at is None or t.transaction_at >= start_at)
            and (end_at is None or t.transaction_at <= end_at)
        ]

    def get_confirmed_transfers(
        self,
        branch_id: str | None = None,
        medicine_id: str | None = None,
        statuses: Sequence[str] | None = None,
    ) -> list[ConfirmedTransfer]:
        return []

    def get_open_purchase_orders(
        self, branch_id: str | None = None, medicine_id: str | None = None
    ) -> list[OpenPurchaseOrder]:
        return []


def test_golden_expectations_n2_match_hand_computed(tmp_path: Path) -> None:
    data_dir, _ = generate_synthetic_dataset(tmp_path / "data", tmp_path / "eval", as_of=AS_OF, seed=42)
    repo = CsvDataRepository(data_dir)
    cfg = _make_pinned_config()

    all_results = calculate_all_demand_metrics(repo, cfg, as_of=AS_OF)
    by_key = {(r.branch_id, r.medicine_id): r for r in all_results}
    expected_snapshot = datetime.combine(AS_OF, time(23, 59, 59), tzinfo=ZoneInfo("UTC"))
    assert all(r.snapshot_at == expected_snapshot for r in all_results)

    golden = json.loads(GOLDEN_PATH.read_text(encoding="utf-8"))["scenarios"]
    for med_id, scenario in golden.items():
        for branch_id, exp in scenario["branches"].items():
            res = by_key[(branch_id, med_id)]
            assert res.valid_days == exp["valid_days"]
            assert res.stockout_days == exp["stockout_days"]
            assert res.average_daily_demand == pytest.approx(exp["average_daily_demand"])
            if exp["days_of_cover"] is None:
                assert res.days_of_cover is None
            elif med_id == "MED-G6" and branch_id == "BR-1":
                assert res.days_of_cover == pytest.approx(exp["days_of_cover_on_hand"])
            else:
                assert res.days_of_cover == pytest.approx(exp["days_of_cover"])
            assert res.target_stock == pytest.approx(exp["target_stock"])
            assert res.retention_stock == pytest.approx(exp["retention_stock"])


def test_steady_zero_and_volatile_demand_profiles(tmp_path: Path) -> None:
    data_dir, _ = generate_synthetic_dataset(tmp_path / "data", tmp_path / "eval", as_of=AS_OF, seed=42)
    repo = CsvDataRepository(data_dir)
    cfg = _make_pinned_config()

    # Steady: MED-G1 BR-1
    steady = calculate_demand_metrics("BR-1", "MED-G1", repo, cfg, as_of=AS_OF)
    assert steady.daily_std_dev == pytest.approx(0.0)
    assert steady.coefficient_of_variation == pytest.approx(0.0)
    assert steady.volatility_level == VolatilityLevel.LOW
    assert steady.is_reliable is True

    # Zero demand: MED-G4 BR-1
    zero = calculate_demand_metrics("BR-1", "MED-G4", repo, cfg, as_of=AS_OF)
    assert zero.average_daily_demand == pytest.approx(0.0)
    assert zero.days_of_cover is None
    assert zero.daily_std_dev == pytest.approx(0.0)
    assert zero.coefficient_of_variation is None
    assert zero.volatility_level == VolatilityLevel.NONE
    assert "ZERO_DEMAND" in zero.data_quality_flags

    # Volatile: alternating 0 and 20 sales over 30 days
    branches = [Branch(branch_id="BR-1", name="Main")]
    medicines = [Medicine(medicine_id="MED-VOL", name="Volatile")]
    batches = [
        InventoryBatch(
            batch_id="B-1", branch_id="BR-1", medicine_id="MED-VOL",
            batch_number="L1", quantity=100.0, expiry_date=AS_OF + timedelta(days=90), status="AVAILABLE",
        )
    ]
    txs = [
        InventoryTransaction(
            transaction_id="TX-0", branch_id="BR-1", medicine_id="MED-VOL", batch_id="B-1",
            transaction_at=datetime.combine(AS_OF - timedelta(days=40), time(0, 0), tzinfo=timezone.utc),
            transaction_type="OPENING_BALANCE", quantity_delta=100.0, balance_after=100.0,
        )
    ]
    sales = [
        SaleRecord(
            sale_id=f"S-{i}", branch_id="BR-1", medicine_id="MED-VOL",
            sale_date=AS_OF - timedelta(days=i), quantity_sold=20.0 if i % 5 == 0 else 0.0,
        )
        for i in range(30)
    ]
    vol_repo = _InMemoryRepo(branches, medicines, batches, sales, txs)
    vol = calculate_demand_metrics("BR-1", "MED-VOL", vol_repo, cfg, as_of=AS_OF)
    assert vol.coefficient_of_variation is not None and vol.coefficient_of_variation >= 1.0
    assert vol.volatility_level == VolatilityLevel.HIGH
    assert "HIGH_VOLATILITY" in vol.data_quality_flags


def test_stockout_modes_and_prewindow_carry_forward(tmp_path: Path) -> None:
    data_dir, _ = generate_synthetic_dataset(tmp_path / "data", tmp_path / "eval", as_of=AS_OF, seed=42)
    repo = CsvDataRepository(data_dir)

    # MED-G5 BR-1 has 8 stockout days inferred from pre-window B-G5-PRE hitting 0 at as_of - 30
    cfg_excl = _make_pinned_config(stockout_mode="exclude_stockout_days")
    res_excl = calculate_demand_metrics("BR-1", "MED-G5", repo, cfg_excl, as_of=AS_OF)
    assert res_excl.stockout_days == 8
    assert res_excl.valid_days == 22
    assert res_excl.average_daily_demand == pytest.approx(64.0 / 22.0)

    cfg_all = _make_pinned_config(stockout_mode="include_all_days")
    res_all = calculate_demand_metrics("BR-1", "MED-G5", repo, cfg_all, as_of=AS_OF)
    assert res_all.stockout_days == 8
    assert res_all.valid_days == 30
    assert res_all.average_daily_demand == pytest.approx(64.0 / 30.0)


def test_incomplete_data_none_add_alerts_and_fallback_window() -> None:
    branches = [Branch(branch_id="BR-1", name="Main")]
    medicines = [Medicine(medicine_id="MED-INC", name="Incomplete")]
    batches = [
        InventoryBatch(
            batch_id="B-1", branch_id="BR-1", medicine_id="MED-INC",
            batch_number="L1", quantity=0.0, expiry_date=AS_OF + timedelta(days=90), status="AVAILABLE",
        )
    ]

    # Case A: 0 valid days -> ADD=None + HIGH STOCKOUT alert + DATA_QUALITY alert
    txs_zero = [
        InventoryTransaction(
            transaction_id="TX-0", branch_id="BR-1", medicine_id="MED-INC", batch_id="B-1",
            transaction_at=datetime.combine(AS_OF - timedelta(days=35), time(0, 0), tzinfo=timezone.utc),
            transaction_type="SALE", quantity_delta=-5.0, balance_after=0.0,
        )
    ]
    repo_zero = _InMemoryRepo(branches, medicines, batches, [], txs_zero)
    res_none = calculate_demand_metrics("BR-1", "MED-INC", repo_zero, _make_pinned_config(), as_of=AS_OF)
    assert res_none.valid_days == 0
    assert res_none.average_daily_demand is None
    assert res_none.days_of_cover is None
    assert res_none.target_stock is None
    assert res_none.daily_std_dev is None
    assert res_none.coefficient_of_variation is None
    assert res_none.volatility_level == VolatilityLevel.UNKNOWN
    assert res_none.is_reliable is False
    assert "NO_VALID_DAYS" in res_none.data_quality_flags

    alerts = evaluate_demand_alerts(res_none)
    assert any(a.alert_type == AlertType.STOCKOUT and a.severity == AlertSeverity.HIGH for a in alerts)
    assert any(a.alert_type == AlertType.DATA_QUALITY for a in alerts)

    # Case B: valid_days == 1 (< 2) -> std_dev=None, volatility=UNKNOWN; fallback_lookback_days rescues it
    txs_one = [
        InventoryTransaction(
            transaction_id="TX-PRE", branch_id="BR-1", medicine_id="MED-INC", batch_id="B-1",
            transaction_at=datetime.combine(AS_OF - timedelta(days=50), time(0, 0), tzinfo=timezone.utc),
            transaction_type="OPENING_BALANCE", quantity_delta=20.0, balance_after=20.0,
        ),
        InventoryTransaction(
            transaction_id="TX-OUT", branch_id="BR-1", medicine_id="MED-INC", batch_id="B-1",
            transaction_at=datetime.combine(AS_OF - timedelta(days=28), time(12, 0), tzinfo=timezone.utc),
            transaction_type="SALE", quantity_delta=-20.0, balance_after=0.0,
        ),
    ]
    sales_one = [
        SaleRecord(
            sale_id="S-OLD", branch_id="BR-1", medicine_id="MED-INC",
            sale_date=AS_OF - timedelta(days=40), quantity_sold=4.0,
        ),
        SaleRecord(
            sale_id="S-IN", branch_id="BR-1", medicine_id="MED-INC",
            sale_date=AS_OF - timedelta(days=29), quantity_sold=2.0,
        ),
    ]
    repo_one = _InMemoryRepo(branches, medicines, batches, sales_one, txs_one)
    res_one = calculate_demand_metrics("BR-1", "MED-INC", repo_one, _make_pinned_config(), as_of=AS_OF)
    assert res_one.valid_days == 1
    assert res_one.daily_std_dev is None
    assert res_one.coefficient_of_variation is None
    assert res_one.volatility_level == VolatilityLevel.UNKNOWN
    assert res_one.is_reliable is False
    assert "INSUFFICIENT_VALID_DAYS" in res_one.data_quality_flags

    cfg_fb = _make_pinned_config(fallback_lookback_days=60)
    res_fb = calculate_demand_metrics("BR-1", "MED-INC", repo_one, cfg_fb, as_of=AS_OF)
    assert res_fb.demand_window_days == 60
    assert "FALLBACK_WINDOW_USED" in res_fb.data_quality_flags
    assert res_fb.valid_days > 1

    # Case C: missing ledger history -> NO_LEDGER_HISTORY flag without crash
    repo_no_tx = _InMemoryRepo(branches, medicines, batches, sales_one, [])
    res_no_tx = calculate_demand_metrics("BR-1", "MED-INC", repo_no_tx, _make_pinned_config(), as_of=AS_OF)
    assert "NO_LEDGER_HISTORY" in res_no_tx.data_quality_flags
    assert res_no_tx.valid_days == 30


def test_window_boundaries_future_rows_and_is_cancelled_only() -> None:
    branches = [Branch(branch_id="BR-1", name="Main")]
    medicines = [Medicine(medicine_id="MED-B", name="Boundary")]
    batches = [
        InventoryBatch(
            batch_id="B-1", branch_id="BR-1", medicine_id="MED-B",
            batch_number="L1", quantity=50.0, expiry_date=AS_OF + timedelta(days=90), status="AVAILABLE",
        )
    ]
    # Single pre-window opening balance at as_of - 45 carries forward across days with no ledger entries
    txs = [
        InventoryTransaction(
            transaction_id="TX-INIT", branch_id="BR-1", medicine_id="MED-B", batch_id="B-1",
            transaction_at=datetime.combine(AS_OF - timedelta(days=45), time(8, 0), tzinfo=timezone.utc),
            transaction_type="OPENING_BALANCE", quantity_delta=50.0, balance_after=50.0,
        ),
        # Future transaction dropping balance to 0 must be ignored
        InventoryTransaction(
            transaction_id="TX-FUT", branch_id="BR-1", medicine_id="MED-B", batch_id="B-1",
            transaction_at=datetime.combine(AS_OF + timedelta(days=1), time(9, 0), tzinfo=timezone.utc),
            transaction_type="SALE", quantity_delta=-50.0, balance_after=0.0,
        ),
    ]
    sales = [
        # as_of - 30 is OUTSIDE 30-day window -> EXCLUDED
        SaleRecord(sale_id="S-OUT", branch_id="BR-1", medicine_id="MED-B", sale_date=AS_OF - timedelta(days=30), quantity_sold=100.0),
        # as_of - 29 is INSIDE 30-day window -> INCLUDED
        SaleRecord(sale_id="S-IN1", branch_id="BR-1", medicine_id="MED-B", sale_date=AS_OF - timedelta(days=29), quantity_sold=15.0),
        # sale_status="CANCELLED" with is_cancelled=False MUST still count (is_cancelled only rule)
        SaleRecord(
            sale_id="S-IN2", branch_id="BR-1", medicine_id="MED-B", sale_date=AS_OF - timedelta(days=5),
            quantity_sold=15.0, is_cancelled=False, sale_status="CANCELLED",
        ),
        # Future sale > as_of -> IGNORED
        SaleRecord(sale_id="S-FUT", branch_id="BR-1", medicine_id="MED-B", sale_date=AS_OF + timedelta(days=1), quantity_sold=999.0),
    ]
    repo = _InMemoryRepo(branches, medicines, batches, sales, txs)
    res = calculate_demand_metrics("BR-1", "MED-B", repo, _make_pinned_config(), as_of=AS_OF)
    assert res.stockout_days == 0
    assert res.valid_days == 30
    assert res.total_units_sold == pytest.approx(30.0)
    assert res.average_daily_demand == pytest.approx(1.0)


def test_single_pass_fetching_determinism_and_non_mutation() -> None:
    branches = [
        Branch(branch_id="BR-1", name="Main"),
        Branch(branch_id="BR-2", name="North"),
    ]
    medicines = [
        Medicine(medicine_id="M-1", name="Med 1"),
        Medicine(medicine_id="M-2", name="Med 2"),
    ]
    batches = [
        InventoryBatch(
            batch_id="B-1", branch_id="BR-1", medicine_id="M-1",
            batch_number="L1", quantity=10.0, expiry_date=AS_OF + timedelta(days=60), status="AVAILABLE",
        )
    ]
    sales = [
        SaleRecord(sale_id="S-1", branch_id="BR-1", medicine_id="M-1", sale_date=AS_OF, quantity_sold=6.0)
    ]
    txs = [
        InventoryTransaction(
            transaction_id="T-1", branch_id="BR-1", medicine_id="M-1", batch_id="B-1",
            transaction_at=datetime.combine(AS_OF - timedelta(days=40), time(0, 0), tzinfo=timezone.utc),
            transaction_type="OPENING_BALANCE", quantity_delta=16.0, balance_after=16.0,
        )
    ]
    repo = _InMemoryRepo(branches, medicines, batches, sales, txs)
    cfg = _make_pinned_config()

    run1 = calculate_all_demand_metrics(repo, cfg, as_of=AS_OF)
    assert repo.calls == {
        "get_branches": 1,
        "get_medicines": 1,
        "get_batches": 1,
        "get_sales_history": 1,
        "get_inventory_transactions": 1,
    }
    run2 = calculate_all_demand_metrics(repo, cfg, as_of=AS_OF)
    assert [r.model_dump_json() for r in run1] == [r.model_dump_json() for r in run2]
    assert len(branches) == 2 and len(sales) == 1
