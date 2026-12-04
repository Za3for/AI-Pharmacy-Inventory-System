"""Deterministic synthetic pharmacy inventory and sales generator.

Generates the 7 operational CSV tables read by CsvDataRepository plus a separate
evaluation-only ground-truth demand table (`eval/ground_truth_demand.csv`).

Ledger rules enforced across both scripted golden scenarios and randomized series:
- Every batch starts with an `OPENING_BALANCE` or `PURCHASE_RECEIPT` transaction.
- Fulfilled sales emit a `SALE` transaction with delta `-(quantity_sold - cancelled_quantity)`.
- Returns emit a `RETURN` transaction with delta `+returned_quantity`.
- Fully cancelled sales (`is_cancelled=True`) emit no inventory ledger entry.
- For every batch, `sum(quantity_delta) == batch.quantity`.
- A calendar day `d` is a stockout day if end-of-day closing balance `balance_after == 0`.
"""

from __future__ import annotations

import csv
import random
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from typing import Any


@dataclass
class _SimBatch:
    batch_id: str
    branch_id: str
    medicine_id: str
    batch_number: str
    quantity: float
    reserved_quantity: float
    expiry_date: date
    status: str
    received_at: datetime


@dataclass
class _LedgerBuilder:
    """Collects rows across all 7 operational tables + eval ground truth."""

    batches: list[dict[str, Any]] = field(default_factory=list)
    sales: list[dict[str, Any]] = field(default_factory=list)
    transactions: list[dict[str, Any]] = field(default_factory=list)
    transfers: list[dict[str, Any]] = field(default_factory=list)
    purchase_orders: list[dict[str, Any]] = field(default_factory=list)
    ground_truth: list[dict[str, Any]] = field(default_factory=list)
    _tx_seq: int = 0
    _sale_seq: int = 0

    def next_tx_id(self) -> str:
        self._tx_seq += 1
        return f"TX-{self._tx_seq:06d}"

    def next_sale_id(self) -> str:
        self._sale_seq += 1
        return f"SALE-{self._sale_seq:06d}"


def _iso_dt(d: date, hour: int, minute: int = 0) -> str:
    return datetime.combine(d, time(hour=hour, minute=minute), tzinfo=timezone.utc).isoformat()


def _fmt_num(val: float) -> str:
    if float(val).is_integer():
        return str(int(val))
    return f"{val:.4f}".rstrip("0").rstrip(".")


def _append_batch(builder: _LedgerBuilder, batch: _SimBatch) -> None:
    builder.batches.append(
        {
            "batch_id": batch.batch_id,
            "branch_id": batch.branch_id,
            "medicine_id": batch.medicine_id,
            "batch_number": batch.batch_number,
            "quantity": _fmt_num(batch.quantity),
            "reserved_quantity": _fmt_num(batch.reserved_quantity),
            "expiry_date": batch.expiry_date.isoformat(),
            "status": batch.status,
            "received_at": batch.received_at.isoformat(),
        }
    )


def _append_tx(
    builder: _LedgerBuilder,
    branch_id: str,
    medicine_id: str,
    batch_id: str,
    tx_at: str,
    tx_type: str,
    quantity_delta: float,
    balance_after: float,
    reference_id: str,
) -> None:
    builder.transactions.append(
        {
            "transaction_id": builder.next_tx_id(),
            "branch_id": branch_id,
            "medicine_id": medicine_id,
            "batch_id": batch_id,
            "transaction_at": tx_at,
            "transaction_type": tx_type,
            "quantity_delta": _fmt_num(quantity_delta),
            "balance_after": _fmt_num(balance_after),
            "balance_scope": "BRANCH_MEDICINE",
            "reference_id": reference_id,
        }
    )


def _append_sale(
    builder: _LedgerBuilder,
    branch_id: str,
    medicine_id: str,
    sale_date: date,
    quantity_sold: float,
    returned_quantity: float = 0.0,
    cancelled_quantity: float = 0.0,
    is_cancelled: bool = False,
    sale_status: str = "COMPLETED",
) -> str:
    sale_id = builder.next_sale_id()
    builder.sales.append(
        {
            "sale_id": sale_id,
            "branch_id": branch_id,
            "medicine_id": medicine_id,
            "sale_date": sale_date.isoformat(),
            "quantity_sold": _fmt_num(quantity_sold),
            "returned_quantity": _fmt_num(returned_quantity),
            "cancelled_quantity": _fmt_num(cancelled_quantity),
            "is_cancelled": "true" if is_cancelled else "false",
            "sale_status": sale_status,
        }
    )
    return sale_id


