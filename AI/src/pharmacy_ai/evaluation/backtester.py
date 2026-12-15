"""Historical walk-forward backtester (holds out the last N days to measure real accuracy)."""
from __future__ import annotations

from collections import defaultdict
from datetime import date, datetime, time, timedelta
from pydantic import BaseModel, ConfigDict, Field

from pharmacy_ai.algorithms import calculate_all_demand_metrics, calculate_all_surplus_deficit
from pharmacy_ai.config import PolicyConfig
from pharmacy_ai.data_access.repository import InventoryReadRepository
from pharmacy_ai.pipeline import run_inventory_pipeline_batch


class BacktestItemResult(BaseModel):
    model_config = ConfigDict(frozen=True)
    branch_id: str
    medicine_id: str
    predicted_daily_demand: float
    predicted_holdout_demand: float
    actual_holdout_sales: float
    abs_error: float
    stock_at_cutoff: float
    recommended_qty: float
    would_stockout_without_ai: bool
    would_stockout_with_ai: bool
    expired_units_in_holdout: float


class BacktestReport(BaseModel):
    model_config = ConfigDict(frozen=True)
    cutoff_date: date
    as_of: date
    holdout_days: int = Field(ge=1)
    evaluated_pairs: int = Field(ge=0)
    mae_holdout_units: float = Field(ge=0.0)
    stockout_rate_without_ai_pct: float = Field(ge=0.0)
    stockout_rate_with_ai_pct: float = Field(ge=0.0)
    expiry_risk_pairs_count: int = Field(ge=0)
    total_expired_units_in_holdout: float = Field(ge=0.0)
    items: list[BacktestItemResult] = Field(default_factory=list)


class _CutoffSnapshotRepository:
    """Read-only point-in-time adapter frozen at `cutoff` to prevent look-ahead leakage into N2/N3/Agents."""

    def __init__(
        self,
        inner: InventoryReadRepository,
        cutoff: date,
        cutoff_stock_by_key: dict[tuple[str, str], float],
    ) -> None:
        self._inner = inner
        self._cutoff = cutoff
        self._cutoff_stock = cutoff_stock_by_key

    def get_branches(self):
        return self._inner.get_branches()

    def get_medicines(self):
        return self._inner.get_medicines()

    def get_batches(self, branch_id=None, medicine_id=None):
        raw = self._inner.get_batches(branch_id=branch_id, medicine_id=medicine_id)
        by_key: dict[tuple[str, str], list] = defaultdict(list)
        for b in raw:
            by_key[(b.branch_id, b.medicine_id)].append(b)
        adjusted = []
        for key, b_list in by_key.items():
            if key not in self._cutoff_stock:
                adjusted.extend(b_list)
                continue
            target = max(0.0, float(self._cutoff_stock[key]))
            current_sum = sum(float(b.quantity) for b in b_list)
            if abs(current_sum - target) <= 1e-9:
                adjusted.extend(b_list)
                continue
            # Scale/adjust batch quantities proportionally so N2/N3 see cutoff stock, not post-holdout stock
            if current_sum > 0:
                ratio = target / current_sum
                for b in b_list:
                    new_qty = round(float(b.quantity) * ratio, 4)
                    new_res = min(float(b.reserved_quantity), new_qty)
                    status = "EXPIRED" if b.expiry_date <= self._cutoff else ("ACTIVE" if b.status == "EXPIRED" else b.status)
                    adjusted.append(b.model_copy(update={"quantity": new_qty, "reserved_quantity": new_res, "status": status}))
            elif b_list:
                first = b_list[0]
                adjusted.append(first.model_copy(update={"quantity": target, "reserved_quantity": 0.0, "status": "ACTIVE" if first.expiry_date > self._cutoff else "EXPIRED"}))
                adjusted.extend(b_list[1:])
        return adjusted

    def get_sales_history(self, start_date=None, end_date=None, branch_id=None, medicine_id=None):
        capped_end = min(end_date, self._cutoff) if end_date is not None else self._cutoff
        return self._inner.get_sales_history(start_date=start_date, end_date=capped_end, branch_id=branch_id, medicine_id=medicine_id)

    def get_inventory_transactions(self, start_at=None, end_at=None, branch_id=None, medicine_id=None):
        cutoff_dt = datetime.combine(self._cutoff, time(23, 59, 59))
        if end_at is not None and end_at.tzinfo is not None:
            cutoff_dt = cutoff_dt.replace(tzinfo=end_at.tzinfo)
        capped_end = min(end_at, cutoff_dt) if end_at is not None else cutoff_dt
        return self._inner.get_inventory_transactions(start_at=start_at, end_at=capped_end, branch_id=branch_id, medicine_id=medicine_id)

    def get_confirmed_transfers(self, branch_id=None, medicine_id=None, statuses=None):
        return []

    def get_open_purchase_orders(self, branch_id=None, medicine_id=None):
        return []

    def __getattr__(self, name: str):
        return getattr(self._inner, name)


