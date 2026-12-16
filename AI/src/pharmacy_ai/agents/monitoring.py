"""Agent 1: deterministic, read-only inventory monitoring alerts."""
from __future__ import annotations

from datetime import date
from pharmacy_ai.algorithms.demand_average import DemandAverageResult
from pharmacy_ai.algorithms.surplus_deficit import SurplusDeficitResult
from pharmacy_ai.config import PolicyConfig
from pharmacy_ai.contracts.schemas import (
    AlertContract,
    AlertSeverity,
    AlertType,
    CalculationTrace,
    partition_data_quality_flags,
)
from pharmacy_ai.data_access.models import InventoryBatch


def _trace(branch_id: str, medicine_id: str, as_of: date, steps: list[str], assumptions: list[str], **inputs: object) -> CalculationTrace:
    return CalculationTrace(inputs={"branch_id": branch_id, "medicine_id": medicine_id, "as_of": as_of.isoformat(), **inputs}, steps=steps, assumptions=assumptions)


def _alert(result: DemandAverageResult, alert_type: AlertType, severity: AlertSeverity, current: float, threshold: float, reason: str, trace: CalculationTrace, *, batch_id: str | None = None, metrics: dict | None = None, manual: bool = False) -> AlertContract:
    suffix = f"-{batch_id}" if batch_id else ""
    return AlertContract(alert_id=f"ALT-{result.branch_id}-{result.medicine_id}-{alert_type.value}{suffix}", branch_id=result.branch_id, medicine_id=result.medicine_id, batch_id=batch_id, alert_type=alert_type, severity=severity, current_quantity=max(0.0, current), threshold_value=max(0.0, threshold), metrics=metrics or {}, snapshot_at=result.snapshot_at, algorithm_version=result.algorithm_version, requires_manual_review=manual, calculation_trace=trace, reason=reason)


