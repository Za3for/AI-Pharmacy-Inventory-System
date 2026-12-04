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
