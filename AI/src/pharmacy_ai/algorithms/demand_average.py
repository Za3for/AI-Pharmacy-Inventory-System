"""N2 — Average Daily Demand (ADD), Days of Cover, Lead Time, Safety & Target Stock.

Strictly read-only and deterministic:
- Takes an explicit `as_of` date; never calls `datetime.now()`.
- Uses `day_boundary_timezone` from config to produce one fixed `snapshot_at`.
- When `stockout_handling_mode == "exclude_stockout_days"`, stockout days are
  excluded from BOTH the numerator (net sales on those days) and denominator (`valid_days`).
- Uses destination/default lead time only (never `source_branch_id`, avoiding N2/N4 circularity).
"""

from __future__ import annotations

import math
import statistics
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from enum import Enum
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field

from pharmacy_ai.config import PolicyConfig, resolve_timezone
from pharmacy_ai.contracts.schemas import (
    AlertContract,
    AlertSeverity,
    AlertType,
    CalculationTrace,
)
from pharmacy_ai.data_access.models import (
    InventoryBatch,
    InventoryTransaction,
    SaleRecord,
)
from pharmacy_ai.data_access.repository import InventoryReadRepository


class VolatilityLevel(str, Enum):
    """Demand volatility classification derived from coefficient of variation."""

    UNKNOWN = "UNKNOWN"
    NONE = "NONE"
    LOW = "LOW"
    MODERATE = "MODERATE"
    HIGH = "HIGH"


class DemandAverageResult(BaseModel):
    """JSON-serializable output of N2 demand calculation for one branch and medicine."""

    model_config = ConfigDict(frozen=True)

    branch_id: str = Field(min_length=1)
    medicine_id: str = Field(min_length=1)
    snapshot_at: datetime
    algorithm_version: str = Field(min_length=1)
    demand_window_days: int = Field(ge=1)
    stockout_handling_mode: str
    valid_days: int = Field(ge=0)
    stockout_days: int = Field(ge=0)
    total_units_sold: float = Field(ge=0.0)
    lost_sales_units: float = Field(default=0.0, ge=0.0)
    ewma_daily_demand: float | None = Field(default=None, ge=0.0)
    average_daily_demand: float | None = Field(default=None, ge=0.0)
    available_stock: float = Field(ge=0.0)
    days_of_cover: float | None = Field(default=None, ge=0.0)
    lead_time_days: int = Field(ge=0)
    lead_time_stock: float | None = Field(default=None, ge=0.0)
    safety_stock: float | None = Field(default=None, ge=0.0)
    target_stock: float | None = Field(default=None, ge=0.0)
    retention_stock: float | None = Field(default=None, ge=0.0)
    daily_std_dev: float | None = Field(default=None, ge=0.0)
    coefficient_of_variation: float | None = Field(default=None, ge=0.0)
    volatility_level: VolatilityLevel
    recent_3d_add: float | None = Field(default=None, ge=0.0)
    spike_ratio: float | None = Field(default=None, ge=0.0)
    has_consumption_spike: bool = False
    is_reliable: bool
    data_quality_flags: list[str] = Field(default_factory=list)
    calculation_trace: CalculationTrace
    reason: str = Field(min_length=1)


def _resolve_snapshot_at(as_of: date, tz: ZoneInfo) -> datetime:
    """Return one fixed end-of-day snapshot timestamp for `as_of` in `tz`."""
    return datetime.combine(as_of, time(23, 59, 59), tzinfo=tz)


def _normalize_tx_datetime(tx_at: datetime, tz: ZoneInfo) -> datetime:
    """Normalize naive or aware transaction timestamps into the configured timezone."""
    if tx_at.tzinfo is None:
        return tx_at.replace(tzinfo=tz)
    return tx_at.astimezone(tz)


def _compute_usable_on_hand(
    batches: list[InventoryBatch],
    as_of: date,
    transferable_statuses: set[str],
) -> float:
    """Sum unreserved, non-expired, positive-quantity batch stock."""
    return sum(
        b.unreserved_quantity
        for b in batches
        if b.quantity > 0.0
        and b.unreserved_quantity > 0.0
        and b.status in transferable_statuses
        and b.expiry_date > as_of
    )


