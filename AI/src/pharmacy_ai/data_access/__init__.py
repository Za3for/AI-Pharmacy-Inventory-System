"""Data access layer (read-only interfaces and CSV implementation)."""

from .models import (
    Branch,
    ConfirmedTransfer,
    InventoryBatch,
    InventoryTransaction,
    Medicine,
    OpenPurchaseOrder,
    SaleRecord,
)
from .repository import InventoryReadRepository
from .csv_repository import CsvDataRepository
from .sql_repository import SqlInventoryRepository, connect_from_env

__all__ = [
    "Branch",
    "ConfirmedTransfer",
    "CsvDataRepository",
    "InventoryBatch",
    "InventoryReadRepository",
    "InventoryTransaction",
    "Medicine",
    "OpenPurchaseOrder",
    "SaleRecord",
    "SqlInventoryRepository",
    "connect_from_env",
]
