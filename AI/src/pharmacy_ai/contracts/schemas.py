"""JSON-serializable contracts for Agent 1 alerts and Agent 2/3 recommendations."""

from __future__ import annotations

from collections.abc import Iterable
from datetime import datetime
from enum import Enum
from typing import Any

from pydantic import BaseModel, ConfigDict, Field


INFORMATIONAL_DATA_QUALITY_FLAGS: frozenset[str] = frozenset(
    {
        "ZERO_DEMAND",
        "HIGH_VOLATILITY",
        "UNUSUAL_CONSUMPTION",
        "NO_SALES_HISTORY",
        "OPEN_PO_ALREADY_INCLUDED_IN_N3",
        "SUPPLIER_MOQ_UNAVAILABLE",
        "FALLBACK_WINDOW_USED",
    }
)


def partition_data_quality_flags(flags: Iterable[str]) -> tuple[list[str], list[str]]:
    """Split data-quality flags into (blocking_flags, informational_flags) preserving order."""
    blocking: list[str] = []
    informational: list[str] = []
    for flag in dict.fromkeys(flags):
        if flag in INFORMATIONAL_DATA_QUALITY_FLAGS:
            informational.append(flag)
        else:
            blocking.append(flag)
    return blocking, informational


class CalculationTrace(BaseModel):
    """Structured audit trace for reproducibility and explainability (N6 / Brief)."""

    model_config = ConfigDict(frozen=True)

    inputs: dict[str, Any] = Field(default_factory=dict)
    steps: list[str] = Field(default_factory=list)
    assumptions: list[str] = Field(default_factory=list)
    rejected_alternatives: list[dict[str, Any]] = Field(default_factory=list)


class AlertType(str, Enum):
    """Inventory risk conditions detected by Agent 1 (Monitoring)."""

    SHORTAGE = "SHORTAGE"
    STOCKOUT = "STOCKOUT"
    SURPLUS = "SURPLUS"
    NEAR_EXPIRY = "NEAR_EXPIRY"
    EXPIRED_STOCK = "EXPIRED_STOCK"
    DATA_QUALITY = "DATA_QUALITY"
    UNUSUAL_CONSUMPTION = "UNUSUAL_CONSUMPTION"
    LIQUIDITY_GAP = "LIQUIDITY_GAP"


class AlertSeverity(str, Enum):
    """Severity level for Agent 1 alerts."""

    INFO = "INFO"
    WARNING = "WARNING"
    HIGH = "HIGH"
    CRITICAL = "CRITICAL"


class AlertContract(BaseModel):
    """Output schema for Agent 1 (Monitoring) alerts."""

    model_config = ConfigDict(frozen=True)

    alert_id: str = Field(min_length=1)
    branch_id: str = Field(min_length=1)
    medicine_id: str = Field(min_length=1)
    batch_id: str | None = None
    alert_type: AlertType
    severity: AlertSeverity
    current_quantity: float = Field(ge=0.0)
    threshold_value: float = Field(ge=0.0)
    metrics: dict[str, Any] = Field(default_factory=dict)
    snapshot_at: datetime
    algorithm_version: str = Field(min_length=1)
    requires_manual_review: bool = False
    calculation_trace: CalculationTrace
    reason: str = Field(min_length=1)


class RecommendationType(str, Enum):
    """Recommendation action type aligned with Section 7."""

    TRANSFER = "TRANSFER"
    PURCHASE = "PURCHASE"
    TRANSFER_AND_PURCHASE = "TRANSFER_AND_PURCHASE"


class ProposedSource(BaseModel):
    """Single source branch + batch allocation item (Section 7)."""

    model_config = ConfigDict(frozen=True)

    branch_id: str = Field(min_length=1)
    batch_id: str = Field(min_length=1)
    quantity: float = Field(gt=0.0)


class CalculationSummary(BaseModel):
    """Core demand/cover figures (Section 7 `calculation` object)."""

    model_config = ConfigDict(frozen=True)

    average_daily_demand: float = Field(ge=0.0)
    days_of_cover: float | None = Field(default=None, ge=0.0)
    target_stock: float = Field(ge=0.0)


class RecommendationContract(BaseModel):
    """Recommendation contract aligned with Section 7 plus `calculation_trace`."""

    model_config = ConfigDict(frozen=True)

    recommendation_id: str = Field(min_length=1)
    branch_id: str = Field(min_length=1)
    medicine_id: str = Field(min_length=1)
    type: RecommendationType
    requested_quantity: float = Field(ge=0.0)
    proposed_sources: list[ProposedSource] = Field(default_factory=list)
    uncovered_quantity: float = Field(ge=0.0)
    calculation: CalculationSummary
    snapshot_at: datetime
    algorithm_version: str = Field(min_length=1)
    requires_manual_review: bool = False
    calculation_trace: CalculationTrace
    reason: str = Field(min_length=1)