def _evaluate_window(
    window_days: int,
    as_of: date,
    sales: list[SaleRecord],
    sorted_txs: list[tuple[datetime, float]],
    tz: ZoneInfo,
    mode: str,
) -> tuple[int, int, list[float], bool, int]:
    """Evaluate valid days, stockout days, and daily net sales across `window_days`."""
    window_start = as_of - timedelta(days=window_days - 1)
    window_dates = [window_start + timedelta(days=offset) for offset in range(window_days)]

    daily_net_sales: dict[date, float] = defaultdict(float)
    sales_rows_in_window = 0
    for sale in sales:
        if window_start <= sale.sale_date <= as_of:
            sales_rows_in_window += 1
            daily_net_sales[sale.sale_date] += sale.net_quantity_sold

    # Two-pointer carry-forward scan across sorted ledger transactions (includes pre-window entries)
    tx_idx = 0
    latest_balance: float | None = None
    missing_ledger_history = False
    is_stockout_by_day: dict[date, bool] = {}

    for day in window_dates:
        day_end = datetime.combine(day, time(23, 59, 59), tzinfo=tz)
        while tx_idx < len(sorted_txs) and sorted_txs[tx_idx][0] <= day_end:
            latest_balance = sorted_txs[tx_idx][1]
            tx_idx += 1

        if latest_balance is None:
            missing_ledger_history = True
            is_stockout_by_day[day] = False
        else:
            is_stockout_by_day[day] = latest_balance <= 0.0

    stockout_days = sum(1 for day in window_dates if is_stockout_by_day[day])
    if mode == "exclude_stockout_days":
        valid_dates = [day for day in window_dates if not is_stockout_by_day[day]]
    else:
        valid_dates = window_dates

    valid_daily_series = [daily_net_sales.get(day, 0.0) for day in valid_dates]
    return (
        len(valid_dates),
        stockout_days,
        valid_daily_series,
        missing_ledger_history,
        sales_rows_in_window,
    )


def _compute_ewma(series: list[float], alpha: float) -> float | None:
    """Compute exponentially weighted moving average over a chronological daily series."""
    if not series:
        return None
    ewma = series[0]
    for value in series[1:]:
        ewma = alpha * value + (1.0 - alpha) * ewma
    return max(0.0, ewma)


