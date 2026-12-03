"""N4 — deterministic FEFO transfer allocation and recommendation creation."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from math import ceil
from typing import Any

from pharmacy_ai.config import PolicyConfig
from pharmacy_ai.contracts.schemas import (
    CalculationSummary,
    CalculationTrace,
    ProposedSource,
    RecommendationContract,
    RecommendationType,
)
from pharmacy_ai.data_access.models import InventoryBatch, Medicine
from pharmacy_ai.data_access.repository import InventoryReadRepository
from .demand_average import DemandAverageResult
from .quantities import fractional_allowed, whole_deficit, whole_transfer
from .surplus_deficit import SurplusDeficitResult


@dataclass(frozen=True)
class _Source:
    result: SurplusDeficitResult
    batches: list[InventoryBatch]
    capacity: float
    earliest_expiry: date
    lead_time_days: int
    score: float = 0.0


def _round_quantity(quantity: float, pack_size: int, config: PolicyConfig) -> float:
    policy = config.rounding_and_pack_policy
    if not policy.respect_medicine_pack_size.value or policy.pack_size_rounding_mode.value == "exact_units":
        return quantity
    if pack_size <= 1:
        return quantity
    mode = policy.pack_size_rounding_mode.value
    if mode == "round_up_to_pack":
        return float(ceil(quantity / pack_size) * pack_size)
    if mode == "round_down_to_pack":
        return float(quantity // pack_size * pack_size)
    return float(round(quantity / pack_size) * pack_size)


def _eligible_batches(
    batches: list[InventoryBatch],
    source: SurplusDeficitResult,
    target_branch_id: str,
    as_of: date,
    config: PolicyConfig,
    remaining_batch_qty: dict[str, float],
) -> tuple[list[InventoryBatch], list[str]]:
    statuses = set(config.batch_status_rules.transferable_statuses.value)
    min_life = config.expiry_and_transfer.min_remaining_shelf_life_on_arrival_days.value
    lead = config.get_lead_time_days(target_branch_id, source_branch_id=source.branch_id)
    arrival = as_of + timedelta(days=lead)
    eligible: list[InventoryBatch] = []
    rejected: list[str] = []
    for batch in batches:
        if batch.branch_id != source.branch_id or batch.medicine_id != source.medicine_id:
            continue
        avail = remaining_batch_qty.get(batch.batch_id, batch.unreserved_quantity)
        if batch.quantity <= 0 or avail <= 0:
            rejected.append(f"{batch.batch_id}: no unreserved quantity")
        elif batch.status not in statuses:
            rejected.append(f"{batch.batch_id}: status {batch.status} not transferable")
        elif batch.expiry_date <= as_of:
            rejected.append(f"{batch.batch_id}: expired at snapshot")
        elif (batch.expiry_date - arrival).days < min_life:
            rejected.append(f"{batch.batch_id}: insufficient shelf life on arrival")
        else:
            eligible.append(batch)
    eligible.sort(key=lambda b: (b.expiry_date, b.received_at or b.expiry_date, b.batch_id))
    return eligible, rejected


def _rank_sources(sources: list[_Source], requested: float, config: PolicyConfig) -> list[_Source]:
    if not sources:
        return []
    max_capacity = max(s.capacity for s in sources) or 1.0
    max_lead = max(s.lead_time_days for s in sources) or 1
    earliest = min(s.earliest_expiry for s in sources)
    latest = max(s.earliest_expiry for s in sources)
    expiry_span = max(1, (latest - earliest).days)
    weights = config.allocation_ranking_weights
    ranked: list[_Source] = []
    for source in sources:
        surplus_score = source.capacity / max_capacity
        post_coverage_score = max(0.0, 1.0 - max(0.0, requested - source.capacity) / max(requested, 1.0))
        expiry_score = 1.0 - (source.earliest_expiry - earliest).days / expiry_span
        lead_score = 1.0 - source.lead_time_days / max_lead if max_lead else 1.0
        score = (
            weights.weight_transferable_surplus.value * surplus_score
            + weights.weight_post_transfer_coverage.value * post_coverage_score
            + weights.weight_expiry_urgency_fefo.value * expiry_score
            + weights.weight_lead_time.value * lead_score
        )
        ranked.append(
            _Source(source.result, source.batches, source.capacity, source.earliest_expiry, source.lead_time_days, score)
        )
    return sorted(ranked, key=lambda s: (-s.score, s.earliest_expiry, s.lead_time_days, s.result.branch_id))


def _allocate_single_target(
    target: SurplusDeficitResult,
    source_results: list[SurplusDeficitResult],
    batches_by_branch: dict[str, list[InventoryBatch]],
    pack_size: int,
    config: PolicyConfig,
    as_of: date,
    remaining_batch_qty: dict[str, float],
    remaining_source_surplus: dict[str, float],
) -> RecommendationContract:
    """Allocate FEFO batches for one target while mutating the shared remaining-capacity ledgers."""
    if not target.is_valid_for_recommendation or target.deficit is None or target.target_stock is None:
        raise ValueError("Cannot optimize transfer: target N3 demand/stock targets are unavailable")
    allow_frac = fractional_allowed(config)
    requested = whole_deficit(max(0.0, target.deficit), allow_frac)
    if requested <= 0.0:
        raise ValueError("Cannot create transfer recommendation when target deficit is zero")

    rejected: list[dict[str, Any]] = []
    sources: list[_Source] = []
    for result in source_results:
        if result.branch_id == target.branch_id or result.medicine_id != target.medicine_id:
            continue
        rem_surplus = remaining_source_surplus.get(result.branch_id, result.surplus or 0.0)
        if not result.is_valid_source or result.surplus is None or rem_surplus <= 0:
            continue
        batches = batches_by_branch.get(result.branch_id, [])
        eligible, batch_rejected = _eligible_batches(
            batches, result, target.branch_id, as_of, config, remaining_batch_qty
        )
        rejected.extend({"branch_id": result.branch_id, "reason": reason} for reason in batch_rejected)
        avail_sum = sum(remaining_batch_qty.get(b.batch_id, b.unreserved_quantity) for b in eligible)
        capacity = whole_transfer(min(rem_surplus, avail_sum), allow_frac)
        if capacity <= 0 or not eligible:
            rejected.append({"branch_id": result.branch_id, "reason": "no eligible transferable batch capacity"})
            continue
        sources.append(
            _Source(
                result,
                eligible,
                capacity,
                eligible[0].expiry_date,
                config.get_lead_time_days(target.branch_id, result.branch_id),
            )
        )

    ranked = _rank_sources(sources, requested, config)
    max_sources = config.expiry_and_transfer.max_sources_per_transfer.value
    if max_sources is not None:
        ranked = ranked[:max_sources]

    allocations: list[ProposedSource] = []
    remaining = requested
    used_sources: list[str] = []
    min_qty = config.expiry_and_transfer.min_transfer_quantity.value

    for source in ranked:
        if remaining <= 0:
            break
        src_branch = source.result.branch_id
        rem_surplus = remaining_source_surplus.get(src_branch, source.capacity)
        source_amount = min(remaining, source.capacity, rem_surplus)
        for batch in source.batches:
            if source_amount <= 0 or remaining <= 0:
                break
            batch_avail = remaining_batch_qty.get(batch.batch_id, batch.unreserved_quantity)
            quantity = whole_transfer(min(batch_avail, source_amount, remaining), allow_frac)
            if quantity < min_qty:
                continue
            rounded = _round_quantity(quantity, pack_size, config)
            safe = min(quantity, rounded, source_amount, remaining)
            if safe < min_qty:
                safe = quantity
            allocations.append(ProposedSource(branch_id=src_branch, batch_id=batch.batch_id, quantity=safe))
            remaining_batch_qty[batch.batch_id] = max(0.0, batch_avail - safe)
            remaining_source_surplus[src_branch] = max(0.0, remaining_source_surplus.get(src_branch, 0.0) - safe)
            source_amount -= safe
            remaining -= safe
            if src_branch not in used_sources:
                used_sources.append(src_branch)

    allocated = sum(item.quantity for item in allocations)
    uncovered = max(0.0, requested - allocated)
    if allocated == 0:
        recommendation_type = RecommendationType.PURCHASE
    elif uncovered > 0:
        recommendation_type = RecommendationType.TRANSFER_AND_PURCHASE
    else:
        recommendation_type = RecommendationType.TRANSFER

    trace = CalculationTrace(
        inputs={
            "target_branch_id": target.branch_id,
            "medicine_id": target.medicine_id,
            "as_of": as_of.isoformat(),
            "requested_quantity": requested,
            "candidate_source_count": len(sources),
            "selected_source_count": len(used_sources),
            "max_sources": max_sources,
            "pack_size": pack_size,
        },
        steps=[
            "Filtered source branches to valid N3 surplus results with remaining capacity.",
            "Filtered batches by status, expiry, remaining unreserved quantity, and shelf life at expected arrival.",
            "Ranked sources using configured normalized weighted score and deterministic tie-breakers.",
            f"Allocated {allocated:.4f} units from {len(used_sources)} source branch(es).",
            f"Uncovered quantity = max(0, {requested:.4f} - {allocated:.4f}) = {uncovered:.4f}.",
        ],
        assumptions=[
            f"Minimum remaining shelf life on arrival is {config.expiry_and_transfer.min_remaining_shelf_life_on_arrival_days.value} days ({config.expiry_and_transfer.min_remaining_shelf_life_on_arrival_days.status}).",
            "FEFO order is expiry date, received_at, batch_id.",
            "Whole units: request = ceil(deficit), each transfer is floored (unless allow_fractional_units).",
            "Backend must revalidate inventory before reservation/dispatch.",
            "N4 does not write inventory or execute a transfer.",
        ],
        rejected_alternatives=rejected,
    )
    calc = CalculationSummary(
        average_daily_demand=target.average_daily_demand or 0.0,
        days_of_cover=(target.base_available_stock / target.average_daily_demand) if target.average_daily_demand else None,
        target_stock=target.target_stock,
    )
    return RecommendationContract(
        recommendation_id=f"REC-{target.branch_id}-{target.medicine_id}-{as_of.isoformat()}",
        branch_id=target.branch_id,
        medicine_id=target.medicine_id,
        type=recommendation_type,
        requested_quantity=requested,
        proposed_sources=allocations,
        uncovered_quantity=uncovered,
        calculation=calc,
        snapshot_at=target.snapshot_at,
        algorithm_version=target.algorithm_version,
        requires_manual_review=uncovered > 0,  # rejected batches alone are informational (kept in rejected_alternatives)
        calculation_trace=trace,
        reason=f"Requested {requested:.2f}; allocated {allocated:.2f}; uncovered {uncovered:.2f}.",
    )


def optimize_transfer(
    target: SurplusDeficitResult,
    source_results: list[SurplusDeficitResult],
    repo: InventoryReadRepository,
    config: PolicyConfig,
    as_of: date,
) -> RecommendationContract:
    """Create a deterministic transfer/purchase recommendation for one target."""
    medicines = [m for m in repo.get_medicines() if m.medicine_id == target.medicine_id]
    pack_size = medicines[0].pack_size if medicines else 1
    batches_by_branch: dict[str, list[InventoryBatch]] = {}
    remaining_batch_qty: dict[str, float] = {}
    remaining_source_surplus: dict[str, float] = {}
    for result in source_results:
        if result.branch_id == target.branch_id or result.medicine_id != target.medicine_id:
            continue
        if result.surplus is not None and result.surplus > 0:
            remaining_source_surplus[result.branch_id] = result.surplus
        batches = repo.get_batches(branch_id=result.branch_id, medicine_id=result.medicine_id)
        batches_by_branch[result.branch_id] = batches
        for batch in batches:
            remaining_batch_qty[batch.batch_id] = batch.unreserved_quantity
    return _allocate_single_target(
        target,
        source_results,
        batches_by_branch,
        pack_size,
        config,
        as_of,
        remaining_batch_qty,
        remaining_source_surplus,
    )


def _target_sort_key(
    target: SurplusDeficitResult,
    demand_by_branch: dict[str, DemandAverageResult] | None,
) -> tuple[float, float, str]:
    """Deterministic priority order: lowest days_of_cover, highest deficit, branch_id."""
    cover: float | None = None
    if demand_by_branch and target.branch_id in demand_by_branch:
        cover = demand_by_branch[target.branch_id].days_of_cover
    if cover is None:
        if target.average_daily_demand is not None and target.average_daily_demand > 0:
            cover = target.effective_available_stock / target.average_daily_demand
        else:
            cover = 0.0
    return (cover, -(target.deficit or 0.0), target.branch_id)


def optimize_transfers_for_medicine(
    targets: list[SurplusDeficitResult],
    source_results: list[SurplusDeficitResult],
    repo: InventoryReadRepository,
    config: PolicyConfig,
    as_of: date,
    *,
    demand_by_branch: dict[str, DemandAverageResult] | None = None,
) -> dict[str, RecommendationContract]:
    """Allocate transfers across all targets for one medicine using a shared remaining-capacity ledger."""
    if not targets:
        return {}
    medicine_id = targets[0].medicine_id
    medicines = [m for m in repo.get_medicines() if m.medicine_id == medicine_id]
    pack_size = medicines[0].pack_size if medicines else 1

    all_med_batches = repo.get_batches(medicine_id=medicine_id)
    batches_by_branch: dict[str, list[InventoryBatch]] = {}
    remaining_batch_qty: dict[str, float] = {}
    for batch in all_med_batches:
        batches_by_branch.setdefault(batch.branch_id, []).append(batch)
        remaining_batch_qty[batch.batch_id] = batch.unreserved_quantity

    remaining_source_surplus: dict[str, float] = {
        s.branch_id: s.surplus
        for s in source_results
        if s.medicine_id == medicine_id and s.is_valid_source and s.surplus is not None and s.surplus > 0
    }

    ordered_targets = sorted(
        (t for t in targets if t.is_valid_for_recommendation and t.deficit is not None and t.deficit > 0),
        key=lambda t: _target_sort_key(t, demand_by_branch),
    )

    recommendations: dict[str, RecommendationContract] = {}
    for target in ordered_targets:
        recommendations[target.branch_id] = _allocate_single_target(
            target,
            source_results,
            batches_by_branch,
            pack_size,
            config,
            as_of,
            remaining_batch_qty,
            remaining_source_surplus,
        )
    return recommendations
