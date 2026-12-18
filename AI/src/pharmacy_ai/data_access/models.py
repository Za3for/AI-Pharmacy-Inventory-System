"""Immutable domain input models read from the central database or CSV snapshots."""

from __future__ import annotations

from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field, model_validator


class Branch(BaseModel):
    """Pharmacy branch master record."""

    model_config = ConfigDict(frozen=True)

    branch_id: str = Field(min_length=1)
    name: str = Field(min_length=1)
    is_active: bool = True


class Medicine(BaseModel):
    """Medicine master record with base unit and pack size."""

    model_config = ConfigDict(frozen=True)

    medicine_id: str = Field(min_length=1)
    name: str = Field(min_length=1)
    code: str | None = None
    base_unit: str = "unit"
    pack_size: int = Field(default=1, ge=1)
    criticality: int = Field(default=1, ge=1, le=3)
    is_controlled: bool = False
    is_active: bool = True


class BranchOrderpoint(BaseModel):
    """Per-branch M7 reordering rule (min, max, order_multiple, lead_time_days)."""

    model_config = ConfigDict(frozen=True)

    branch_id: str = Field(min_length=1)
    medicine_id: str = Field(min_length=1)
    min_quantity: int = Field(default=0, ge=0)
    max_quantity: int = Field(default=0, ge=0)
    order_multiple: int = Field(default=1, ge=1)
    lead_time_days: int = Field(default=3, ge=0)
    is_active: bool = True


class InventoryBatch(BaseModel):
    """Batch-level stock record separating physical quantity from reserved quantity."""

    model_config = ConfigDict(frozen=True)

    batch_id: str = Field(min_length=1)
    branch_id: str = Field(min_length=1)
    medicine_id: str = Field(min_length=1)
    batch_number: str = Field(min_length=1)
    quantity: float = Field(ge=0.0)
    reserved_quantity: float = Field(default=0.0, ge=0.0)
    expiry_date: date
    # TODO: Confirm exact batch status enum values with Moamen's DB schema (M2).
    status: str = Field(min_length=1)
    received_at: datetime | None = None

    @model_validator(mode="after")
    def _validate_reserved_not_exceeding_quantity(self) -> InventoryBatch:
        if self.reserved_quantity > self.quantity:
            raise ValueError(
                f"reserved_quantity ({self.reserved_quantity}) cannot exceed quantity ({self.quantity}) "
                f"for batch {self.batch_id!r}"
            )
        return self

    @property
    def unreserved_quantity(self) -> float:
        """Physical quantity in the batch not currently reserved."""
        return max(0.0, self.quantity - self.reserved_quantity)


class SaleRecord(BaseModel):
    """Sale item record with explicit return and cancellation fields (N1)."""

    model_config = ConfigDict(frozen=True)

    sale_id: str = Field(min_length=1)
    branch_id: str = Field(min_length=1)
    medicine_id: str = Field(min_length=1)
    sale_date: date
    quantity_sold: float = Field(ge=0.0)
    returned_quantity: float = Field(default=0.0, ge=0.0)
    cancelled_quantity: float = Field(default=0.0, ge=0.0)
    is_cancelled: bool = False
    # TODO: Confirm exact sale status values with Moamen's DB schema (M2/M4).
    sale_status: str = "COMPLETED"

    @model_validator(mode="after")
    def _validate_quantities(self) -> SaleRecord:
        if self.returned_quantity + self.cancelled_quantity > self.quantity_sold + 1e-9:
            raise ValueError(
                f"returned_quantity + cancelled_quantity ({self.returned_quantity + self.cancelled_quantity}) "
                f"cannot exceed quantity_sold ({self.quantity_sold}) for sale {self.sale_id!r}"
            )
        return self

    @property
    def net_quantity_sold(self) -> float:
        """Net units sold after excluding cancelled sales (`is_cancelled`) and returns."""
        if self.is_cancelled:
            return 0.0
        return max(0.0, self.quantity_sold - self.returned_quantity - self.cancelled_quantity)


class InventoryTransaction(BaseModel):
    """Read-only inventory ledger entry used to reconstruct stock levels and stockout days (N1)."""

    model_config = ConfigDict(frozen=True)

    transaction_id: str = Field(min_length=1)
    branch_id: str = Field(min_length=1)
    medicine_id: str = Field(min_length=1)
    batch_id: str | None = None
    transaction_at: datetime
    # TODO: Confirm exact transaction_type enum values with Moamen's M2/M4 ledger schema.
    transaction_type: str = Field(min_length=1)
    quantity_delta: float
    balance_after: float = Field(ge=0.0)
    balance_scope: str = "BRANCH_MEDICINE"
    reference_id: str | None = None


class ConfirmedTransfer(BaseModel):
    """Confirmed inter-branch transfer (approved/reserved/dispatched/in-transit) for N3."""

    model_config = ConfigDict(frozen=True)

    transfer_id: str = Field(min_length=1)
    source_branch_id: str = Field(min_length=1)
    destination_branch_id: str = Field(min_length=1)
    medicine_id: str = Field(min_length=1)
    batch_id: str | None = None
    quantity: float = Field(gt=0.0)
    # TODO: Confirm exact transfer status enum values with Moamen (M5).
    status: str = Field(min_length=1)
    expected_arrival_date: date | None = None
    created_at: datetime | None = None


class OpenPurchaseOrder(BaseModel):
    """Open purchase order record used in N3/N5 without inventing suppliers or prices."""

    model_config = ConfigDict(frozen=True)

    purchase_order_id: str = Field(min_length=1)
    branch_id: str = Field(min_length=1)
    medicine_id: str = Field(min_length=1)
    ordered_quantity: float = Field(gt=0.0)
    received_quantity: float = Field(default=0.0, ge=0.0)
    # TODO: Confirm exact purchase order status enum values with Moamen (M5).
    status: str = Field(min_length=1)
    expected_arrival_date: date | None = None
    supplier_moq: float | None = Field(default=None, ge=0.0)
    supplier_pack_size: int | None = Field(default=None, ge=1)

    @model_validator(mode="after")
    def _validate_received(self) -> OpenPurchaseOrder:
        if self.received_quantity > self.ordered_quantity + 1e-9:
            raise ValueError(
                f"received_quantity ({self.received_quantity}) cannot exceed ordered_quantity "
                f"({self.ordered_quantity}) for PO {self.purchase_order_id!r}"
            )
        return self

    @property
    def remaining_quantity(self) -> float:
        """Open quantity remaining to be received."""
        return max(0.0, self.ordered_quantity - self.received_quantity)
