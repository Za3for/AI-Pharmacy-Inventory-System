"""Rerunnable data-quality report generator for any InventoryReadRepository.

Designed in pure Python + Pydantic so it runs identically against CsvDataRepository
or a future read-only MySQL repository without requiring pandas.
"""

from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from datetime import date, timedelta
from pathlib import Path

from pydantic import BaseModel, ConfigDict

from pharmacy_ai.data_access.csv_repository import CsvDataRepository
from pharmacy_ai.data_access.repository import InventoryReadRepository


class TableQualitySummary(BaseModel):
    """Row count and key quality metrics for a repository snapshot."""

    model_config = ConfigDict(frozen=True)

    branches_count: int
    active_branches_count: int
    medicines_count: int
    active_medicines_count: int
    batches_count: int
    empty_batches_count: int
    expired_batches_count: int
    near_expiry_batches_count: int
    partially_reserved_batches_count: int
    batch_status_counts: dict[str, int]
    total_physical_quantity: float
    total_reserved_quantity: float
    sales_rows_count: int
    cancelled_sales_count: int
    returned_sales_count: int
    partial_cancelled_sales_count: int
    multi_row_sale_days_count: int
    total_gross_sold: float
    total_net_sold: float
    transactions_count: int
    tx_type_counts: dict[str, int]
    min_balance_after: float | None
    max_abs_batch_ledger_diff: float
    transfers_count: int
    purchase_orders_count: int
    purchase_orders_missing_supplier_meta: int


def build_data_quality_summary(
    repo: InventoryReadRepository,
    as_of: date,
    near_expiry_days: int = 60,
) -> TableQualitySummary:
    """Inspect a read-only repository snapshot at explicit `as_of` and summarize quality."""
    branches = repo.get_branches()
    medicines = repo.get_medicines()
    batches = repo.get_batches()
    sales = repo.get_sales_history()
    txs = repo.get_inventory_transactions()
    transfers = repo.get_confirmed_transfers()
    pos = repo.get_open_purchase_orders()

    status_counts = Counter(b.status for b in batches)
    empty_batches = sum(1 for b in batches if b.quantity <= 0.0)
    expired_batches = sum(1 for b in batches if b.expiry_date < as_of)
    near_expiry_cutoff = as_of + timedelta(days=near_expiry_days)
    near_expiry_batches = sum(
        1 for b in batches if as_of <= b.expiry_date <= near_expiry_cutoff
    )
    reserved_batches = sum(1 for b in batches if b.reserved_quantity > 0.0)

    day_counts: dict[tuple[str, str, date], int] = defaultdict(int)
    for sale in sales:
        day_counts[(sale.branch_id, sale.medicine_id, sale.sale_date)] += 1

    tx_types = Counter(t.transaction_type for t in txs)
    min_balance = min((t.balance_after for t in txs), default=None)

    deltas_by_batch: dict[str, float] = defaultdict(float)
    for tx in txs:
        if tx.batch_id is not None:
            deltas_by_batch[tx.batch_id] += tx.quantity_delta

    max_diff = 0.0
    for batch in batches:
        diff = abs(deltas_by_batch.get(batch.batch_id, 0.0) - batch.quantity)
        if diff > max_diff:
            max_diff = diff

    missing_supplier_meta = sum(
        1 for po in pos if po.supplier_moq is None or po.supplier_pack_size is None
    )

    return TableQualitySummary(
        branches_count=len(branches),
        active_branches_count=sum(1 for b in branches if b.is_active),
        medicines_count=len(medicines),
        active_medicines_count=sum(1 for m in medicines if m.is_active),
        batches_count=len(batches),
        empty_batches_count=empty_batches,
        expired_batches_count=expired_batches,
        near_expiry_batches_count=near_expiry_batches,
        partially_reserved_batches_count=reserved_batches,
        batch_status_counts=dict(sorted(status_counts.items())),
        total_physical_quantity=sum(b.quantity for b in batches),
        total_reserved_quantity=sum(b.reserved_quantity for b in batches),
        sales_rows_count=len(sales),
        cancelled_sales_count=sum(1 for s in sales if s.is_cancelled),
        returned_sales_count=sum(1 for s in sales if s.returned_quantity > 0.0),
        partial_cancelled_sales_count=sum(1 for s in sales if s.cancelled_quantity > 0.0),
        multi_row_sale_days_count=sum(1 for c in day_counts.values() if c > 1),
        total_gross_sold=sum(s.quantity_sold for s in sales),
        total_net_sold=sum(s.net_quantity_sold for s in sales),
        transactions_count=len(txs),
        tx_type_counts=dict(sorted(tx_types.items())),
        min_balance_after=min_balance,
        max_abs_batch_ledger_diff=max_diff,
        transfers_count=len(transfers),
        purchase_orders_count=len(pos),
        purchase_orders_missing_supplier_meta=missing_supplier_meta,
    )