def _compute_demand_from_records(
    branch_id: str,
    medicine_id: str,
    batches: list[InventoryBatch],
    sales: list[SaleRecord],
    transactions: list[InventoryTransaction],
    config: PolicyConfig,
    as_of: date,
    *,
    orderpoint: Any = None,
    med_criticality: int = 1,
    lost_sales_units: float = 0.0,
) -> DemandAverageResult:
    """Pure deterministic N2 computation from pre-fetched records for one (branch, medicine)."""
    tz = resolve_timezone(config.demand.day_boundary_timezone.value)
    snapshot_at = _resolve_snapshot_at(as_of, tz)
    transferable_statuses = set(config.batch_status_rules.transferable_statuses.value)
    available_stock = _compute_usable_on_hand(batches, as_of, transferable_statuses)

    # Ignore future-dated sales and transactions strictly after `as_of` / `snapshot_at`
    bounded_sales = [s for s in sales if s.sale_date <= as_of]
    sorted_txs = sorted(
        (
            (_normalize_tx_datetime(tx.transaction_at, tz), tx.balance_after)
            for tx in transactions
            if _normalize_tx_datetime(tx.transaction_at, tz) <= snapshot_at
        ),
        key=lambda item: item[0],
    )

    base_window = config.demand.demand_window_days.value
    min_valid_days = config.demand.min_valid_sales_days.value
    fallback_window = config.demand.fallback_lookback_days.value
    mode = config.demand.stockout_handling_mode.value

    active_window = base_window
    (
        valid_days,
        stockout_days,
        valid_series,
        missing_ledger,
        sales_rows_in_window,
    ) = _evaluate_window(active_window, as_of, bounded_sales, sorted_txs, tz, mode)

    flags: list[str] = []
    if (
        valid_days < min_valid_days
        and fallback_window is not None
        and fallback_window > base_window
    ):
        active_window = fallback_window
        (
            valid_days,
            stockout_days,
            valid_series,
            missing_ledger,
            sales_rows_in_window,
        ) = _evaluate_window(active_window, as_of, bounded_sales, sorted_txs, tz, mode)
        flags.append("FALLBACK_WINDOW_USED")

    total_units_sold = sum(valid_series)
    safe_lost_sales = max(0.0, float(lost_sales_units or 0.0))
    lost_sales_weight = config.demand.lost_sales_demand_weight.value
    ewma_alpha = config.demand.ewma_alpha.value
    ewma_blend = config.demand.ewma_blend_weight.value

    ewma_add: float | None = _compute_ewma(valid_series, ewma_alpha) if valid_days > 0 else None
    lost_sales_daily_add = (safe_lost_sales * lost_sales_weight) / max(1, active_window)

    if valid_days == 0:
        add: float | None = None
    else:
        sma_add = total_units_sold / valid_days
        base_add = (
            ((1.0 - ewma_blend) * sma_add + ewma_blend * ewma_add)
            if (ewma_blend > 0.0 and ewma_add is not None)
            else sma_add
        )
        add = base_add + lost_sales_daily_add

    days_of_cover: float | None = (
        None if (add is None or add == 0.0) else (available_stock / add)
    )

    lead_time_days = config.get_lead_time_days(branch_id)
    safety_days = config.inventory_policy.safety_stock_days.value
    cycle_days = config.inventory_policy.cycle_cover_days.value
    retention_days = config.inventory_policy.retention_stock_days.value

    # M7: Apply per-branch orderpoint overrides (lead_time_days, min_quantity, max_quantity) when present
    if orderpoint is not None and getattr(orderpoint, "lead_time_days", 0) > 0:
        lead_time_days = orderpoint.lead_time_days

    if valid_days < 2:
        daily_std_dev: float | None = None
        cv: float | None = None
        volatility_level = VolatilityLevel.UNKNOWN
    elif add == 0.0:
        daily_std_dev = 0.0
        cv = None
        volatility_level = VolatilityLevel.NONE
    else:
        daily_std_dev = statistics.stdev(valid_series)
        assert add is not None and add > 0.0
        cv = daily_std_dev / add
        if cv >= config.demand.volatility_high_cv_threshold.value:
            volatility_level = VolatilityLevel.HIGH
            flags.append("HIGH_VOLATILITY")
        elif cv >= config.demand.volatility_moderate_cv_threshold.value:
            volatility_level = VolatilityLevel.MODERATE
        else:
            volatility_level = VolatilityLevel.LOW

    # Dynamic Safety Stock: max(policy days floor, z * sigma * sqrt(L))
    # Higher z-score (2.05 ~ 98% service level) for critical medicines (criticality=3), else 1.65 (~95%)
    z_score = 2.05 if med_criticality >= 3 else 1.65

    if add is not None:
        lead_time_stock: float | None = add * lead_time_days
        policy_safety = add * safety_days
        stat_safety = (
            z_score * daily_std_dev * math.sqrt(max(1, lead_time_days))
            if daily_std_dev is not None
            else 0.0
        )
        safety_stock: float | None = max(policy_safety, stat_safety)
        target_stock: float | None = lead_time_stock + safety_stock + (add * cycle_days)
        if orderpoint is not None:
            if orderpoint.min_quantity > 0:
                target_stock = max(target_stock, float(orderpoint.min_quantity))
            if orderpoint.max_quantity > 0:
                target_stock = min(target_stock, float(orderpoint.max_quantity))
                if orderpoint.min_quantity > 0:
                    target_stock = max(target_stock, float(orderpoint.min_quantity))
        op_min = float(orderpoint.min_quantity) if (orderpoint is not None and orderpoint.min_quantity > 0) else 0.0
        retention_stock: float | None = max(add * retention_days, safety_stock, op_min)
    else:
        lead_time_stock = None
        safety_stock = None
        target_stock = None
        retention_stock = None

    # Spike Detection: compare last 3 days ADD against baseline ADD
    recent_start = as_of - timedelta(days=2)
    recent_sales_3d = sum(
        s.net_quantity_sold
        for s in bounded_sales
        if recent_start <= s.sale_date <= as_of
    )
    recent_3d_add: float | None = recent_sales_3d / 3.0 if valid_days > 0 else None
    spike_ratio: float | None = None
    has_consumption_spike = False
    if add is not None and add > 0.0 and recent_3d_add is not None:
        spike_ratio = recent_3d_add / add
        if spike_ratio >= 2.0 and recent_3d_add >= 2.0:
            has_consumption_spike = True
            flags.append("UNUSUAL_CONSUMPTION")

    if valid_days == 0:
        flags.append("NO_VALID_DAYS")
    elif valid_days < min_valid_days:
        flags.append("INSUFFICIENT_VALID_DAYS")
    if add == 0.0:
        flags.append("ZERO_DEMAND")
    if sales_rows_in_window == 0 and valid_days > 0:
        flags.append("NO_SALES_HISTORY")
    if missing_ledger:
        flags.append("NO_LEDGER_HISTORY")

    is_reliable = valid_days >= min_valid_days

    window_start = as_of - timedelta(days=active_window - 1)
    steps = [
        f"Window [{window_start.isoformat()} .. {as_of.isoformat()}] ({active_window} days), mode={mode}.",
        f"Classified {stockout_days} stockout day(s) and {valid_days} valid day(s).",
        f"Summed net sales on valid days = {total_units_sold:.4f} across {sales_rows_in_window} sale row(s).",
        (
            "ADD is None because valid_days == 0 (cannot divide by zero)."
            if add is None
            else (
                f"ADD = {total_units_sold:.4f} / {valid_days}"
                + (
                    f" + EWMA(alpha={ewma_alpha:.2f}, blend={ewma_blend:.2f})={ewma_add:.4f}"
                    if (ewma_blend > 0.0 and ewma_add is not None)
                    else ""
                )
                + (
                    f" + lost_sales_daily({safe_lost_sales:.2f}*{lost_sales_weight:.2f}/{active_window})={lost_sales_daily_add:.4f}"
                    if lost_sales_daily_add > 0.0
                    else ""
                )
                + f" = {add:.4f} units/day."
            )
        ),
        (
            "days_of_cover = None (ADD is zero or unknown)."
            if days_of_cover is None
            else f"days_of_cover = {available_stock:.4f} / {add:.4f} = {days_of_cover:.4f} days."
        ),
        (
            "Stock targets are None because ADD is None."
            if target_stock is None
            else (
                f"lead_time_stock={lead_time_stock:.4f}, safety_stock={safety_stock:.4f}, "
                f"target_stock={target_stock:.4f}, retention_stock={retention_stock:.4f}."
            )
        ),
    ]
    assumptions = [
        f"day_boundary_timezone={config.demand.day_boundary_timezone.value} ({config.demand.day_boundary_timezone.status})",
        f"stockout_handling_mode={mode} ({config.demand.stockout_handling_mode.status})",
        f"lead_time_days={lead_time_days}, safety_stock_days={safety_days}, cycle_cover_days={cycle_days}, retention_stock_days={retention_days}",
    ]
    if mode == "exclude_stockout_days":
        assumptions.append("Stockout days excluded from both numerator and denominator.")

    if add is None:
        reason = (
            f"Demand could not be estimated for {branch_id}/{medicine_id}: "
            f"0 valid days across {active_window}-day window."
        )
    elif add == 0.0:
        reason = (
            f"Zero demand observed over {valid_days} valid days "
            f"(available_stock={available_stock:.2f}, days_of_cover=None)."
        )
    else:
        reason = (
            f"ADD={add:.2f}/day over {valid_days} valid days "
            f"({stockout_days} stockout days); target_stock={target_stock:.2f}, "
            f"days_of_cover={days_of_cover:.2f}."
        )

    return DemandAverageResult(
        branch_id=branch_id,
        medicine_id=medicine_id,
        snapshot_at=snapshot_at,
        algorithm_version=config.algorithm_version,
        demand_window_days=active_window,
        stockout_handling_mode=mode,
        valid_days=valid_days,
        stockout_days=stockout_days,
        total_units_sold=total_units_sold,
        lost_sales_units=safe_lost_sales,
        ewma_daily_demand=ewma_add,
        average_daily_demand=add,
        available_stock=available_stock,
        days_of_cover=days_of_cover,
        lead_time_days=lead_time_days,
        lead_time_stock=lead_time_stock,
        safety_stock=safety_stock,
        target_stock=target_stock,
        retention_stock=retention_stock,
        daily_std_dev=daily_std_dev,
        coefficient_of_variation=cv,
        volatility_level=volatility_level,
        recent_3d_add=recent_3d_add,
        spike_ratio=spike_ratio,
        has_consumption_spike=has_consumption_spike,
        is_reliable=is_reliable,
        data_quality_flags=flags,
        calculation_trace=CalculationTrace(
            inputs={
                "branch_id": branch_id,
                "medicine_id": medicine_id,
                "as_of": as_of.isoformat(),
                "window_days": active_window,
                "available_stock": available_stock,
                "sales_rows_in_window": sales_rows_in_window,
                "ledger_tx_count": len(sorted_txs),
                "lost_sales_units": safe_lost_sales,
                "ewma_daily_demand": ewma_add,
            },
            steps=steps,
            assumptions=assumptions,
        ),
        reason=reason,
    )


