from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from pharmacy_ai.agents import generate_monitoring_alerts
from pharmacy_ai.algorithms import DemandAverageResult, SurplusDeficitResult
from pharmacy_ai.config import load_policy_config
from pharmacy_ai.contracts import AlertSeverity, AlertType, CalculationTrace
from pharmacy_ai.data_access import InventoryBatch

AS_OF = date(2026, 12, 1)


def demand(branch="BR-1", med="M", stock=5.0, flags=None, add=2.0):
    return DemandAverageResult(branch_id=branch, medicine_id=med, snapshot_at=datetime.combine(AS_OF, datetime.max.time(), tzinfo=timezone.utc), algorithm_version="1.0-test", demand_window_days=30, stockout_handling_mode="exclude_stockout_days", valid_days=30, stockout_days=0, total_units_sold=60, average_daily_demand=add, available_stock=stock, days_of_cover=stock / add if add else None, lead_time_days=3, lead_time_stock=6, safety_stock=10, target_stock=20, retention_stock=10, daily_std_dev=0, coefficient_of_variation=0, volatility_level="LOW", is_reliable=not bool(flags), data_quality_flags=flags or [], calculation_trace=CalculationTrace(), reason="fixture")


def n3(branch="BR-1", med="M", stock=5.0, deficit=15.0, surplus=0.0, flags=None):
    return SurplusDeficitResult(branch_id=branch, medicine_id=med, snapshot_at=datetime.combine(AS_OF, datetime.max.time(), tzinfo=timezone.utc), algorithm_version="1.0-test", average_daily_demand=2, target_stock=20, retention_stock=10, base_available_stock=stock, incoming_transfer_quantity=0, open_purchase_order_quantity=0, outgoing_transfer_quantity=0, effective_available_stock=stock, deficit=deficit, surplus=surplus, is_valid_for_recommendation=True, is_valid_source=surplus > 0, data_quality_flags=flags or [], calculation_trace=CalculationTrace(), reason="fixture")


def batch(batch_id, expiry, quantity=10, status="AVAILABLE"):
    return InventoryBatch(batch_id=batch_id, branch_id="BR-1", medicine_id="M", batch_number=batch_id, quantity=quantity, expiry_date=expiry, status=status)


def test_monitoring_emits_shortage_surplus_expiry_and_quality_alerts():
    d = demand(stock=5, flags=["INSUFFICIENT_VALID_DAYS"])
    s = n3(stock=25, deficit=0, surplus=15, flags=["DEMAND_REVIEW"])
    batches = [batch("EXPIRED", AS_OF - timedelta(days=1)), batch("SOON", AS_OF + timedelta(days=30)), batch("ZERO", AS_OF + timedelta(days=1), quantity=0)]
    alerts = generate_monitoring_alerts([d], [s], batches, load_policy_config(), AS_OF)
    kinds = {a.alert_type for a in alerts}
    assert AlertType.SURPLUS in kinds
    assert AlertType.NEAR_EXPIRY in kinds
    assert AlertType.EXPIRED_STOCK in kinds
    assert AlertType.DATA_QUALITY in kinds
    assert AlertType.SHORTAGE not in kinds
    assert all(a.snapshot_at.tzinfo is not None and a.algorithm_version for a in alerts)
    assert "ZERO" not in {a.batch_id for a in alerts if a.batch_id}


def test_stockout_and_shortage_severity_and_batch_ids():
    d = demand(stock=0)
    s = n3(stock=0, deficit=20, surplus=0)
    alerts = generate_monitoring_alerts([d], [s], [], load_policy_config(), AS_OF)
    by_type = {a.alert_type: a for a in alerts}
    assert by_type[AlertType.STOCKOUT].severity == AlertSeverity.HIGH
    assert by_type[AlertType.SHORTAGE].severity == AlertSeverity.HIGH
    assert by_type[AlertType.SHORTAGE].metrics["deficit"] == 20


def test_alerts_are_deterministic_and_deduplicated():
    d = demand(stock=5)
    s = n3(stock=5, deficit=15)
    batches = [batch("SOON", AS_OF + timedelta(days=30))]
    first = generate_monitoring_alerts([d, d], [s, s], batches + batches, load_policy_config(), AS_OF)
    second = generate_monitoring_alerts([d], [s], batches, load_policy_config(), AS_OF)
    assert [a.model_dump_json() for a in first] == [a.model_dump_json() for a in second]
    assert len({a.alert_id for a in first}) == len(first)
    assert all(a.calculation_trace.steps for a in first)
