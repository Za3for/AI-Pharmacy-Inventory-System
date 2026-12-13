"""JSON contracts for safe, read-only chatbot tools."""
from __future__ import annotations

from datetime import date, datetime
from enum import Enum
from pydantic import BaseModel, ConfigDict, Field

from pharmacy_ai.algorithms.demand_average import DemandAverageResult
from pharmacy_ai.algorithms.surplus_deficit import SurplusDeficitResult
from pharmacy_ai.contracts.schemas import AlertContract, CalculationTrace
from pharmacy_ai.agents.validation import ValidationResult


class InventoryStatusResult(BaseModel):
    model_config = ConfigDict(frozen=True)
    branch_id: str = Field(min_length=1)
    medicine_id: str = Field(min_length=1)
    as_of: date
    demand: DemandAverageResult
    stock: SurplusDeficitResult
    snapshot_at: datetime
    algorithm_version: str = Field(min_length=1)
    calculation_trace: CalculationTrace
    reason: str = Field(min_length=1)


class BatchAvailability(str, Enum):
    TRANSFERABLE = "TRANSFERABLE"
    RESERVED = "RESERVED"
    EXPIRED = "EXPIRED"
    UNAVAILABLE = "UNAVAILABLE"
    EMPTY = "EMPTY"


class BatchStatusItem(BaseModel):
    model_config = ConfigDict(frozen=True)
    batch_id: str = Field(min_length=1)
    branch_id: str = Field(min_length=1)
    medicine_id: str = Field(min_length=1)
    availability: BatchAvailability
    quantity: float = Field(ge=0.0)
    unreserved_quantity: float = Field(ge=0.0)
    expiry_date: date
    days_until_expiry: int
    status: str = Field(min_length=1)
    reason: str = Field(min_length=1)


class BatchStatusResult(BaseModel):
    model_config = ConfigDict(frozen=True)
    branch_id: str = Field(min_length=1)
    medicine_id: str = Field(min_length=1)
    as_of: date
    batches: list[BatchStatusItem]
    algorithm_version: str = Field(min_length=1)
    reason: str = Field(min_length=1)


class AlertListResult(BaseModel):
    model_config = ConfigDict(frozen=True)
    branch_id: str = Field(min_length=1)
    medicine_id: str = Field(min_length=1)
    as_of: date
    alerts: list[AlertContract]
    snapshot_at: datetime
    algorithm_version: str = Field(min_length=1)
    reason: str = Field(min_length=1)


class RecommendationExplanation(BaseModel):
    model_config = ConfigDict(frozen=True)
    decision_id: str = Field(min_length=1)
    branch_id: str = Field(min_length=1)
    medicine_id: str = Field(min_length=1)
    status: str = Field(min_length=1)
    validation_status: str = Field(min_length=1)
    text: str = Field(min_length=1)
    snapshot_at: datetime
    algorithm_version: str = Field(min_length=1)
    violations: list[str] = Field(default_factory=list)


class DataQualityResult(BaseModel):
    model_config = ConfigDict(frozen=True)
    as_of: date
    summary: dict[str, object]
    reason: str = Field(min_length=1)


class TopMedicineSalesItem(BaseModel):
    model_config = ConfigDict(frozen=True)
    medicine_id: str = Field(min_length=1)
    medicine_name: str = Field(min_length=1)
    units_sold: float = Field(ge=0.0)
    revenue: float = Field(ge=0.0)
    profit: float


class SalesProfitResult(BaseModel):
    model_config = ConfigDict(frozen=True)
    branch_id: str | None = None
    start_date: date
    end_date: date
    days: int = Field(ge=1)
    order_count: int = Field(ge=0)
    units_sold: float = Field(ge=0.0)
    revenue: float = Field(ge=0.0)
    cost: float = Field(ge=0.0)
    gross_profit: float
    profit_margin_pct: float
    top_medicines: list[TopMedicineSalesItem] = Field(default_factory=list)
    reason: str = Field(min_length=1)


