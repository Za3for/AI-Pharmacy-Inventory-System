"""Tests for Step 3: rerunnable data-quality report and sale-ledger delta invariant."""

from __future__ import annotations

from collections import defaultdict
from datetime import date
from pathlib import Path

import pytest

from pharmacy_ai.data_access import CsvDataRepository
from pharmacy_ai.data_access.data_quality_report import (
    build_data_quality_summary,
    format_data_quality_markdown,
)
from pharmacy_ai.synthetic import generate_synthetic_dataset

AS_OF = date(2026, 12, 1)


def test_data_quality_report_runs_on_repository(tmp_path: Path) -> None:
    data_dir, _ = generate_synthetic_dataset(tmp_path / "data", tmp_path / "eval", as_of=AS_OF, seed=42)
    repo = CsvDataRepository(data_dir)

    summary = build_data_quality_summary(repo, as_of=AS_OF)
    assert summary.branches_count == 3
    assert summary.medicines_count == 15
    assert summary.batches_count == 98
    assert summary.empty_batches_count == 47
    assert summary.expired_batches_count == 1
    assert summary.near_expiry_batches_count == 3
    assert summary.partially_reserved_batches_count == 1
    assert summary.max_abs_batch_ledger_diff == pytest.approx(0.0)
    assert summary.min_balance_after == pytest.approx(0.0)

    markdown = format_data_quality_markdown(
        summary,
        as_of=AS_OF,
        source_label="data/synthetic",
        notes=["47 of 98 batches are empty."],
    )
    assert "# Data Quality Report" in markdown
    assert "47 of 98" in markdown


def test_non_cancelled_sale_ledger_deltas_match_rule(tmp_path: Path) -> None:
    """For every non-cancelled sale, linked SALE deltas via reference_id == -(sold - cancelled)."""
    data_dir, _ = generate_synthetic_dataset(tmp_path / "data", tmp_path / "eval", as_of=AS_OF, seed=42)
    repo = CsvDataRepository(data_dir)

    tx_by_ref: dict[str, list] = defaultdict(list)
    for tx in repo.get_inventory_transactions():
        if tx.reference_id is not None:
            tx_by_ref[tx.reference_id].append(tx)

    non_cancelled_sales = [s for s in repo.get_sales_history() if not s.is_cancelled]
    assert len(non_cancelled_sales) > 0

    for sale in non_cancelled_sales:
        linked = tx_by_ref[sale.sale_id]
        sale_delta = sum(t.quantity_delta for t in linked if t.transaction_type == "SALE")
        assert sale_delta == pytest.approx(-(sale.quantity_sold - sale.cancelled_quantity))
        return_delta = sum(t.quantity_delta for t in linked if t.transaction_type == "RETURN")
        assert return_delta == pytest.approx(sale.returned_quantity)