def _simulate_steady_series(
    builder: _LedgerBuilder,
    branch_id: str,
    medicine_id: str,
    batch_id: str,
    batch_number: str,
    opening_qty: float,
    daily_sales: list[float],
    start_date: date,
    expiry_date: date,
    status: str,
    reserved_qty: float = 0.0,
    split_day_rows: bool = False,
    demand_pattern: str = "golden",
    true_daily_demand: float | None = None,
) -> float:
    """Simulate a scripted series on a single primary batch and return ending quantity."""
    running_balance = opening_qty
    _append_tx(
        builder,
        branch_id=branch_id,
        medicine_id=medicine_id,
        batch_id=batch_id,
        tx_at=_iso_dt(start_date, 0, 0),
        tx_type="OPENING_BALANCE",
        quantity_delta=opening_qty,
        balance_after=running_balance,
        reference_id=f"INIT-{batch_id}",
    )

    stockout_days = 0
    for idx, qty in enumerate(daily_sales):
        day = start_date + timedelta(days=idx)
        if qty > 0:
            chunks = [qty / 2.0, qty / 2.0] if (split_day_rows and qty >= 2 and qty % 2 == 0) else [qty]
            if split_day_rows and qty == 3:
                chunks = [1.0, 2.0]
            for c_idx, chunk in enumerate(chunks):
                sale_id = _append_sale(builder, branch_id, medicine_id, day, chunk)
                running_balance -= chunk
                _append_tx(
                    builder,
                    branch_id=branch_id,
                    medicine_id=medicine_id,
                    batch_id=batch_id,
                    tx_at=_iso_dt(day, 10 + c_idx * 4, 0),
                    tx_type="SALE",
                    quantity_delta=-chunk,
                    balance_after=running_balance,
                    reference_id=sale_id,
                )
        if running_balance <= 0.0:
            stockout_days += 1

    _append_batch(
        builder,
        _SimBatch(
            batch_id=batch_id,
            branch_id=branch_id,
            medicine_id=medicine_id,
            batch_number=batch_number,
            quantity=running_balance,
            reserved_quantity=reserved_qty,
            expiry_date=expiry_date,
            status=status,
            received_at=datetime.combine(start_date, time(0, 0), tzinfo=timezone.utc),
        ),
    )

    avg_true = (
        true_daily_demand
        if true_daily_demand is not None
        else (sum(daily_sales) / len(daily_sales) if daily_sales else 0.0)
    )
    builder.ground_truth.append(
        {
            "branch_id": branch_id,
            "medicine_id": medicine_id,
            "true_daily_demand": _fmt_num(avg_true),
            "demand_pattern": demand_pattern,
            "stockout_days_count": str(stockout_days),
            "censored_unmet_units": "0",
        }
    )
    return running_balance


