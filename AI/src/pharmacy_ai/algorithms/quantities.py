"""Whole-unit helpers shared by N4, Agent 2, Agent 3 and N7 (medicines are not split into fractions)."""
from __future__ import annotations

from math import ceil, floor

from pharmacy_ai.config import PolicyConfig

EPS = 1e-9


def fractional_allowed(config: PolicyConfig) -> bool:
    return bool(config.rounding_and_pack_policy.allow_fractional_units.value)


def whole_deficit(deficit: float, allow_fractional: bool) -> float:
    """Quantity to request for a deficit: rounded UP to whole units unless fractions are allowed."""
    if allow_fractional:
        return deficit
    return float(ceil(deficit - EPS))


def whole_transfer(quantity: float, allow_fractional: bool) -> float:
    """Transfer quantities are rounded DOWN so they never exceed stock/surplus limits."""
    if allow_fractional:
        return quantity
    return float(floor(quantity + EPS))
