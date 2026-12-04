"""Policy configuration loader and validator for the Pharmacy AI Inventory System.

All business policy parameters are loaded from a JSON configuration file and
validated with Pydantic so no business constants are hard-coded inside algorithms.
"""

from __future__ import annotations

import json
from datetime import timezone, tzinfo
from pathlib import Path
from typing import Generic, Literal, TypeVar
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, Field, model_validator

T = TypeVar("T")

DEFAULT_CONFIG_PATH = Path(__file__).resolve().parents[2] / "config" / "policy_config.json"


def resolve_timezone(name: str) -> tzinfo:
    """Resolve an IANA timezone, with a built-in UTC fallback on Windows."""
    try:
        return ZoneInfo(name)
    except ZoneInfoNotFoundError:
        if name.upper() in {"UTC", "ETC/UTC", "GMT"}:
            return timezone.utc
        raise


class ConfigParam(BaseModel, Generic[T]):
    """Wrapper for a configurable business parameter with confirmation metadata."""

    value: T
    status: str
    todo: str
    allowed_values: list[T] | None = None

    @model_validator(mode="after")
    def _validate_allowed_values(self) -> ConfigParam[T]:
        if self.allowed_values is not None and self.value not in self.allowed_values:
            raise ValueError(
                f"Value {self.value!r} is not in allowed_values {self.allowed_values!r}"
            )
        return self


class DemandPolicyConfig(BaseModel):
    """Demand calculation parameters (N1/N2)."""

    demand_window_days: ConfigParam[int]
    min_valid_sales_days: ConfigParam[int]
    fallback_lookback_days: ConfigParam[int | None]
    stockout_handling_mode: ConfigParam[Literal["exclude_stockout_days", "include_all_days"]]
    day_boundary_timezone: ConfigParam[str]
    volatility_moderate_cv_threshold: ConfigParam[float]
    volatility_high_cv_threshold: ConfigParam[float]

    @model_validator(mode="after")
    def _validate_demand(self) -> DemandPolicyConfig:
        if self.demand_window_days.value < 1:
            raise ValueError("demand_window_days must be >= 1")
        if self.min_valid_sales_days.value < 0:
            raise ValueError("min_valid_sales_days must be >= 0")
        if self.min_valid_sales_days.value > self.demand_window_days.value:
            raise ValueError("min_valid_sales_days cannot exceed demand_window_days")
        if (
            self.fallback_lookback_days.value is not None
            and self.fallback_lookback_days.value < self.demand_window_days.value
        ):
            raise ValueError("fallback_lookback_days must be >= demand_window_days or null")
        try:
            resolve_timezone(self.day_boundary_timezone.value)
        except ZoneInfoNotFoundError as exc:
            raise ValueError(
                f"Invalid day_boundary_timezone: {self.day_boundary_timezone.value!r}"
            ) from exc
        if self.volatility_moderate_cv_threshold.value <= 0.0:
            raise ValueError("volatility_moderate_cv_threshold must be > 0")
        if self.volatility_high_cv_threshold.value < self.volatility_moderate_cv_threshold.value:
            raise ValueError(
                "volatility_high_cv_threshold must be >= volatility_moderate_cv_threshold"
            )
        return self


class InventoryPolicyConfig(BaseModel):
    """Lead time, safety/target/retention stock, and effective stock flags (N2/N3/N5)."""

    default_lead_time_days: ConfigParam[int]
    branch_lead_time_overrides_days: ConfigParam[dict[str, int]]
    branch_pair_lead_time_overrides_days: ConfigParam[dict[str, int]]
    safety_stock_days: ConfigParam[int]
    cycle_cover_days: ConfigParam[int]
    retention_stock_days: ConfigParam[int]
    count_confirmed_incoming_transfers_as_effective_stock: ConfigParam[bool]
    count_confirmed_outgoing_transfers_as_deduction: ConfigParam[bool]
    count_open_purchase_orders_as_effective_stock: ConfigParam[bool]
    open_po_max_arrival_days: ConfigParam[int]

    @model_validator(mode="after")
    def _validate_inventory_policy(self) -> InventoryPolicyConfig:
        if self.default_lead_time_days.value < 0:
            raise ValueError("default_lead_time_days must be >= 0")
        for branch_id, days in self.branch_lead_time_overrides_days.value.items():
            if days < 0:
                raise ValueError(f"Lead time override for branch {branch_id!r} must be >= 0")
        for pair_key, days in self.branch_pair_lead_time_overrides_days.value.items():
            if "->" not in pair_key:
                raise ValueError(
                    f"Branch-pair key {pair_key!r} must follow 'SRC_BRANCH_ID->DST_BRANCH_ID' format"
                )
            if days < 0:
                raise ValueError(f"Lead time override for pair {pair_key!r} must be >= 0")
        for name, val in (
            ("safety_stock_days", self.safety_stock_days.value),
            ("cycle_cover_days", self.cycle_cover_days.value),
            ("retention_stock_days", self.retention_stock_days.value),
            ("open_po_max_arrival_days", self.open_po_max_arrival_days.value),
        ):
            if val < 0:
                raise ValueError(f"{name} must be >= 0")
        return self