def _build_golden_scenarios(
    builder: _LedgerBuilder,
    as_of: date,
    history_days: int,
) -> None:
    """Create scripted golden scenarios MED-G1 through MED-G6 with exact ledger invariants."""
    start_date = as_of - timedelta(days=history_days - 1)
    window_start_idx = history_days - 30  # Last 30 days inclusive: [as_of - 29 .. as_of]

    # --- MED-G1: Partial reservation + FEFO + BR-3 at retention (surplus 0) ---
    _simulate_steady_series(
        builder, "BR-1", "MED-G1", "B-G1-BR1", "LOT-G1-1",
        opening_qty=124.0,
        daily_sales=[2.0] * history_days,
        start_date=start_date,
        expiry_date=as_of + timedelta(days=180),
        status="AVAILABLE",
        true_daily_demand=2.0,
    )
    # BR-2 has B-G1-OLD (qty=20, reserved=10, exp +45) + B-G1-NEW (qty=40, exp +180)
    # Simulate BR-2 sales on B-G1-OLD (opening 140 - 120 = 20), plus receipt of B-G1-NEW at as_of - 10
    br2_bal = 140.0
    _append_tx(
        builder, "BR-2", "MED-G1", "B-G1-OLD",
        _iso_dt(start_date, 0, 0), "OPENING_BALANCE", 140.0, br2_bal, "INIT-B-G1-OLD",
    )
    new_receipt_day = as_of - timedelta(days=10)
    for idx in range(history_days):
        day = start_date + timedelta(days=idx)
        if day == new_receipt_day:
            br2_bal += 40.0
            _append_tx(
                builder, "BR-2", "MED-G1", "B-G1-NEW",
                _iso_dt(day, 8, 0), "PURCHASE_RECEIPT", 40.0, br2_bal, "PO-INIT-G1-NEW",
            )
        sale_id = _append_sale(builder, "BR-2", "MED-G1", day, 2.0)
        br2_bal -= 2.0
        _append_tx(
            builder, "BR-2", "MED-G1", "B-G1-OLD",
            _iso_dt(day, 12, 0), "SALE", -2.0, br2_bal, sale_id,
        )
    _append_batch(
        builder,
        _SimBatch(
            "B-G1-OLD", "BR-2", "MED-G1", "LOT-G1-OLD",
            quantity=20.0, reserved_quantity=10.0,
            expiry_date=as_of + timedelta(days=45), status="AVAILABLE",
            received_at=datetime.combine(start_date, time(0, 0), tzinfo=timezone.utc),
        ),
    )
    _append_batch(
        builder,
        _SimBatch(
            "B-G1-NEW", "BR-2", "MED-G1", "LOT-G1-NEW",
            quantity=40.0, reserved_quantity=0.0,
            expiry_date=as_of + timedelta(days=180), status="AVAILABLE",
            received_at=datetime.combine(new_receipt_day, time(8, 0), tzinfo=timezone.utc),
        ),
    )
    builder.ground_truth.append(
        {
            "branch_id": "BR-2", "medicine_id": "MED-G1",
            "true_daily_demand": "2", "demand_pattern": "golden",
            "stockout_days_count": "0", "censored_unmet_units": "0",
        }
    )
    _simulate_steady_series(
        builder, "BR-3", "MED-G1", "B-G1-BR3", "LOT-G1-3",
        opening_qty=67.0,
        daily_sales=[1.0] * history_days,
        start_date=start_date,
        expiry_date=as_of + timedelta(days=150),
        status="AVAILABLE",
        true_daily_demand=1.0,
    )

    # --- MED-G2: Expired batch + B-G2-SOON (20d < 30d at arrival) + BR-3 surplus 0 ---
    # BR-1: 58 valid days of 2/day, then last 2 days stockout (0 balance) -> ADD=2.0, current=0
    g2_br1_sales = [2.0] * (history_days - 2) + [0.0, 0.0]
    _simulate_steady_series(
        builder, "BR-1", "MED-G2", "B-G2-BR1", "LOT-G2-1",
        opening_qty=sum(g2_br1_sales),
        daily_sales=g2_br1_sales,
        start_date=start_date,
        expiry_date=as_of + timedelta(days=180),
        status="AVAILABLE",
        true_daily_demand=2.0,
    )
    # BR-2: B-G2-EXP (50), B-G2-SOON (30), B-G2-VALID (ending 20)
    br2_g2_bal = 50.0
    _append_tx(
        builder, "BR-2", "MED-G2", "B-G2-EXP",
        _iso_dt(start_date, 0, 0), "OPENING_BALANCE", 50.0, br2_g2_bal, "INIT-B-G2-EXP",
    )
    br2_g2_bal += 30.0
    _append_tx(
        builder, "BR-2", "MED-G2", "B-G2-SOON",
        _iso_dt(start_date, 0, 1), "OPENING_BALANCE", 30.0, br2_g2_bal, "INIT-B-G2-SOON",
    )
    br2_g2_bal += 80.0
    _append_tx(
        builder, "BR-2", "MED-G2", "B-G2-VALID",
        _iso_dt(start_date, 0, 2), "OPENING_BALANCE", 80.0, br2_g2_bal, "INIT-B-G2-VALID",
    )
    for idx in range(history_days):
        day = start_date + timedelta(days=idx)
        sale_id = _append_sale(builder, "BR-2", "MED-G2", day, 1.0)
        br2_g2_bal -= 1.0
        _append_tx(
            builder, "BR-2", "MED-G2", "B-G2-VALID",
            _iso_dt(day, 13, 0), "SALE", -1.0, br2_g2_bal, sale_id,
        )
    _append_batch(
        builder,
        _SimBatch(
            "B-G2-EXP", "BR-2", "MED-G2", "LOT-G2-EXP",
            50.0, 0.0, as_of - timedelta(days=5), "EXPIRED",
            datetime.combine(start_date, time(0, 0), tzinfo=timezone.utc),
        ),
    )
    _append_batch(
        builder,
        _SimBatch(
            "B-G2-SOON", "BR-2", "MED-G2", "LOT-G2-SOON",
            30.0, 0.0, as_of + timedelta(days=20), "AVAILABLE",
            datetime.combine(start_date, time(0, 1), tzinfo=timezone.utc),
        ),
    )
    _append_batch(
        builder,
        _SimBatch(
            "B-G2-VALID", "BR-2", "MED-G2", "LOT-G2-VALID",
            20.0, 0.0, as_of + timedelta(days=120), "AVAILABLE",
            datetime.combine(start_date, time(0, 2), tzinfo=timezone.utc),
        ),
    )
    builder.ground_truth.append(
        {
            "branch_id": "BR-2", "medicine_id": "MED-G2",
            "true_daily_demand": "1", "demand_pattern": "golden",
            "stockout_days_count": "0", "censored_unmet_units": "0",
        }
    )
    _simulate_steady_series(
        builder, "BR-3", "MED-G2", "B-G2-BR3", "LOT-G2-3",
        opening_qty=67.0,
        daily_sales=[1.0] * history_days,
        start_date=start_date,
        expiry_date=as_of + timedelta(days=150),
        status="AVAILABLE",
        true_daily_demand=1.0,
    )

    # --- MED-G3: Retention protection + Multi-source split + Deficit > Supply ---
    _simulate_steady_series(
        builder, "BR-1", "MED-G3", "B-G3-BR1", "LOT-G3-1",
        opening_qty=186.0, daily_sales=[3.0] * history_days,
        start_date=start_date, expiry_date=as_of + timedelta(days=180),
        status="AVAILABLE", true_daily_demand=3.0,
    )
    _simulate_steady_series(
        builder, "BR-2", "MED-G3", "B-G3-BR2", "LOT-G3-2",
        opening_qty=144.0, daily_sales=[2.0] * history_days,
        start_date=start_date, expiry_date=as_of + timedelta(days=180),
        status="AVAILABLE", true_daily_demand=2.0,
    )
    _simulate_steady_series(
        builder, "BR-3", "MED-G3", "B-G3-BR3", "LOT-G3-3",
        opening_qty=79.0, daily_sales=[1.0] * history_days,
        start_date=start_date, expiry_date=as_of + timedelta(days=180),
        status="AVAILABLE", true_daily_demand=1.0,
    )

    # --- MED-G4: Zero demand + Near expiry at BR-2 + small unsold stock at BR-1, BR-3 ---
    _simulate_steady_series(
        builder, "BR-1", "MED-G4", "B-G4-BR1", "LOT-G4-1",
        opening_qty=5.0, daily_sales=[0.0] * history_days,
        start_date=start_date, expiry_date=as_of + timedelta(days=180),
        status="AVAILABLE", demand_pattern="zero", true_daily_demand=0.0,
    )
    _simulate_steady_series(
        builder, "BR-2", "MED-G4", "B-G4-BR2", "LOT-G4-2",
        opening_qty=30.0, daily_sales=[0.0] * history_days,
        start_date=start_date, expiry_date=as_of + timedelta(days=40),
        status="AVAILABLE", demand_pattern="zero", true_daily_demand=0.0,
    )
    _simulate_steady_series(
        builder, "BR-3", "MED-G4", "B-G4-BR3", "LOT-G4-3",
        opening_qty=5.0, daily_sales=[0.0] * history_days,
        start_date=start_date, expiry_date=as_of + timedelta(days=180),
        status="AVAILABLE", demand_pattern="zero", true_daily_demand=0.0,
    )

    # --- MED-G5: Returns, cancelled sales, multi-row days, and 8 stockout days ---
    # Pre-window (30 days): opening 30 on B-G5-PRE, sell 1/day -> hits 0 before window
    bal_g5 = 30.0
    _append_tx(
        builder, "BR-1", "MED-G5", "B-G5-PRE",
        _iso_dt(start_date, 0, 0), "OPENING_BALANCE", 30.0, bal_g5, "INIT-B-G5-PRE",
    )
    for idx in range(window_start_idx):
        day = start_date + timedelta(days=idx)
        sale_id = _append_sale(builder, "BR-1", "MED-G5", day, 1.0)
        bal_g5 -= 1.0
        _append_tx(
            builder, "BR-1", "MED-G5", "B-G5-PRE",
            _iso_dt(day, 11, 0), "SALE", -1.0, bal_g5, sale_id,
        )
    _append_batch(
        builder,
        _SimBatch(
            "B-G5-PRE", "BR-1", "MED-G5", "LOT-G5-PRE",
            0.0, 0.0, as_of + timedelta(days=180), "UNAVAILABLE",
            datetime.combine(start_date, time(0, 0), tzinfo=timezone.utc),
        ),
    )
    # Days 0..7 inside 30-day window -> 8 stockout days (bal_g5 == 0)
    # Day 8 inside window -> receipt +65 on B-G5-BR1, then sale(10, cancelled=2, returned=4)
    receipt_day = start_date + timedelta(days=window_start_idx + 8)
    bal_g5 += 65.0
    _append_tx(
        builder, "BR-1", "MED-G5", "B-G5-BR1",
        _iso_dt(receipt_day, 8, 0), "PURCHASE_RECEIPT", 65.0, bal_g5, "PO-INIT-G5",
    )
    sale_ret_id = _append_sale(
        builder, "BR-1", "MED-G5", receipt_day,
        quantity_sold=10.0, returned_quantity=4.0, cancelled_quantity=2.0,
        is_cancelled=False, sale_status="PARTIALLY_RETURNED",
    )
    bal_g5 -= 8.0  # -(quantity_sold - cancelled_quantity) = -(10 - 2)
    _append_tx(
        builder, "BR-1", "MED-G5", "B-G5-BR1",
        _iso_dt(receipt_day, 10, 0), "SALE", -8.0, bal_g5, sale_ret_id,
    )
    bal_g5 += 4.0  # +returned_quantity
    _append_tx(
        builder, "BR-1", "MED-G5", "B-G5-BR1",
        _iso_dt(receipt_day, 18, 0), "RETURN", 4.0, bal_g5, sale_ret_id,
    )
    # Day 9 inside window -> fully cancelled sale (0 ledger entries)
    cancel_day = start_date + timedelta(days=window_start_idx + 9)
    _append_sale(
        builder, "BR-1", "MED-G5", cancel_day,
        quantity_sold=15.0, returned_quantity=0.0, cancelled_quantity=0.0,
        is_cancelled=True, sale_status="CANCELLED",
    )
    # Days 10..29 inside window (20 days): 2 rows/day (1 + 2 = 3/day -> 60 total)
    for w_idx in range(10, 30):
        day = start_date + timedelta(days=window_start_idx + w_idx)
        for c_idx, chunk in enumerate((1.0, 2.0)):
            sale_id = _append_sale(builder, "BR-1", "MED-G5", day, chunk)
            bal_g5 -= chunk
            _append_tx(
                builder, "BR-1", "MED-G5", "B-G5-BR1",
                _iso_dt(day, 10 + c_idx * 5, 0), "SALE", -chunk, bal_g5, sale_id,
            )
    _append_batch(
        builder,
        _SimBatch(
            "B-G5-BR1", "BR-1", "MED-G5", "LOT-G5-1",
            bal_g5, 0.0, as_of + timedelta(days=180), "AVAILABLE",
            datetime.combine(receipt_day, time(8, 0), tzinfo=timezone.utc),
        ),
    )
    builder.ground_truth.append(
        {
            "branch_id": "BR-1", "medicine_id": "MED-G5",
            "true_daily_demand": _fmt_num(64.0 / 22.0), "demand_pattern": "golden",
            "stockout_days_count": "8", "censored_unmet_units": "0",
        }
    )
    _simulate_steady_series(
        builder, "BR-2", "MED-G5", "B-G5-BR2", "LOT-G5-2",
        opening_qty=75.0, daily_sales=[1.0] * history_days,
        start_date=start_date, expiry_date=as_of + timedelta(days=180),
        status="AVAILABLE", true_daily_demand=1.0,
    )
    _simulate_steady_series(
        builder, "BR-3", "MED-G5", "B-G5-BR3", "LOT-G5-3",
        opening_qty=75.0, daily_sales=[1.0] * history_days,
        start_date=start_date, expiry_date=as_of + timedelta(days=180),
        status="AVAILABLE", true_daily_demand=1.0,
    )

    # --- MED-G6: Sequential timely inflows (TR +4d/-, PO +4d, PO +20d late) ---
    _simulate_steady_series(
        builder, "BR-1", "MED-G6", "B-G6-BR1", "LOT-G6-1",
        opening_qty=128.0, daily_sales=[2.0] * history_days,
        start_date=start_date, expiry_date=as_of + timedelta(days=180),
        status="AVAILABLE", true_daily_demand=2.0,
    )
    _simulate_steady_series(
        builder, "BR-2", "MED-G6", "B-G6-BR2", "LOT-G6-2",
        opening_qty=134.0, daily_sales=[2.0] * history_days,
        start_date=start_date, expiry_date=as_of + timedelta(days=180),
        status="AVAILABLE", true_daily_demand=2.0,
    )
    _simulate_steady_series(
        builder, "BR-3", "MED-G6", "B-G6-BR3", "LOT-G6-3",
        opening_qty=134.0, daily_sales=[2.0] * history_days,
        start_date=start_date, expiry_date=as_of + timedelta(days=180),
        status="AVAILABLE", true_daily_demand=2.0,
    )
    builder.transfers.append(
        {
            "transfer_id": "TR-G6",
            "source_branch_id": "BR-2",
            "destination_branch_id": "BR-1",
            "medicine_id": "MED-G6",
            "batch_id": "B-G6-BR2",
            "quantity": "10",
            "status": "IN_TRANSIT",
            "expected_arrival_date": (as_of + timedelta(days=2)).isoformat(),
            "created_at": _iso_dt(as_of - timedelta(days=1), 9, 0),
        }
    )
    builder.purchase_orders.extend(
        [
            {
                "purchase_order_id": "PO-G6-ONTIME",
                "branch_id": "BR-1",
                "medicine_id": "MED-G6",
                "ordered_quantity": "6",
                "received_quantity": "0",
                "status": "ORDERED",
                "expected_arrival_date": (as_of + timedelta(days=4)).isoformat(),
                "supplier_moq": "",
                "supplier_pack_size": "",
            },
            {
                "purchase_order_id": "PO-G6-LATE",
                "branch_id": "BR-1",
                "medicine_id": "MED-G6",
                "ordered_quantity": "20",
                "received_quantity": "0",
                "status": "ORDERED",
                "expected_arrival_date": (as_of + timedelta(days=20)).isoformat(),
                "supplier_moq": "",
                "supplier_pack_size": "",
            },
        ]
    )