def run_historical_backtest(
    repo: InventoryReadRepository,
    config: PolicyConfig,
    as_of: date,
    *,
    holdout_days: int = 30,
) -> BacktestReport:
    """Hide the last `holdout_days`, run N2/N3/Agents as of `cutoff_date`, and compare against actuals."""
    if holdout_days < 1:
        raise ValueError("holdout_days must be >= 1")
    cutoff = as_of - timedelta(days=holdout_days)

    # Reconstruct point-in-time cutoff stock BEFORE running N2/N3/Agents (prevents look-ahead leakage!)
    cutoff_end_dt = datetime.combine(cutoff, time(23, 59, 59))
    holdout_start_dt = datetime.combine(cutoff + timedelta(days=1), time(0, 0, 0))
    as_of_end_dt = datetime.combine(as_of, time(23, 59, 59))

    txs_pre = repo.get_inventory_transactions(end_at=cutoff_end_dt)
    last_balance_at_cutoff: dict[tuple[str, str], float] = {}
    for tx in sorted(txs_pre, key=lambda t: (t.transaction_at, t.transaction_id)):
        last_balance_at_cutoff[(tx.branch_id, tx.medicine_id)] = float(tx.balance_after)

    txs_holdout = repo.get_inventory_transactions(start_at=holdout_start_dt, end_at=as_of_end_dt)
    holdout_net_delta: dict[tuple[str, str], float] = defaultdict(float)
    has_holdout_tx: set[tuple[str, str]] = set()
    for tx in txs_holdout:
        k = (tx.branch_id, tx.medicine_id)
        holdout_net_delta[k] += float(tx.quantity_delta)
        has_holdout_tx.add(k)

    snapshot_repo = _CutoffSnapshotRepository(repo, cutoff, last_balance_at_cutoff)

    demand_results = calculate_all_demand_metrics(snapshot_repo, config, cutoff)
    n3_results = calculate_all_surplus_deficit(demand_results, snapshot_repo, config, cutoff)
    pipelines = run_inventory_pipeline_batch(demand_results, n3_results, snapshot_repo, config, cutoff)
    pipeline_by_key = {(p.decision.branch_id, p.decision.medicine_id): p for p in pipelines}

    holdout_sales = repo.get_sales_history(start_date=cutoff + timedelta(days=1), end_date=as_of)
    actual_by_key: dict[tuple[str, str], float] = defaultdict(float)
    for s in holdout_sales:
        actual_by_key[(s.branch_id, s.medicine_id)] += s.net_quantity_sold

    expired_by_key: dict[tuple[str, str], float] = defaultdict(float)
    for b in repo.get_batches():
        if b.quantity > 0 and cutoff < b.expiry_date <= as_of:
            expired_by_key[(b.branch_id, b.medicine_id)] += b.quantity

    items: list[BacktestItemResult] = []
    for d in demand_results:
        key = (d.branch_id, d.medicine_id)
        pipe = pipeline_by_key.get(key)
        is_blocked = (
            pipe is not None
            and getattr(pipe.validation, "status", None) is not None
            and str(getattr(pipe.validation.status, "value", pipe.validation.status)).upper() == "BLOCKED"
        )
        rec = None if (pipe is None or is_blocked) else pipe.decision.recommendation
        rec_qty = float(rec.requested_quantity) if rec is not None else 0.0
        pred_daily = float(d.average_daily_demand or 0.0)
        pred_holdout = pred_daily * holdout_days
        actual = float(actual_by_key.get(key, 0.0))
        if key in last_balance_at_cutoff:
            stock_cutoff = max(0.0, last_balance_at_cutoff[key])
        elif key in has_holdout_tx:
            # Undo ALL holdout movements (purchases, transfers, sales) to recover cutoff balance
            stock_cutoff = max(0.0, float(d.available_stock) - holdout_net_delta[key])
        else:
            stock_cutoff = max(0.0, float(d.available_stock))
        exp_units = float(expired_by_key.get(key, 0.0))

        items.append(
            BacktestItemResult(
                branch_id=d.branch_id,
                medicine_id=d.medicine_id,
                predicted_daily_demand=round(pred_daily, 4),
                predicted_holdout_demand=round(pred_holdout, 2),
                actual_holdout_sales=round(actual, 2),
                abs_error=round(abs(pred_holdout - actual), 2),
                stock_at_cutoff=round(stock_cutoff, 2),
                recommended_qty=round(rec_qty, 2),
                would_stockout_without_ai=actual > stock_cutoff + 1e-9,
                would_stockout_with_ai=actual > (stock_cutoff + rec_qty) + 1e-9,
                expired_units_in_holdout=round(exp_units, 2),
            )
        )

    n = len(items)
    mae = round(sum(i.abs_error for i in items) / n, 4) if n else 0.0
    so_no_ai = round(sum(1 for i in items if i.would_stockout_without_ai) / n * 100.0, 2) if n else 0.0
    so_with_ai = round(sum(1 for i in items if i.would_stockout_with_ai) / n * 100.0, 2) if n else 0.0
    exp_pairs = sum(1 for i in items if i.expired_units_in_holdout > 0)
    exp_total = round(sum(i.expired_units_in_holdout for i in items), 2)

    return BacktestReport(
        cutoff_date=cutoff,
        as_of=as_of,
        holdout_days=holdout_days,
        evaluated_pairs=n,
        mae_holdout_units=mae,
        stockout_rate_without_ai_pct=so_no_ai,
        stockout_rate_with_ai_pct=so_with_ai,
        expiry_risk_pairs_count=exp_pairs,
        total_expired_units_in_holdout=exp_total,
        items=items,
    )
