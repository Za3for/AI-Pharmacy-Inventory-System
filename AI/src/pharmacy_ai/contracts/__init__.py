"""Versioned output contracts for Agents 1, 2, 3 and Backend integration (Section 7 & N6)."""

from .schemas import (
    AlertContract,
    AlertSeverity,
    AlertType,
    CalculationSummary,
    CalculationTrace,
    ProposedSource,
    RecommendationContract,
    RecommendationType,
)
__all__ = [
    "AlertContract",
    "AlertSeverity",
    "AlertType",
    "CalculationSummary",
    "CalculationTrace",
    "ProposedSource",
    "RecommendationContract",
    "RecommendationType",
    "InventoryPipelineResult",
]


def __getattr__(name: str):
    """Load the integration envelope lazily to keep schemas import-safe."""
    if name == "InventoryPipelineResult":
        from .pipeline import InventoryPipelineResult

        return InventoryPipelineResult
    raise AttributeError(name)