def format_data_quality_markdown(
    summary: TableQualitySummary,
    as_of: date,
    source_label: str,
    notes: list[str] | None = None,
) -> str:
    """Format a TableQualitySummary as a readable Markdown report."""
    lines = [
        "# Data Quality Report",
        "",
        f"- **Source:** `{source_label}`",
        f"- **Snapshot reference (`as_of`):** `{as_of.isoformat()}`",
        "",
        "## 1. Table Volume & Master Coverage",
        f"- **Branches:** {summary.branches_count} total ({summary.active_branches_count} active)",
        f"- **Medicines:** {summary.medicines_count} total ({summary.active_medicines_count} active)",
        f"- **Inventory Batches:** {summary.batches_count} rows",
        f"- **Sales History:** {summary.sales_rows_count} rows",
        f"- **Inventory Transactions:** {summary.transactions_count} rows",
        f"- **Confirmed Transfers:** {summary.transfers_count} rows",
        f"- **Open Purchase Orders:** {summary.purchase_orders_count} rows "
        f"({summary.purchase_orders_missing_supplier_meta} without supplier MOQ/pack metadata)",
        "",
        "## 2. Batch Quality & Availability",
        f"- **Status counts:** `{summary.batch_status_counts}`",
        f"- **Empty (zero-quantity) batches (`quantity == 0`):** {summary.empty_batches_count} of {summary.batches_count} "
        "(must be excluded from candidate/FEFO selection)",
        f"- **Expired batches (`expiry_date < as_of`):** {summary.expired_batches_count}",
        f"- **Near-expiry batches (`0 <= days <= 60`):** {summary.near_expiry_batches_count}",
        f"- **Partially reserved batches (`reserved_quantity > 0`):** {summary.partially_reserved_batches_count}",
        f"- **Total physical quantity:** {summary.total_physical_quantity:.2f} | "
        f"**Total reserved quantity:** {summary.total_reserved_quantity:.2f}",
        "",
        "## 3. Sales, Returns & Cancellations",
        f"- **Fully cancelled rows (`is_cancelled=True`):** {summary.cancelled_sales_count}",
        f"- **Rows with returns (`returned_quantity > 0`):** {summary.returned_sales_count}",
        f"- **Rows with partial cancellations (`cancelled_quantity > 0`):** {summary.partial_cancelled_sales_count}",
        f"- **Branch-medicine days with multiple sale rows:** {summary.multi_row_sale_days_count}",
        f"- **Total gross quantity sold:** {summary.total_gross_sold:.2f} | "
        f"**Total net quantity sold:** {summary.total_net_sold:.2f}",
        "",
        "## 4. Ledger Integrity",
        f"- **Transaction types:** `{summary.tx_type_counts}`",
        f"- **Minimum `balance_after`:** {summary.min_balance_after}",
        f"- **Max absolute batch-vs-ledger diff (`|sum(delta) - batch.quantity|`):** "
        f"{summary.max_abs_batch_ledger_diff:.6f}",
    ]
    if notes:
        lines.extend(["", "## 5. Dataset Notes & Limitations"])
        for note in notes:
            lines.append(f"- {note}")
    lines.append("")
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(description="Run data-quality audit on a CSV repository.")
    parser.add_argument("--data-dir", type=Path, default=Path("data/synthetic"))
    parser.add_argument("--as-of", type=date.fromisoformat, required=True, help="Explicit YYYY-MM-DD date")
    parser.add_argument("--out", type=Path, default=None, help="Optional output markdown file path")
    parser.add_argument("--note", action="append", default=[], help="Optional dataset note to include")
    args = parser.parse_args()

    repo = CsvDataRepository(args.data_dir)
    summary = build_data_quality_summary(repo, as_of=args.as_of)
    md = format_data_quality_markdown(
        summary,
        as_of=args.as_of,
        source_label=str(args.data_dir),
        notes=args.note or None,
    )
    if args.out is not None:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(md, encoding="utf-8")
    else:
        print(md)


if __name__ == "__main__":
    main()