def evaluate_demand_alerts(result: DemandAverageResult) -> list[AlertContract]:
    """Produce Agent 1 alert objects for N2 demand anomalies (ADD=None or unreliable ADD)."""
    alerts: list[AlertContract] = []
    if result.average_daily_demand is None:
        alerts.append(
            AlertContract(
                alert_id=f"ALT-{result.branch_id}-{result.medicine_id}-{AlertType.STOCKOUT.value}",
                branch_id=result.branch_id,
                medicine_id=result.medicine_id,
                alert_type=AlertType.STOCKOUT,
                severity=AlertSeverity.HIGH,
                current_quantity=result.available_stock,
                threshold_value=0.0,
                metrics={
                    "valid_days": result.valid_days,
                    "stockout_days": result.stockout_days,
                    "data_quality_flags": result.data_quality_flags,
                },
                snapshot_at=result.snapshot_at,
                algorithm_version=result.algorithm_version,
                calculation_trace=result.calculation_trace,
                reason=(
                    f"Zero valid stock days over {result.demand_window_days}d window "
                    f"for {result.branch_id}/{result.medicine_id}: stockout with unknown demand."
                ),
            )
        )
        alerts.append(
            AlertContract(
                alert_id=f"ALT-{result.branch_id}-{result.medicine_id}-{AlertType.DATA_QUALITY.value}",
                branch_id=result.branch_id,
                medicine_id=result.medicine_id,
                alert_type=AlertType.DATA_QUALITY,
                severity=AlertSeverity.WARNING,
                current_quantity=float(result.valid_days),
                threshold_value=1.0,
                metrics={"data_quality_flags": result.data_quality_flags},
                snapshot_at=result.snapshot_at,
                algorithm_version=result.algorithm_version,
                calculation_trace=result.calculation_trace,
                reason=(
                    f"Demand cannot be estimated (ADD is None) for {result.branch_id}/{result.medicine_id}; "
                    "automated transfer/purchase recommendations are suppressed."
                ),
            )
        )
    elif not result.is_reliable:
        alerts.append(
            AlertContract(
                alert_id=f"ALT-{result.branch_id}-{result.medicine_id}-{AlertType.DATA_QUALITY.value}",
                branch_id=result.branch_id,
                medicine_id=result.medicine_id,
                alert_type=AlertType.DATA_QUALITY,
                severity=AlertSeverity.WARNING,
                current_quantity=float(result.valid_days),
                threshold_value=float(result.demand_window_days),
                metrics={
                    "average_daily_demand": result.average_daily_demand,
                    "data_quality_flags": result.data_quality_flags,
                },
                snapshot_at=result.snapshot_at,
                algorithm_version=result.algorithm_version,
                calculation_trace=result.calculation_trace,
                reason=(
                    f"Unreliable demand estimate ({result.valid_days} valid days) for "
                    f"{result.branch_id}/{result.medicine_id}; recommendations require manual review."
                ),
            )
        )
    return alerts


