"""AI Pharmacy Inventory System — Read-only ML, decision logic, and agent contracts."""

__version__ = "0.4.0"

from .pipeline import run_inventory_pipeline, run_inventory_pipeline_batch

__all__ = ["__version__", "run_inventory_pipeline", "run_inventory_pipeline_batch"]