def _build_randomized_series(
    builder: _LedgerBuilder,
    rng: random.Random,
    as_of: date,
    history_days: int,
    medicines: list[dict[str, Any]],
    branches: list[dict[str, Any]],
) -> None:
    """Simulate realistic randomized series with censoring and periodic replenishment."""
    start_date = as_of - timedelta(days=history_days - 1)
    patterns = ("steady", "volatile", "stockout_prone", "low_demand")

    for m_idx, med in enumerate(medicines):
        med_id = med["medicine_id"]
        for b_idx, branch in enumerate(branches):
            branch_id = branch["branch_id"]
            pattern = patterns[(m_idx + b_idx) % len(patterns)]

            if pattern == "steady":
                true_rate = float(rng.randint(2, 5))
                init_qty = float(rng.randint(60, 140))
            elif pattern == "volatile":
                true_rate = float(rng.randint(3, 6))
                init_qty = float(rng.randint(80, 160))
            elif pattern == "stockout_prone":
                true_rate = float(rng.randint(3, 5))
                init_qty = float(rng.randint(25, 50))
            else:
                true_rate = 0.5
                init_qty = float(rng.randint(15, 40))

            batches: list[_SimBatch] = [
                _SimBatch(
                    batch_id=f"B-{med_id}-{branch_id}-1",
                    branch_id=branch_id,
                    medicine_id=med_id,
                    batch_number=f"LOT-{med_id}-{branch_id}-1",
                    quantity=init_qty,
                    reserved_quantity=0.0,
                    expiry_date=as_of + timedelta(days=rng.randint(90, 240)),
                    status="AVAILABLE",
                    received_at=datetime.combine(start_date, time(0, 0), tzinfo=timezone.utc),
                )
            ]
            running_balance = init_qty
            _append_tx(
                builder, branch_id, med_id, batches[0].batch_id,
                _iso_dt(start_date, 0, 0), "OPENING_BALANCE", init_qty,
                running_balance, f"INIT-{batches[0].batch_id}",
            )

            stockout_days = 0
            censored_units = 0.0
            batch_counter = 1

            for idx in range(history_days):
                day = start_date + timedelta(days=idx)
                # Periodic replenishment except during intentional stockout windows
                if running_balance <= true_rate * 2 and not (pattern == "stockout_prone" and 20 <= idx <= 35):
                    if rng.random() < 0.35:
                        batch_counter += 1
                        replenish_qty = float(rng.randint(40, 90))
                        new_batch = _SimBatch(
                            batch_id=f"B-{med_id}-{branch_id}-{batch_counter}",
                            branch_id=branch_id,
                            medicine_id=med_id,
                            batch_number=f"LOT-{med_id}-{branch_id}-{batch_counter}",
                            quantity=replenish_qty,
                            reserved_quantity=0.0,
                            expiry_date=as_of + timedelta(days=rng.randint(120, 300)),
                            status="AVAILABLE",
                            received_at=datetime.combine(day, time(8, 0), tzinfo=timezone.utc),
                        )
                        batches.append(new_batch)
                        running_balance += replenish_qty
                        _append_tx(
                            builder, branch_id, med_id, new_batch.batch_id,
                            _iso_dt(day, 8, 0), "PURCHASE_RECEIPT", replenish_qty,
                            running_balance, f"PO-SIM-{new_batch.batch_id}",
                        )

                # Draw latent demand
                if pattern == "volatile":
                    latent = float(rng.choice([0, 1, int(true_rate), int(true_rate * 2.5)]))
                elif pattern == "low_demand":
                    latent = 1.0 if rng.random() < true_rate else 0.0
                else:
                    latent = float(max(0, round(true_rate + rng.choice([-1, 0, 0, 1]))))

                fulfilled = min(latent, running_balance)
                censored_units += max(0.0, latent - fulfilled)

                if fulfilled > 0:
                    # Deduct FEFO across active batches and optionally split into 2 sales rows
                    remaining_to_sell = fulfilled
                    chunks = (
                        [1.0, fulfilled - 1.0]
                        if (fulfilled >= 3 and rng.random() < 0.25)
                        else [fulfilled]
                    )
                    for c_idx, chunk in enumerate(chunks):
                        sale_id = _append_sale(builder, branch_id, med_id, day, chunk)
                        rem_chunk = chunk
                        for b in sorted(batches, key=lambda x: x.expiry_date):
                            if b.quantity <= 0:
                                continue
                            take = min(b.quantity, rem_chunk)
                            b.quantity -= take
                            running_balance -= take
                            rem_chunk -= take
                            _append_tx(
                                builder, branch_id, med_id, b.batch_id,
                                _iso_dt(day, 10 + c_idx * 4, 0), "SALE", -take,
                                running_balance, sale_id,
                            )
                            if rem_chunk <= 0:
                                break
                        remaining_to_sell -= chunk

                if running_balance <= 0.0:
                    stockout_days += 1

            for b in batches:
                _append_batch(builder, b)

            builder.ground_truth.append(
                {
                    "branch_id": branch_id,
                    "medicine_id": med_id,
                    "true_daily_demand": _fmt_num(true_rate),
                    "demand_pattern": pattern,
                    "stockout_days_count": str(stockout_days),
                    "censored_unmet_units": _fmt_num(censored_units),
                }
            )


