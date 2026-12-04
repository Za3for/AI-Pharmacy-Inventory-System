"""N6 JSON contract for the read-only inventory decision pipeline."""
from __future__ import annotations

from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field

from pharmacy_ai.agents.decision import DecisionResult
from pharmacy_ai.agents.validation import ValidationResult
from pharmacy_ai.algorithms.demand_average import DemandAverageResult
from pharmacy_ai.algorithms.surplus_deficit import SurplusDeficitResult


class InventoryPipelineResult(BaseModel):
    """Stable, JSON-serializable envelope for one inventory decision snapshot."""

    model_config = ConfigDict(frozen=True)

    contract_version: str = Field(default="1.0", min_length=1)
    snapshot_at: datetime
    algorithm_version: str = Field(min_length=1)
    demand: DemandAverageResult
    target: SurplusDeficitResult
    sources: list[SurplusDeficitResult] = Field(default_factory=list)
    decision: DecisionResult
    validation: ValidationResult

    def to_json(self) -> str:
        """Serialize using Pydantic's deterministic JSON representation."""
        return self.model_dump_json()
