"""Read-only CSV-backed implementation of InventoryReadRepository."""

from __future__ import annotations

import csv
from collections.abc import Sequence
from datetime import date, datetime
from pathlib import Path
from typing import Any

from .models import (
    Branch,
    ConfirmedTransfer,
    InventoryBatch,
    InventoryTransaction,
    Medicine,
    OpenPurchaseOrder,
    SaleRecord,
)


def _clean_optional(value: Any) -> Any:
    """Convert empty CSV strings or None to None for Pydantic validation."""
    if value is None:
        return None
    if isinstance(value, str):
        stripped = value.strip()
        return None if stripped == "" else stripped
    return value


def _parse_bool(value: Any, default: bool = False) -> bool:
    cleaned = _clean_optional(value)
    if cleaned is None:
        return default
    if isinstance(cleaned, bool):
        return cleaned
    if isinstance(cleaned, (int, float)):
        return bool(cleaned)
    text = str(cleaned).strip().lower()
    if text in {"true", "1", "yes", "y"}:
        return True
    if text in {"false", "0", "no", "n"}:
        return False
    raise ValueError(f"Cannot parse boolean value from {value!r}")


class CsvDataRepository:
    """Read-only repository backed by CSV tables in a directory."""

    REQUIRED_FILES = (
        "branches.csv",
        "medicines.csv",
        "inventory_batches.csv",
        "sales_history.csv",
        "inventory_transactions.csv",
        "transfers.csv",
        "purchase_orders.csv",
    )

    def __init__(self, data_dir: Path | str) -> None:
        self.data_dir = Path(data_dir)
        if not self.data_dir.exists():
            raise FileNotFoundError(f"CSV data directory does not exist: {self.data_dir}")

    def _read_csv_rows(self, filename: str) -> list[dict[str, str]]:
        file_path = self.data_dir / filename
        if not file_path.exists():
            raise FileNotFoundError(f"Required CSV file not found: {file_path}")
        with file_path.open("r", encoding="utf-8", newline="") as fh:
            return list(csv.DictReader(fh))

    def get_branches(self) -> list[Branch]:
        rows = self._read_csv_rows("branches.csv")
        return [
            Branch(
                branch_id=str(row["branch_id"]).strip(),
                name=str(row["name"]).strip(),
                is_active=_parse_bool(row.get("is_active"), default=True),
            )
            for row in rows
        ]

    def get_medicines(self) -> list[Medicine]:
        rows = self._read_csv_rows("medicines.csv")
        results: list[Medicine] = []
        for row in rows:
            code = _clean_optional(row.get("code"))
            pack_size = _clean_optional(row.get("pack_size"))
            base_unit = _clean_optional(row.get("base_unit"))
            results.append(
                Medicine(
                    medicine_id=str(row["medicine_id"]).strip(),
                    name=str(row["name"]).strip(),
                    code=str(code) if code is not None else None,
                    base_unit=str(base_unit) if base_unit is not None else "unit",
                    pack_size=int(pack_size) if pack_size is not None else 1,
                    is_active=_parse_bool(row.get("is_active"), default=True),
                )
            )
        return results

    def get_batches(
        self,
        branch_id: str | None = None,
        medicine_id: str | None = None,
    ) -> list[InventoryBatch]:
        rows = self._read_csv_rows("inventory_batches.csv")
        results: list[InventoryBatch] = []
        for row in rows:
            row_branch = str(row["branch_id"]).strip()
            row_med = str(row["medicine_id"]).strip()
            if branch_id is not None and row_branch != branch_id:
                continue
            if medicine_id is not None and row_med != medicine_id:
                continue
            reserved = _clean_optional(row.get("reserved_quantity"))
            received_at = _clean_optional(row.get("received_at"))
            results.append(
                InventoryBatch(
                    batch_id=str(row["batch_id"]).strip(),
                    branch_id=row_branch,
                    medicine_id=row_med,
                    batch_number=str(row["batch_number"]).strip(),
                    quantity=float(row["quantity"]),
                    reserved_quantity=float(reserved) if reserved is not None else 0.0,
                    expiry_date=row["expiry_date"],
                    status=str(row["status"]).strip(),
                    received_at=received_at,
                )
            )
        return results

    def get_sales_history(
        self,
        start_date: date | None = None,
        end_date: date | None = None,
        branch_id: str | None = None,
        medicine_id: str | None = None,
    ) -> list[SaleRecord]:
        rows = self._read_csv_rows("sales_history.csv")
        results: list[SaleRecord] = []
        for row in rows:
            row_branch = str(row["branch_id"]).strip()
            row_med = str(row["medicine_id"]).strip()
            if branch_id is not None and row_branch != branch_id:
                continue
            if medicine_id is not None and row_med != medicine_id:
                continue
            returned = _clean_optional(row.get("returned_quantity"))
            cancelled = _clean_optional(row.get("cancelled_quantity"))
            sale_status = _clean_optional(row.get("sale_status"))
            record = SaleRecord(
                sale_id=str(row["sale_id"]).strip(),
                branch_id=row_branch,
                medicine_id=row_med,
                sale_date=row["sale_date"],
                quantity_sold=float(row["quantity_sold"]),
                returned_quantity=float(returned) if returned is not None else 0.0,
                cancelled_quantity=float(cancelled) if cancelled is not None else 0.0,
                is_cancelled=_parse_bool(row.get("is_cancelled"), default=False),
                sale_status=str(sale_status) if sale_status is not None else "COMPLETED",
            )
            if start_date is not None and record.sale_date < start_date:
                continue
            if end_date is not None and record.sale_date > end_date:
                continue
            results.append(record)
        return results

    def get_inventory_transactions(
        self,
        start_at: datetime | None = None,
        end_at: datetime | None = None,
        branch_id: str | None = None,
        medicine_id: str | None = None,
    ) -> list[InventoryTransaction]:
        rows = self._read_csv_rows("inventory_transactions.csv")
        results: list[InventoryTransaction] = []
        for row in rows:
            row_branch = str(row["branch_id"]).strip()
            row_med = str(row["medicine_id"]).strip()
            if branch_id is not None and row_branch != branch_id:
                continue
            if medicine_id is not None and row_med != medicine_id:
                continue
            batch_id = _clean_optional(row.get("batch_id"))
            balance_scope = _clean_optional(row.get("balance_scope"))
            reference_id = _clean_optional(row.get("reference_id"))
            tx = InventoryTransaction(
                transaction_id=str(row["transaction_id"]).strip(),
                branch_id=row_branch,
                medicine_id=row_med,
                batch_id=str(batch_id) if batch_id is not None else None,
                transaction_at=row["transaction_at"],
                transaction_type=str(row["transaction_type"]).strip(),
                quantity_delta=float(row["quantity_delta"]),
                balance_after=float(row["balance_after"]),
                balance_scope=str(balance_scope) if balance_scope is not None else "BRANCH_MEDICINE",
                reference_id=str(reference_id) if reference_id is not None else None,
            )
            if start_at is not None and tx.transaction_at < start_at:
                continue
            if end_at is not None and tx.transaction_at > end_at:
                continue
            results.append(tx)
        return results

    def get_confirmed_transfers(
        self,
        branch_id: str | None = None,
        medicine_id: str | None = None,
        statuses: Sequence[str] | None = None,
    ) -> list[ConfirmedTransfer]:
        rows = self._read_csv_rows("transfers.csv")
        allowed_statuses = {s.upper() for s in statuses} if statuses is not None else None
        results: list[ConfirmedTransfer] = []
        for row in rows:
            src_branch = str(row["source_branch_id"]).strip()
            dst_branch = str(row["destination_branch_id"]).strip()
            row_med = str(row["medicine_id"]).strip()
            row_status = str(row["status"]).strip()
            if branch_id is not None and branch_id not in (src_branch, dst_branch):
                continue
            if medicine_id is not None and row_med != medicine_id:
                continue
            if allowed_statuses is not None and row_status.upper() not in allowed_statuses:
                continue
            batch_id = _clean_optional(row.get("batch_id"))
            expected_arrival = _clean_optional(row.get("expected_arrival_date"))
            created_at = _clean_optional(row.get("created_at"))
            results.append(
                ConfirmedTransfer(
                    transfer_id=str(row["transfer_id"]).strip(),
                    source_branch_id=src_branch,
                    destination_branch_id=dst_branch,
                    medicine_id=row_med,
                    batch_id=str(batch_id) if batch_id is not None else None,
                    quantity=float(row["quantity"]),
                    status=row_status,
                    expected_arrival_date=expected_arrival,
                    created_at=created_at,
                )
            )
        return results

    def get_open_purchase_orders(
        self,
        branch_id: str | None = None,
        medicine_id: str | None = None,
    ) -> list[OpenPurchaseOrder]:
        rows = self._read_csv_rows("purchase_orders.csv")
        results: list[OpenPurchaseOrder] = []
        for row in rows:
            row_branch = str(row["branch_id"]).strip()
            row_med = str(row["medicine_id"]).strip()
            if branch_id is not None and row_branch != branch_id:
                continue
            if medicine_id is not None and row_med != medicine_id:
                continue
            received = _clean_optional(row.get("received_quantity"))
            expected_arrival = _clean_optional(row.get("expected_arrival_date"))
            moq = _clean_optional(row.get("supplier_moq"))
            pack_size = _clean_optional(row.get("supplier_pack_size"))
            results.append(
                OpenPurchaseOrder(
                    purchase_order_id=str(row["purchase_order_id"]).strip(),
                    branch_id=row_branch,
                    medicine_id=row_med,
                    ordered_quantity=float(row["ordered_quantity"]),
                    received_quantity=float(received) if received is not None else 0.0,
                    status=str(row["status"]).strip(),
                    expected_arrival_date=expected_arrival,
                    supplier_moq=float(moq) if moq is not None else None,
                    supplier_pack_size=int(pack_size) if pack_size is not None else None,
                )
            )
        return results