class ExpiryAndTransferPolicyConfig(BaseModel):
    """Expiry thresholds and transfer splitting constraints (N4/Agent 1)."""

    near_expiry_alert_days: ConfigParam[int]
    min_remaining_shelf_life_on_arrival_days: ConfigParam[int]
    min_transfer_quantity: ConfigParam[int]
    max_sources_per_transfer: ConfigParam[int | None]

    @model_validator(mode="after")
    def _validate_expiry_and_transfer(self) -> ExpiryAndTransferPolicyConfig:
        if self.near_expiry_alert_days.value < 0:
            raise ValueError("near_expiry_alert_days must be >= 0")
        if self.min_remaining_shelf_life_on_arrival_days.value < 0:
            raise ValueError("min_remaining_shelf_life_on_arrival_days must be >= 0")
        if self.min_transfer_quantity.value < 1:
            raise ValueError("min_transfer_quantity must be >= 1")
        if self.max_sources_per_transfer.value is not None and self.max_sources_per_transfer.value < 1:
            raise ValueError("max_sources_per_transfer must be >= 1 or null")
        return self


class RoundingAndPackPolicyConfig(BaseModel):
    """Rounding and medicine pack-size rules (N1/N4/N5)."""

    respect_medicine_pack_size: ConfigParam[bool]
    pack_size_rounding_mode: ConfigParam[
        Literal["round_up_to_pack", "round_nearest_pack", "round_down_to_pack", "exact_units"]
    ]
    allow_fractional_units: ConfigParam[bool]


class AllocationRankingWeightsConfig(BaseModel):
    """Placeholder weights for source ranking (pending confirmation vs priority-ordered ranking)."""

    weight_transferable_surplus: ConfigParam[float]
    weight_post_transfer_coverage: ConfigParam[float]
    weight_expiry_urgency_fefo: ConfigParam[float]
    weight_lead_time: ConfigParam[float]

    @model_validator(mode="after")
    def _validate_weights(self) -> AllocationRankingWeightsConfig:
        weights = (
            self.weight_transferable_surplus.value,
            self.weight_post_transfer_coverage.value,
            self.weight_expiry_urgency_fefo.value,
            self.weight_lead_time.value,
        )
        if any(w < 0.0 for w in weights):
            raise ValueError("All allocation ranking weights must be >= 0.0")
        total = sum(weights)
        if abs(total - 1.0) > 1e-6:
            raise ValueError(f"Allocation ranking weights must sum to 1.0 (got {total})")
        return self


class BatchStatusRulesConfig(BaseModel):
    """Transferable vs non-transferable batch status lists (pending confirmation with Moamen)."""

    transferable_statuses: ConfigParam[list[str]]
    non_transferable_statuses: ConfigParam[list[str]]

    @model_validator(mode="after")
    def _validate_statuses(self) -> BatchStatusRulesConfig:
        if not self.transferable_statuses.value:
            raise ValueError("transferable_statuses cannot be empty")
        overlap = set(self.transferable_statuses.value) & set(self.non_transferable_statuses.value)
        if overlap:
            raise ValueError(
                f"Batch statuses cannot be both transferable and non-transferable: {sorted(overlap)}"
            )
        return self


class PolicyConfig(BaseModel):
    """Root policy configuration for all deterministic inventory algorithms."""

    algorithm_version: str = Field(min_length=1)
    demand: DemandPolicyConfig
    inventory_policy: InventoryPolicyConfig
    expiry_and_transfer: ExpiryAndTransferPolicyConfig
    rounding_and_pack_policy: RoundingAndPackPolicyConfig
    allocation_ranking_weights: AllocationRankingWeightsConfig
    batch_status_rules: BatchStatusRulesConfig

    def get_lead_time_days(
        self,
        target_branch_id: str,
        source_branch_id: str | None = None,
    ) -> int:
        """Resolve lead time in days: branch-pair override > target-branch override > default."""
        if source_branch_id is not None:
            pair_key = f"{source_branch_id}->{target_branch_id}"
            pair_overrides = self.inventory_policy.branch_pair_lead_time_overrides_days.value
            if pair_key in pair_overrides:
                return pair_overrides[pair_key]

        branch_overrides = self.inventory_policy.branch_lead_time_overrides_days.value
        if target_branch_id in branch_overrides:
            return branch_overrides[target_branch_id]

        return self.inventory_policy.default_lead_time_days.value

    def get_target_cover_days(
        self,
        target_branch_id: str,
        source_branch_id: str | None = None,
    ) -> int:
        """Compute total target cover days: lead_time + safety_stock + cycle_cover."""
        return (
            self.get_lead_time_days(target_branch_id, source_branch_id=source_branch_id)
            + self.inventory_policy.safety_stock_days.value
            + self.inventory_policy.cycle_cover_days.value
        )


def load_policy_config(path: Path | str | None = None) -> PolicyConfig:
    """Load and validate PolicyConfig from a JSON file."""
    config_path = Path(path) if path is not None else DEFAULT_CONFIG_PATH
    with config_path.open("r", encoding="utf-8") as fh:
        raw_data = json.load(fh)
    return PolicyConfig.model_validate(raw_data)