def generate_monitoring_alerts(
    demand_results: list[DemandAverageResult],
    surplus_deficit_results: list[SurplusDeficitResult],
    batches: list[InventoryBatch],
    config: PolicyConfig,
    as_of: date,
    criticality_by_medicine: dict[str, int] | None = None,
    liquidity_by_branch: dict[str, dict[str, float]] | None = None,
) -> list[AlertContract]:
    """Generate stable Agent 1 alerts without mutating inputs."""
    n3_by_key = {(r.branch_id, r.medicine_id): r for r in surplus_deficit_results}
    batches_by_key: dict[tuple[str, str], list[InventoryBatch]] = {}
    for batch in batches:
        batches_by_key.setdefault((batch.branch_id, batch.medicine_id), []).append(batch)
    crit_map = criticality_by_medicine or {}
    alerts: list[AlertContract] = []
    near_days = config.expiry_and_transfer.near_expiry_alert_days.value
    for demand in sorted(demand_results, key=lambda r: (r.branch_id, r.medicine_id)):
        criticality = int(crit_map.get(demand.medicine_id, 1))
        med_near_days = max(near_days, 45) if criticality >= 3 else near_days
        n3 = n3_by_key.get((demand.branch_id, demand.medicine_id))
        if n3 is not None and n3.deficit is not None and n3.deficit > 0:
            if criticality >= 3:
                severity = AlertSeverity.CRITICAL
            else:
                severity = AlertSeverity.HIGH if n3.effective_available_stock <= 0 else AlertSeverity.WARNING
            trace = _trace(demand.branch_id, demand.medicine_id, as_of, [f"N3 deficit={n3.deficit:.4f}.", f"Effective stock={n3.effective_available_stock:.4f}; target stock={n3.target_stock:.4f}.", f"Medicine criticality={criticality}."], ["N3 is the source of deficit and effective stock."], deficit=n3.deficit, effective_available_stock=n3.effective_available_stock, criticality=criticality)
            alerts.append(_alert(demand, AlertType.SHORTAGE, severity, n3.effective_available_stock, n3.target_stock or 0.0, "Effective stock is below target stock.", trace, metrics={"deficit": n3.deficit, "target_stock": n3.target_stock, "criticality": criticality}))
        stockout = demand.available_stock <= 0 or (n3 is not None and n3.base_available_stock <= 0)
        if stockout:
            trace = _trace(demand.branch_id, demand.medicine_id, as_of, [f"N2 available_stock={demand.available_stock:.4f}.", f"N2 stockout_days={demand.stockout_days}."], ["Incoming transfers and purchase orders do not change current on-hand stockout status."], stockout_days=demand.stockout_days)
            alerts.append(_alert(demand, AlertType.STOCKOUT, AlertSeverity.HIGH, demand.available_stock, 0.0, "No currently usable on-hand stock is available at the snapshot.", trace, metrics={"stockout_days": demand.stockout_days, "average_daily_demand": demand.average_daily_demand}, manual=demand.average_daily_demand is None))
        if getattr(demand, "has_consumption_spike", False):
            ratio = float(demand.spike_ratio or 0.0)
            r3d = float(demand.recent_3d_add or 0.0)
            trace = _trace(demand.branch_id, demand.medicine_id, as_of, [f"Recent 3-day ADD={r3d:.2f} vs baseline ADD={demand.average_daily_demand or 0.0:.2f} ({ratio:.2f}x)."], ["Outgoing transfers from this branch are frozen during unusual consumption spikes."], recent_3d_add=r3d, spike_ratio=ratio)
            alerts.append(_alert(demand, AlertType.UNUSUAL_CONSUMPTION, AlertSeverity.WARNING, r3d, float(demand.average_daily_demand or 0.0) * 2.0, f"Unusual consumption spike ({ratio:.1f}x normal); outgoing transfers temporarily frozen.", trace, metrics={"recent_3d_add": r3d, "spike_ratio": ratio}))
        if n3 is not None and n3.surplus is not None and n3.surplus > 0:
            trace = _trace(demand.branch_id, demand.medicine_id, as_of, [f"N3 surplus={n3.surplus:.4f}.", f"Effective stock={n3.effective_available_stock:.4f}; retention stock={n3.retention_stock:.4f}."], ["N3 excludes non-transferable, expired, and reserved stock from source capacity."], surplus=n3.surplus)
            alerts.append(_alert(demand, AlertType.SURPLUS, AlertSeverity.INFO, n3.effective_available_stock, n3.retention_stock or 0.0, "Stock is above retention stock and may be transferable.", trace, metrics={"surplus": n3.surplus, "retention_stock": n3.retention_stock}))
        flags = list(dict.fromkeys(demand.data_quality_flags + (n3.data_quality_flags if n3 else [])))
        blocking_flags, _ = partition_data_quality_flags(flags)
        if blocking_flags:
            trace = _trace(demand.branch_id, demand.medicine_id, as_of, [f"Quality flags: {', '.join(blocking_flags)}."], ["Data-quality alerts do not modify source data.", "Informational flags such as ZERO_DEMAND do not raise DATA_QUALITY alerts."], data_quality_flags=blocking_flags)
            alerts.append(_alert(demand, AlertType.DATA_QUALITY, AlertSeverity.WARNING, float(demand.valid_days), float(demand.demand_window_days), "Demand or inventory data quality flags require review before automated recommendations.", trace, metrics={"data_quality_flags": blocking_flags}, manual=True))
        for batch in sorted(batches_by_key.get((demand.branch_id, demand.medicine_id), []), key=lambda b: (b.expiry_date, b.batch_id)):
            if batch.quantity <= 0:
                continue
            days_left = (batch.expiry_date - as_of).days
            if days_left <= 0:
                status_desc = "expires today" if days_left == 0 else f"expired {abs(days_left)} day(s) before snapshot"
                trace = _trace(demand.branch_id, demand.medicine_id, as_of, [f"Batch {batch.batch_id} {status_desc}."], ["Expired stock is excluded from N2/N3 usable and transferable stock."], batch_id=batch.batch_id, expiry_date=batch.expiry_date.isoformat())
                alerts.append(_alert(demand, AlertType.EXPIRED_STOCK, AlertSeverity.CRITICAL, batch.quantity, 0.0, "Batch is expired and must not be treated as transferable stock.", trace, batch_id=batch.batch_id, metrics={"expiry_date": batch.expiry_date.isoformat(), "days_until_expiry": days_left}, manual=True))
            elif days_left < 30:
                trace = _trace(demand.branch_id, demand.medicine_id, as_of, [f"Batch {batch.batch_id} has {days_left} day(s) remaining (<30d critical disposal risk)."], ["M7 3-tier expiry classification: <30 days is critical disposal/scrap risk."], batch_id=batch.batch_id, expiry_date=batch.expiry_date.isoformat())
                alerts.append(_alert(demand, AlertType.NEAR_EXPIRY, AlertSeverity.CRITICAL, batch.unreserved_quantity, 30.0, f"Critical expiration risk ({days_left}d left < 30d): immediate discount or disposal review.", trace, batch_id=batch.batch_id, metrics={"expiry_date": batch.expiry_date.isoformat(), "days_until_expiry": days_left, "criticality": criticality, "expiry_tier": "CRITICAL_DISPOSAL_RISK", "recommended_action": "URGENT_DISPOSAL_OR_DISCOUNT"}))
            elif days_left <= 90:
                trace = _trace(demand.branch_id, demand.medicine_id, as_of, [f"Batch {batch.batch_id} has {days_left} day(s) remaining (30-90d urgent transfer window)."], ["M7 3-tier expiry classification: 30-90 days triggers urgent transfer to fast-moving branch."], batch_id=batch.batch_id, expiry_date=batch.expiry_date.isoformat())
                alerts.append(_alert(demand, AlertType.NEAR_EXPIRY, AlertSeverity.HIGH, batch.unreserved_quantity, 90.0, f"Urgent transfer window ({days_left}d left, 30-90d): transfer to fast-moving branch.", trace, batch_id=batch.batch_id, metrics={"expiry_date": batch.expiry_date.isoformat(), "days_until_expiry": days_left, "criticality": criticality, "expiry_tier": "URGENT_TRANSFER_WINDOW", "recommended_action": "TRANSFER_TO_FAST_MOVING_BRANCH"}))
            elif days_left <= 180:
                trace = _trace(demand.branch_id, demand.medicine_id, as_of, [f"Batch {batch.batch_id} has {days_left} day(s) remaining (90-180d distributor return window)."], ["M7 3-tier expiry classification: 90-180 days is eligible for supplier/distributor return."], batch_id=batch.batch_id, expiry_date=batch.expiry_date.isoformat())
                alerts.append(_alert(demand, AlertType.NEAR_EXPIRY, AlertSeverity.INFO, batch.unreserved_quantity, 180.0, f"Distributor return window ({days_left}d left, 90-180d): eligible for supplier return.", trace, batch_id=batch.batch_id, metrics={"expiry_date": batch.expiry_date.isoformat(), "days_until_expiry": days_left, "criticality": criticality, "expiry_tier": "SUPPLIER_RETURN_WINDOW", "recommended_action": "RETURN_TO_DISTRIBUTOR"}))

    # M8 (P-26, P-27): Branch-level Liquidity Gap alert (overdue insurance claims + dead stock vs daily cash)
    if liquidity_by_branch:
        first_demand_by_branch: dict[str, DemandAverageResult] = {}
        for d in demand_results:
            first_demand_by_branch.setdefault(d.branch_id, d)
        for bid, liq in sorted(liquidity_by_branch.items()):
            anchor = first_demand_by_branch.get(bid)
            if anchor is None:
                continue
            avg_cash = float(liq.get("avg_daily_cash_egp") or 0.0)
            overdue_claims = float(liq.get("overdue_insurance_claims_egp") or 0.0)
            dead_val = float(liq.get("dead_stock_value_egp") or 0.0)
            tied_up = overdue_claims + dead_val
            threshold = max(avg_cash * 5.0, 5000.0)
            if tied_up > threshold and tied_up > 0.0:
                sev = AlertSeverity.CRITICAL if (avg_cash > 0 and tied_up > avg_cash * 10.0) else AlertSeverity.HIGH
                trace = _trace(
                    bid,
                    anchor.medicine_id,
                    as_of,
                    [
                        f"Overdue insurance claims = EGP {overdue_claims:,.2f}; dead stock value = EGP {dead_val:,.2f}.",
                        f"Total tied-up liquidity = EGP {tied_up:,.2f} vs danger threshold EGP {threshold:,.2f} (avg daily cash EGP {avg_cash:,.2f}).",
                    ],
                    ["M8 P-26/P-27: Early liquidity gap alert when overdue insurance claims + dead stock exceed safe daily cash coverage."],
                    avg_daily_cash_egp=avg_cash,
                    overdue_insurance_claims_egp=overdue_claims,
                    dead_stock_value_egp=dead_val,
                )
                alerts.append(
                    _alert(
                        anchor,
                        AlertType.LIQUIDITY_GAP,
                        sev,
                        tied_up,
                        threshold,
                        f"Liquidity gap warning: EGP {tied_up:,.0f} tied in overdue insurance claims (EGP {overdue_claims:,.0f}) and dead stock (EGP {dead_val:,.0f}) vs avg daily cash EGP {avg_cash:,.0f}.",
                        trace,
                        metrics={
                            "avg_daily_cash_egp": round(avg_cash, 2),
                            "overdue_insurance_claims_egp": round(overdue_claims, 2),
                            "dead_stock_value_egp": round(dead_val, 2),
                            "tied_up_liquidity_egp": round(tied_up, 2),
                        },
                    )
                )

    unique = {alert.alert_id: alert for alert in alerts}
    return sorted(unique.values(), key=lambda a: (a.branch_id, a.medicine_id, a.alert_type.value, a.batch_id or ""))