def _write_csv(path: Path, fieldnames: list[str], rows: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=fieldnames, lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)


def generate_synthetic_dataset(
    data_dir: Path | str,
    eval_dir: Path | str,
    as_of: date,
    seed: int = 42,
    history_days: int = 60,
) -> tuple[Path, Path]:
    """Generate deterministic operational CSVs in `data_dir` and ground truth in `eval_dir`."""
    if history_days < 30:
        raise ValueError("history_days must be >= 30 to cover the default demand window")

    out_data = Path(data_dir)
    out_eval = Path(eval_dir)
    rng = random.Random(seed)
    builder = _LedgerBuilder()

    branches = [
        {"branch_id": "BR-1", "name": "Central Pharmacy", "is_active": "true"},
        {"branch_id": "BR-2", "name": "North Pharmacy", "is_active": "true"},
        {"branch_id": "BR-3", "name": "South Pharmacy", "is_active": "true"},
    ]

    golden_medicines = [
        {"medicine_id": "MED-G1", "name": "Golden Amoxicillin 500mg", "code": "G001", "base_unit": "unit", "pack_size": "1", "is_active": "true"},
        {"medicine_id": "MED-G2", "name": "Golden Azithromycin 250mg", "code": "G002", "base_unit": "unit", "pack_size": "1", "is_active": "true"},
        {"medicine_id": "MED-G3", "name": "Golden Metformin 850mg", "code": "G003", "base_unit": "unit", "pack_size": "1", "is_active": "true"},
        {"medicine_id": "MED-G4", "name": "Golden Atorvastatin 20mg", "code": "G004", "base_unit": "unit", "pack_size": "1", "is_active": "true"},
        {"medicine_id": "MED-G5", "name": "Golden Omeprazole 20mg", "code": "G005", "base_unit": "unit", "pack_size": "1", "is_active": "true"},
        {"medicine_id": "MED-G6", "name": "Golden Paracetamol 500mg", "code": "G006", "base_unit": "unit", "pack_size": "1", "is_active": "true"},
    ]
    random_medicines = [
        {
            "medicine_id": f"MED-R{i}",
            "name": f"Synthetic Medicine {i}",
            "code": f"R{i:03d}",
            "base_unit": "tablet",
            "pack_size": str(rng.choice([1, 10, 20, 30])),
            "is_active": "true",
        }
        for i in range(1, 10)
    ]
    medicines = golden_medicines + random_medicines

    _build_golden_scenarios(builder, as_of=as_of, history_days=history_days)
    _build_randomized_series(
        builder, rng=rng, as_of=as_of, history_days=history_days,
        medicines=random_medicines, branches=branches,
    )

    _write_csv(out_data / "branches.csv", ["branch_id", "name", "is_active"], branches)
    _write_csv(
        out_data / "medicines.csv",
        ["medicine_id", "name", "code", "base_unit", "pack_size", "is_active"],
        medicines,
    )
    _write_csv(
        out_data / "inventory_batches.csv",
        [
            "batch_id", "branch_id", "medicine_id", "batch_number",
            "quantity", "reserved_quantity", "expiry_date", "status", "received_at",
        ],
        builder.batches,
    )
    _write_csv(
        out_data / "sales_history.csv",
        [
            "sale_id", "branch_id", "medicine_id", "sale_date",
            "quantity_sold", "returned_quantity", "cancelled_quantity",
            "is_cancelled", "sale_status",
        ],
        builder.sales,
    )
    _write_csv(
        out_data / "inventory_transactions.csv",
        [
            "transaction_id", "branch_id", "medicine_id", "batch_id",
            "transaction_at", "transaction_type", "quantity_delta",
            "balance_after", "balance_scope", "reference_id",
        ],
        builder.transactions,
    )
    _write_csv(
        out_data / "transfers.csv",
        [
            "transfer_id", "source_branch_id", "destination_branch_id",
            "medicine_id", "batch_id", "quantity", "status",
            "expected_arrival_date", "created_at",
        ],
        builder.transfers,
    )
    _write_csv(
        out_data / "purchase_orders.csv",
        [
            "purchase_order_id", "branch_id", "medicine_id",
            "ordered_quantity", "received_quantity", "status",
            "expected_arrival_date", "supplier_moq", "supplier_pack_size",
        ],
        builder.purchase_orders,
    )
    _write_csv(
        out_eval / "ground_truth_demand.csv",
        [
            "branch_id", "medicine_id", "true_daily_demand",
            "demand_pattern", "stockout_days_count", "censored_unmet_units",
        ],
        builder.ground_truth,
    )
    return out_data, out_eval