def calculate_demand_metrics(
    branch_id: str,
    medicine_id: str,
    repo: InventoryReadRepository,
    config: PolicyConfig,
    as_of: date,
) -> DemandAverageResult:
    """Compute N2 demand metrics for a single (branch_id, medicine_id) at `as_of`."""
    tz = resolve_timezone(config.demand.day_boundary_timezone.value)
    snapshot_at = _resolve_snapshot_at(as_of, tz)
    max_window = config.demand.fallback_lookback_days.value or config.demand.demand_window_days.value
    fetch_start = as_of - timedelta(days=max_window - 1)

    batches = repo.get_batches(branch_id=branch_id, medicine_id=medicine_id)
    sales = repo.get_sales_history(
        start_date=fetch_start,
        end_date=as_of,
        branch_id=branch_id,
        medicine_id=medicine_id,
    )
    transactions = repo.get_inventory_transactions(
        end_at=snapshot_at,
        branch_id=branch_id,
        medicine_id=medicine_id,
    )
    op_fn = getattr(repo, "get_branch_orderpoints", None)
    ops = op_fn(branch_id=branch_id, medicine_id=medicine_id) if callable(op_fn) else []
    orderpoint = ops[0] if ops else None
    med_obj = next((m for m in repo.get_medicines() if m.medicine_id == medicine_id), None)
    med_criticality = int(getattr(med_obj, "criticality", 1)) if med_obj is not None else 1
    lost_fn = getattr(repo, "get_lost_sales_map", None)
    lost_sales_units = 0.0
    if callable(lost_fn):
        try:
            lost_map = lost_fn(days=config.demand.demand_window_days.value, branch_id=branch_id)
        except TypeError:
            lost_map = lost_fn()
        lost_sales_units = float(lost_map.get((branch_id, medicine_id), 0.0))
    return _compute_demand_from_records(
        branch_id=branch_id,
        medicine_id=medicine_id,
        batches=batches,
        sales=sales,
        transactions=transactions,
        config=config,
        as_of=as_of,
        orderpoint=orderpoint,
        med_criticality=med_criticality,
        lost_sales_units=lost_sales_units,
    )


