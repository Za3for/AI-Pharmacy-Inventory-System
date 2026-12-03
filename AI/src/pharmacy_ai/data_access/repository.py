"""Read-only data-access interface (swappable between CSV and MySQL without touching algorithms)."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import date, datetime
from typing import Protocol, runtime_checkable

from .models import (
    Branch,
    ConfirmedTransfer,
    InventoryBatch,
    InventoryTransaction,
    Medicine,
    OpenPurchaseOrder,
    SaleRecord,
)


@runtime_checkable
class InventoryReadRepository(Protocol):
    """Strictly read-only repository contract for inventory, sales, transfers, and POs."""

    def get_branches(self) -> list[Branch]:
        """Return all branches."""
        ...

    def get_medicines(self) -> list[Medicine]:
        """Return all medicines."""
        ...

    def get_batches(
        self,
        branch_id: str | None = None,
        medicine_id: str | None = None,
    ) -> list[InventoryBatch]:
        """Return inventory batches, optionally filtered by branch and/or medicine."""
        ...

    def get_sales_history(
        self,
        start_date: date | None = None,
        end_date: date | None = None,
        branch_id: str | None = None,
        medicine_id: str | None = None,
    ) -> list[SaleRecord]:
        """Return sales records within an optional date window and branch/medicine scope."""
        ...

    def get_inventory_transactions(
        self,
        start_at: datetime | None = None,
        end_at: datetime | None = None,
        branch_id: str | None = None,
        medicine_id: str | None = None,
    ) -> list[InventoryTransaction]:
        """Return inventory movement ledger entries to determine stock levels and stockout days."""
        ...

    def get_confirmed_transfers(
        self,
        branch_id: str | None = None,
        medicine_id: str | None = None,
        statuses: Sequence[str] | None = None,
    ) -> list[ConfirmedTransfer]:
        """Return confirmed transfers where branch_id is either source or destination."""
        ...

    def get_open_purchase_orders(
        self,
        branch_id: str | None = None,
        medicine_id: str | None = None,
    ) -> list[OpenPurchaseOrder]:
        """Return open purchase orders, optionally filtered by branch and/or medicine."""
        ...
