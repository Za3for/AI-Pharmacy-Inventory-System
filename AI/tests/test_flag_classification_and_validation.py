"""Tests for Fix #2: blocking vs informational flags, MANUAL_REVIEW_REQUIRED, and constraint metrics."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from pharmacy_ai.agents import (
    DecisionStatus,
    ValidationStatus,
    decide_inventory_action,
    explain_validation,
    generate_monitoring_alerts,
    validate_decision,
)
from pharmacy_ai.algorithms import DemandAverageResult, SurplusDeficitResult
from pharmacy_ai.config import load_policy_config
from pharmacy_ai.contracts import AlertType, CalculationTrace
from pharmacy_ai.contracts.pipeline import InventoryPipelineResult
from pharmacy_ai.data_access import InventoryBatch, Medicine, OpenPurchaseOrder
from pharmacy_ai.evaluation.metrics import constraint_pass_metrics

AS_OF = date(2026, 12, 1)
SNAP = datetime.combine(AS_OF, datetime.max.time(), tzinfo=timezone.utc)


class _Repo:
    def __init__(self, batches=None, orders=None):
        self._batches = batches or []
        self._orders = orders or []

    def get_branches(self):
        return []

    def get_medicines(self):
        return [Medicine(medicine_id="M", name="M", pack_size=1)]

    def get_batches(self, branch_id=None, medicine_id=None):
        return [
            b for b in self._batches
            if (branch_id is None or b.branch_id == branch_id)
            and (medicine_id is None or b.medicine_id == medicine_id)
        ]

    def get_sales_history(self, start_date=None, end_date=None, branch_id=None, medicine_id=None):
        return []

    def get_inventory_transactions(self, start_at=None, end_at=None, branch_id=None, medicine_id=None):
        return []

    def get_confirmed_transfers(self, branch_id=None, medicine_id=None, statuses=None):
        return []

    def get_open_purchase_orders(self, branch_id=None, medicine_id=None):
        return [
            p for p in self._orders
            if (branch_id is None or p.branch_id == branch_id)
            and (medicine_id is None or p.medicine_id == medicine_id)
        ]


def _demand(branch="T", stock=5.0, add=2.0, flags=None, reliable=True):
    return DemandAverageResult(
        branch_id=branch, medicine_id="M", snapshot_at=SNAP, algorithm_version="1.0.0",
        demand_window_days=30, stockout_handling_mode="exclude_stockout_days",
        valid_days=30, stockout_days=0, total_units_sold=add * 30,
        average_daily_demand=add, available_stock=stock,
        days_of_cover=(stock / add if add > 0 else None),
        lead_time_days=3, lead_time_stock=add * 3, safety_stock=add * 5,
        target_stock=add * 14, retention_stock=add * 7,
        daily_std_dev=0.0, coefficient_of_variation=(0.0 if add > 0 else None),
        volatility_level=("NONE" if add == 0 else "LOW"),
        is_reliable=reliable, data_quality_flags=flags or [],
        calculation_trace=CalculationTrace(), reason="fixture",
    )


def _n3(branch="T", stock=5.0, deficit=15.0, surplus=0.0, flags=None):
    return SurplusDeficitResult(
        branch_id=branch, medicine_id="M", snapshot_at=SNAP, algorithm_version="1.0.0",
        average_daily_demand=2.0, target_stock=28.0, retention_stock=14.0,
        base_available_stock=stock, incoming_transfer_quantity=0.0,
        open_purchase_order_quantity=0.0, outgoing_transfer_quantity=0.0,
        effective_available_stock=stock, deficit=deficit, surplus=surplus,
        is_valid_for_recommendation=True, is_valid_source=surplus > 0,
        data_quality_flags=flags or [], calculation_trace=CalculationTrace(), reason="fixture",
    )


def test_zero_demand_is_no_action_and_emits_no_data_quality_alert() -> None:
    cfg = load_policy_config()
    d = _demand(branch="BR-1", stock=5.0, add=0.0, flags=["ZERO_DEMAND", "NO_SALES_HISTORY"])
    s = _n3(branch="BR-1", stock=5.0, deficit=0.0, surplus=5.0, flags=["ZERO_DEMAND", "NO_SALES_HISTORY"])

    alerts = generate_monitoring_alerts([d], [s], [], cfg, AS_OF)
    assert AlertType.DATA_QUALITY not in {a.alert_type for a in alerts}

    dec = decide_inventory_action(d, s, [], _Repo(), cfg, AS_OF)
    assert dec.status == DecisionStatus.NO_ACTION
    assert dec.requires_manual_review is False
    assert "ZERO_DEMAND" in dec.data_quality_flags

    val = validate_decision(dec, s, [], _Repo(), cfg, AS_OF)
    assert val.status == ValidationStatus.VALIDATED


def test_high_volatility_proceeds_with_transfer_without_blocking() -> None:
    cfg = load_policy_config()
    batch = InventoryBatch(
        batch_id="B-S", branch_id="S", medicine_id="M", batch_number="L1",
        quantity=20.0, expiry_date=AS_OF + timedelta(days=90), status="AVAILABLE",
    )
    repo = _Repo(batches=[batch])
    d = _demand(branch="T", stock=8.0, add=2.0, flags=["HIGH_VOLATILITY"])
    target = _n3(branch="T", stock=8.0, deficit=20.0, surplus=0.0, flags=["HIGH_VOLATILITY"])
    source = _n3(branch="S", stock=34.0, deficit=0.0, surplus=20.0)

    dec = decide_inventory_action(d, target, [source], repo, cfg, AS_OF)
    assert dec.status == DecisionStatus.TRANSFER
    assert "HIGH_VOLATILITY" in dec.data_quality_flags

    val = validate_decision(dec, target, [source], repo, cfg, AS_OF)
    assert val.status == ValidationStatus.VALIDATED


def test_manual_review_recommendation_returns_manual_review_required_and_passes_constraints() -> None:
    cfg = load_policy_config()
    batch = InventoryBatch(
        batch_id="B-S", branch_id="S", medicine_id="M", batch_number="L1",
        quantity=5.0, expiry_date=AS_OF + timedelta(days=90), status="AVAILABLE",
    )
    repo = _Repo(batches=[batch])
    d = _demand(branch="T", stock=8.0, add=2.0)
    target = _n3(branch="T", stock=8.0, deficit=20.0, surplus=0.0)
    source = _n3(branch="S", stock=19.0, deficit=0.0, surplus=5.0)

    dec = decide_inventory_action(d, target, [source], repo, cfg, AS_OF)
    assert dec.status == DecisionStatus.TRANSFER_AND_PURCHASE
    assert dec.requires_manual_review is True

    val = validate_decision(dec, target, [source], repo, cfg, AS_OF)
    assert val.status == ValidationStatus.MANUAL_REVIEW_REQUIRED
    assert val.violations == []
    assert val.recommendation is not None
    assert "manual review" in explain_validation(val).lower()

    pipeline = InventoryPipelineResult(
        snapshot_at=SNAP, algorithm_version=cfg.algorithm_version,
        demand=d, target=target, sources=[source], decision=dec, validation=val,
    )
    metrics = constraint_pass_metrics([pipeline])
    assert metrics["constraint_pass_rate"].value == 1.0
    assert metrics["constraint_pass_rate"].passed is True