class StockValuationResult(BaseModel):
    model_config = ConfigDict(frozen=True)
    branch_id: str | None = None
    as_of: date
    total_units: float = Field(ge=0.0)
    usable_units: float = Field(ge=0.0)
    expired_units: float = Field(ge=0.0)
    quarantined_units: float = Field(ge=0.0)
    total_cost_value: float = Field(ge=0.0)
    usable_cost_value: float = Field(ge=0.0)
    at_risk_cost_value: float = Field(ge=0.0)
    total_retail_value: float = Field(ge=0.0)
    reason: str = Field(min_length=1)


class ShortageItem(BaseModel):
    model_config = ConfigDict(frozen=True)
    branch_id: str = Field(min_length=1)
    medicine_id: str = Field(min_length=1)
    medicine_name: str = Field(min_length=1)
    criticality: int = Field(default=1, ge=1, le=3)
    available_stock: float = Field(ge=0.0)
    target_stock: float = Field(ge=0.0)
    deficit: float = Field(ge=0.0)
    is_stockout: bool


class ExpiryRiskItem(BaseModel):
    model_config = ConfigDict(frozen=True)
    branch_id: str = Field(min_length=1)
    medicine_id: str = Field(min_length=1)
    medicine_name: str = Field(min_length=1)
    batch_id: str = Field(min_length=1)
    batch_number: str = Field(min_length=1)
    quantity: float = Field(ge=0.0)
    expiry_date: date
    days_until_expiry: int
    is_expired: bool


class CriticalShortagesAndExpiryResult(BaseModel):
    model_config = ConfigDict(frozen=True)
    branch_id: str | None = None
    as_of: date
    near_expiry_days: int = Field(ge=1)
    shortages: list[ShortageItem] = Field(default_factory=list)
    expiring_batches: list[ExpiryRiskItem] = Field(default_factory=list)
    reason: str = Field(min_length=1)


class BranchComparisonSnapshot(BaseModel):
    model_config = ConfigDict(frozen=True)
    branch_id: str = Field(min_length=1)
    branch_name: str = Field(min_length=1)
    revenue: float = Field(ge=0.0)
    gross_profit: float
    units_sold: float = Field(ge=0.0)
    total_stock_units: float = Field(ge=0.0)
    total_cost_value: float = Field(ge=0.0)
    shortages_count: int = Field(ge=0)
    near_expiry_count: int = Field(ge=0)


class BranchComparisonResult(BaseModel):
    model_config = ConfigDict(frozen=True)
    days: int = Field(ge=1)
    as_of: date
    branch_a: BranchComparisonSnapshot
    branch_b: BranchComparisonSnapshot
    reason: str = Field(min_length=1)


class OperationsAndQuarantineResult(BaseModel):
    model_config = ConfigDict(frozen=True)
    branch_id: str | None = None
    as_of: date
    pending_transfers_count: int = Field(ge=0)
    pending_transfers_units: float = Field(ge=0.0)
    open_purchase_orders_count: int = Field(ge=0)
    open_purchase_orders_units: float = Field(ge=0.0)
    quarantined_batches_count: int = Field(ge=0)
    quarantined_units: float = Field(ge=0.0)
    transfers: list[dict[str, object]] = Field(default_factory=list)
    purchase_orders: list[dict[str, object]] = Field(default_factory=list)
    quarantine_items: list[dict[str, object]] = Field(default_factory=list)
    reason: str = Field(min_length=1)


class DailyExecutiveSummaryResult(BaseModel):
    model_config = ConfigDict(frozen=True)
    branch_id: str | None = None
    as_of: date
    today_sales: SalesProfitResult
    valuation: StockValuationResult
    critical_shortages_count: int = Field(ge=0)
    stockout_count: int = Field(ge=0)
    near_expiry_count: int = Field(ge=0)
    expired_count: int = Field(ge=0)
    pending_transfers_count: int = Field(ge=0)
    open_purchase_orders_count: int = Field(ge=0)
    quarantined_units: float = Field(ge=0.0)
    reason: str = Field(min_length=1)