def calculate_all_demand_metrics(
    repo: InventoryReadRepository,
    config: PolicyConfig,
    as_of: date,
) -> list[DemandAverageResult]:
    """Compute N2 demand metrics for all active (branch, medicine) pairs in a single repo pass."""
    tz = resolve_timezone(config.demand.day_boundary_timezone.value)
    snapshot_at = _resolve_snapshot_at(as_of, tz)
    max_window = config.demand.fallback_lookback_days.value or config.demand.demand_window_days.value
    fetch_start = as_of - timedelta(days=max_window - 1)

    branches = [b for b in repo.get_branches() if b.is_active]
    medicines = [m for m in repo.get_medicines() if m.is_active]
    all_batches = repo.get_batches()
    all_sales = repo.get_sales_history(start_date=fetch_start, end_date=as_of)
    all_txs = repo.get_inventory_transactions(end_at=snapshot_at)

    batches_by_pair: dict[tuple[str, str], list[InventoryBatch]] = defaultdict(list)
    for b in all_batches:
        batches_by_pair[(b.branch_id, b.medicine_id)].append(b)

    sales_by_pair: dict[tuple[str, str], list[SaleRecord]] = defaultdict(list)
    for s in all_sales:
        sales_by_pair[(s.branch_id, s.medicine_id)].append(s)

    txs_by_pair: dict[tuple[str, str], list[InventoryTransaction]] = defaultdict(list)
    for tx in all_txs:
        txs_by_pair[(tx.branch_id, tx.medicine_id)].append(tx)

    op_fn = getattr(repo, "get_branch_orderpoints", None)
    all_ops = op_fn() if callable(op_fn) else []
    ops_by_pair = {(op.branch_id, op.medicine_id): op for op in all_ops}

    lost_fn = getattr(repo, "get_lost_sales_map", None)
    lost_sales_map: dict[tuple[str, str], float] = {}
    if callable(lost_fn):
        try:
            lost_sales_map = lost_fn(days=config.demand.demand_window_days.value)
        except TypeError:
            lost_sales_map = lost_fn()

    tracked_fn = getattr(repo, "get_tracked_medicine_ids", None)
    use_tracked_filter = callable(tracked_fn) and len(medicines) > 500
    tracked_ids = tracked_fn() if use_tracked_filter else None

    # CRIT-01: On large national catalogs (>500 medicines where every catalog row may exist in inventory),
    # avoid an O(branches * 27k) GIL-pinning explosion by scoping full N2/N3/3-Agent computation to
    # actionable medicines (those with sales, orderpoints, low stock, or near-expiry/expired batches),
    # while still evaluating ALL active branches that hold or need those actionable medicines.
    actionable_med_ids: set[str] | None = None
    if use_tracked_filter and len(batches_by_pair) > 500:
        near_expiry_cutoff = as_of + timedelta(days=int(config.expiry_and_transfer.near_expiry_alert_days.value))
        actionable_med_ids = set()
        for (_b_id, m_id), sales_list in sales_by_pair.items():
            if sales_list:
                actionable_med_ids.add(m_id)
        for (_b_id, m_id) in ops_by_pair:
            actionable_med_ids.add(m_id)
        for (_b_id, m_id), tx_list in txs_by_pair.items():
            if tx_list:
                actionable_med_ids.add(m_id)
        for (b_id, m_id), b_list in batches_by_pair.items():
            usable_qty = sum(
                b.unreserved_quantity for b in b_list if b.expiry_date > as_of and b.status not in ("EXPIRED", "QUARANTINED", "DAMAGED", "PAST_REMOVAL_DATE")
            )
            min_thresh = float(ops_by_pair[(b_id, m_id)].min_quantity) if (b_id, m_id) in ops_by_pair else 20.0
            has_expiry_risk = any(b.quantity > 0 and b.expiry_date <= near_expiry_cutoff for b in b_list)
            if usable_qty <= min_thresh * 1.5 or has_expiry_risk:
                actionable_med_ids.add(m_id)

    results: list[DemandAverageResult] = []
    for branch in sorted(branches, key=lambda x: x.branch_id):
        for med in sorted(medicines, key=lambda x: x.medicine_id):
            key = (branch.branch_id, med.medicine_id)
            if actionable_med_ids is not None:
                if med.medicine_id not in actionable_med_ids:
                    continue
                if (
                    key not in batches_by_pair
                    and key not in sales_by_pair
                    and key not in txs_by_pair
                    and key not in ops_by_pair
                ):
                    continue
            elif use_tracked_filter and (
                med.medicine_id not in tracked_ids
                and key not in batches_by_pair
                and key not in sales_by_pair
                and key not in txs_by_pair
                and key not in ops_by_pair
            ):
                continue
            results.append(
                _compute_demand_from_records(
                    branch_id=branch.branch_id,
                    medicine_id=med.medicine_id,
                    batches=batches_by_pair.get(key, []),
                    sales=sales_by_pair.get(key, []),
                    transactions=txs_by_pair.get(key, []),
                    config=config,
                    as_of=as_of,
                    orderpoint=ops_by_pair.get(key),
                    med_criticality=int(getattr(med, "criticality", 1)),
                    lost_sales_units=float(lost_sales_map.get(key, 0.0)),
                )
            )
    return results
