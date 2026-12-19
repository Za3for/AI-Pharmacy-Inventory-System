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


def _optimize_transfers_greedy(
    ordered_targets: list[SurplusDeficitResult],
    source_results: list[SurplusDeficitResult],
    batches_by_branch: dict[str, list[InventoryBatch]],
    pack_size: int,
    config: PolicyConfig,
    as_of: date,
    remaining_batch_qty: dict[str, float],
    remaining_source_surplus: dict[str, float],
) -> dict[str, RecommendationContract]:
    """Sequential greedy allocation across ordered targets (fallback / legacy mode)."""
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


def _optimize_transfers_milp(
    ordered_targets: list[SurplusDeficitResult],
    source_results: list[SurplusDeficitResult],
    batches_by_branch: dict[str, list[InventoryBatch]],
    pack_size: int,
    config: PolicyConfig,
    as_of: date,
    remaining_batch_qty: dict[str, float],
    remaining_source_surplus: dict[str, float],
    demand_by_branch: dict[str, DemandAverageResult] | None,
) -> dict[str, RecommendationContract] | None:
    """Solve multi-branch transfer allocation globally via Mixed-Integer Linear Programming (HiGHS).

    Returns None if scipy is unavailable or the solver does not reach an optimal solution,
    allowing the caller to fall back cleanly to the deterministic greedy allocator.
    """
    try:
        import numpy as np
        from scipy.optimize import Bounds, LinearConstraint, milp
    except ImportError:
        return None

    allow_frac = fractional_allowed(config)
    min_qty = config.expiry_and_transfer.min_transfer_quantity.value
    max_sources = config.expiry_and_transfer.max_sources_per_transfer.value
    stockout_penalty = config.expiry_and_transfer.milp_stockout_penalty_per_unit.value
    lead_cost_per_day = config.expiry_and_transfer.milp_transfer_lead_time_cost_per_unit_day.value
    fefo_weight = config.expiry_and_transfer.milp_fefo_expiry_reward_weight.value
    fixed_dispatch_cost = config.expiry_and_transfer.milp_source_dispatch_fixed_cost.value

    valid_sources = sorted(
        (
            s
            for s in source_results
            if s.is_valid_source
            and s.surplus is not None
            and remaining_source_surplus.get(s.branch_id, 0.0) > 0
        ),
        key=lambda s: s.branch_id,
    )

    # Pre-filter eligible batches per (target, source) and collect rejections
    requested_by_target: dict[str, float] = {}
    eligible_map: dict[tuple[str, str], list[InventoryBatch]] = {}
    rejected_by_target: dict[str, list[dict[str, Any]]] = {}
    candidate_sources_by_target: dict[str, list[str]] = {}
    all_eligible_batches: dict[str, InventoryBatch] = {}

    for target in ordered_targets:
        req = whole_deficit(max(0.0, target.deficit or 0.0), allow_frac)
        requested_by_target[target.branch_id] = req
        rejected_by_target[target.branch_id] = []
        candidate_sources_by_target[target.branch_id] = []
        for source in valid_sources:
            if source.branch_id == target.branch_id or source.medicine_id != target.medicine_id:
                continue
            rem_surplus = whole_transfer(remaining_source_surplus.get(source.branch_id, 0.0), allow_frac)
            if rem_surplus <= 0:
                continue
            eligible, batch_rejected = _eligible_batches(
                batches_by_branch.get(source.branch_id, []),
                source,
                target.branch_id,
                as_of,
                config,
                remaining_batch_qty,
            )
            rejected_by_target[target.branch_id].extend(
                {"branch_id": source.branch_id, "reason": reason} for reason in batch_rejected
            )
            avail_sum = sum(
                whole_transfer(remaining_batch_qty.get(b.batch_id, b.unreserved_quantity), allow_frac)
                for b in eligible
            )
            cap = whole_transfer(min(rem_surplus, avail_sum), allow_frac)
            if cap < min_qty or not eligible:
                rejected_by_target[target.branch_id].append(
                    {"branch_id": source.branch_id, "reason": "no eligible transferable batch capacity"}
                )
                continue
            eligible_map[(target.branch_id, source.branch_id)] = eligible
            candidate_sources_by_target[target.branch_id].append(source.branch_id)
            for b in eligible:
                all_eligible_batches[b.batch_id] = b

    # Build variable index layout:
    # 1) x_vars: (t_id, s_id, batch_id) -> col index
    # 2) y_vars: (t_id, s_id) binary indicator -> col index
    # 3) u_vars: t_id uncovered quantity -> col index
    x_keys: list[tuple[str, str, str]] = []
    y_keys: list[tuple[str, str]] = []
    u_keys: list[str] = [t.branch_id for t in ordered_targets]

    for target in ordered_targets:
        t_id = target.branch_id
        for s_id in candidate_sources_by_target[t_id]:
            y_keys.append((t_id, s_id))
            for b in eligible_map[(t_id, s_id)]:
                x_keys.append((t_id, s_id, b.batch_id))

    # If there are no eligible transfer edges at all, build pure PURCHASE recommendations directly.
    if not x_keys:
        return _optimize_transfers_greedy(
            ordered_targets,
            source_results,
            batches_by_branch,
            pack_size,
            config,
            as_of,
            remaining_batch_qty,
            remaining_source_surplus,
        )

    n_x = len(x_keys)
    n_y = len(y_keys)
    n_u = len(u_keys)
    n_vars = n_x + n_y + n_u

    x_idx = {k: i for i, k in enumerate(x_keys)}
    y_idx = {k: n_x + i for i, k in enumerate(y_keys)}
    u_idx = {k: n_x + n_y + i for i, k in enumerate(u_keys)}

    # FEFO expiry normalization across all eligible batches
    earliest_exp = min(b.expiry_date for b in all_eligible_batches.values())
    latest_exp = max(b.expiry_date for b in all_eligible_batches.values())
    expiry_span = max(1, (latest_exp - earliest_exp).days)

    c = np.zeros(n_vars, dtype=float)
    lb = np.zeros(n_vars, dtype=float)
    ub = np.zeros(n_vars, dtype=float)
    integrality = np.zeros(n_vars, dtype=int)

    # Objective & bounds for x[t, s, b]
    for i, (t_id, s_id, b_id) in enumerate(x_keys):
        b = all_eligible_batches[b_id]
        lead = config.get_lead_time_days(t_id, source_branch_id=s_id)
        fefo_norm = (b.expiry_date - earliest_exp).days / expiry_span
        # Tiny deterministic tie-breaker preserves stable FEFO/branch ordering
        c[i] = (lead * lead_cost_per_day) + (fefo_weight * fefo_norm) + (1e-5 * i)
        batch_cap = whole_transfer(remaining_batch_qty.get(b_id, b.unreserved_quantity), allow_frac)
        src_cap = whole_transfer(remaining_source_surplus.get(s_id, 0.0), allow_frac)
        ub[i] = max(0.0, min(batch_cap, src_cap, requested_by_target[t_id]))
        integrality[i] = 0 if allow_frac else 1

    # Objective & bounds for y[t, s] (binary)
    for (t_id, s_id), col in y_idx.items():
        c[col] = fixed_dispatch_cost
        ub[col] = 1.0
        integrality[col] = 1

    # Objective & bounds for u[t] (uncovered deficit)
    for target in ordered_targets:
        t_id = target.branch_id
        col = u_idx[t_id]
        cover, _, _ = _target_sort_key(target, demand_by_branch)
        urgency_mult = 1.0 + (0.1 / (1.0 + max(0.0, cover)))
        c[col] = stockout_penalty * urgency_mult
        ub[col] = requested_by_target[t_id]
        integrality[col] = 0 if allow_frac else 1

    # Linear constraints: lb_c <= A @ v <= ub_c
    rows: list[list[tuple[int, float]]] = []
    c_lb: list[float] = []
    c_ub: list[float] = []

    # 1) Demand balance: sum_{s,b} x[t,s,b] + u[t] == requested[t]
    for target in ordered_targets:
        t_id = target.branch_id
        row: list[tuple[int, float]] = [(u_idx[t_id], 1.0)]
        for s_id in candidate_sources_by_target[t_id]:
            for b in eligible_map[(t_id, s_id)]:
                row.append((x_idx[(t_id, s_id, b.batch_id)], 1.0))
        rows.append(row)
        req = requested_by_target[t_id]
        c_lb.append(req)
        c_ub.append(req)

    # 2) Global batch capacity across all targets: sum_t x[t,s,b] <= avail[b]
    batch_cols: dict[str, list[int]] = {}
    for (t_id, s_id, b_id), col in x_idx.items():
        batch_cols.setdefault(b_id, []).append(col)
    for b_id, cols in batch_cols.items():
        rows.append([(col, 1.0) for col in cols])
        c_lb.append(-np.inf)
        c_ub.append(whole_transfer(remaining_batch_qty.get(b_id, all_eligible_batches[b_id].unreserved_quantity), allow_frac))

    # 3) Global source surplus capacity across all targets: sum_{t,b} x[t,s,b] <= surplus[s]
    source_cols: dict[str, list[int]] = {}
    for (t_id, s_id, _b_id), col in x_idx.items():
        source_cols.setdefault(s_id, []).append(col)
    for s_id, cols in source_cols.items():
        rows.append([(col, 1.0) for col in cols])
        c_lb.append(-np.inf)
        c_ub.append(whole_transfer(remaining_source_surplus.get(s_id, 0.0), allow_frac))

    # 4) Linking x[t,s,*] with y[t,s]:
    #    sum_b x[t,s,b] - M * y[t,s] <= 0
    #    sum_b x[t,s,b] - min_qty * y[t,s] >= 0
    for t_id, s_id in y_keys:
        cols = [x_idx[(t_id, s_id, b.batch_id)] for b in eligible_map[(t_id, s_id)]]
        avail_sum = sum(
            whole_transfer(remaining_batch_qty.get(b.batch_id, b.unreserved_quantity), allow_frac)
            for b in eligible_map[(t_id, s_id)]
        )
        big_m = min(
            requested_by_target[t_id],
            whole_transfer(remaining_source_surplus.get(s_id, 0.0), allow_frac),
            avail_sum,
        )
        y_col = y_idx[(t_id, s_id)]
        rows.append([(col, 1.0) for col in cols] + [(y_col, -big_m)])
        c_lb.append(-np.inf)
        c_ub.append(0.0)
        if min_qty > 1:
            rows.append([(col, 1.0) for col in cols] + [(y_col, -float(min_qty))])
            c_lb.append(0.0)
            c_ub.append(np.inf)

    # 5) Max sources per target: sum_s y[t,s] <= max_sources
    if max_sources is not None:
        for target in ordered_targets:
            t_id = target.branch_id
            s_list = candidate_sources_by_target[t_id]
            if len(s_list) > max_sources:
                rows.append([(y_idx[(t_id, s_id)], 1.0) for s_id in s_list])
                c_lb.append(-np.inf)
                c_ub.append(float(max_sources))

    A = np.zeros((len(rows), n_vars), dtype=float)
    for r_i, entries in enumerate(rows):
        for col, val in entries:
            A[r_i, col] = val

    result = milp(
        c=c,
        integrality=integrality,
        bounds=Bounds(lb, ub),
        constraints=LinearConstraint(A, np.array(c_lb, dtype=float), np.array(c_ub, dtype=float)),
    )
    if not result.success or result.x is None:
        return None

    sol = result.x
    recommendations: dict[str, RecommendationContract] = {}

    for target in ordered_targets:
        t_id = target.branch_id
        req = requested_by_target[t_id]
        raw_allocs: list[tuple[date, Any, str, str, float]] = []
        used_sources: list[str] = []

        for s_id in candidate_sources_by_target[t_id]:
            for b in eligible_map[(t_id, s_id)]:
                val = float(sol[x_idx[(t_id, s_id, b.batch_id)]])
                qty = val if allow_frac else float(round(val))
                if qty <= 1e-6:
                    continue
                raw_allocs.append((b.expiry_date, b.received_at or b.expiry_date, b.batch_id, s_id, qty))
                if s_id not in used_sources:
                    used_sources.append(s_id)

        # Sort proposed_sources in strict FEFO order for clean, deterministic presentation
        raw_allocs.sort(key=lambda item: (item[0], item[1], item[2]))
        allocations = [
            ProposedSource(branch_id=s_id, batch_id=b_id, quantity=qty)
            for _, _, b_id, s_id, qty in raw_allocs
        ]

        # Mutate shared ledgers consistently for any downstream inspection
        for item in allocations:
            remaining_batch_qty[item.batch_id] = max(
                0.0, remaining_batch_qty.get(item.batch_id, 0.0) - item.quantity
            )
            remaining_source_surplus[item.branch_id] = max(
                0.0, remaining_source_surplus.get(item.branch_id, 0.0) - item.quantity
            )

        allocated = sum(item.quantity for item in allocations)
        uncovered = max(0.0, req - allocated)
        if allocated == 0:
            rec_type = RecommendationType.PURCHASE
        elif uncovered > 0:
            rec_type = RecommendationType.TRANSFER_AND_PURCHASE
        else:
            rec_type = RecommendationType.TRANSFER

        trace = CalculationTrace(
            inputs={
                "target_branch_id": t_id,
                "medicine_id": target.medicine_id,
                "as_of": as_of.isoformat(),
                "requested_quantity": req,
                "candidate_source_count": len(candidate_sources_by_target[t_id]),
                "selected_source_count": len(used_sources),
                "max_sources": max_sources,
                "pack_size": pack_size,
                "solver": "milp_highs",
                "milp_objective_value": round(float(result.fun), 6),
                "joint_target_count": len(ordered_targets),
            },
            steps=[
                "Filtered source branches to valid N3 surplus results with remaining capacity.",
                "Filtered batches by status, expiry, remaining unreserved quantity, and shelf life at expected arrival.",
                f"Solved global MILP (HiGHS) jointly across {len(ordered_targets)} target branch(es) and {len(valid_sources)} source branch(es) minimizing stockout penalty, lead time, FEFO expiry risk, and shipment fragmentation.",
                f"Allocated {allocated:.4f} units from {len(used_sources)} source branch(es).",
                f"Uncovered quantity = max(0, {req:.4f} - {allocated:.4f}) = {uncovered:.4f}.",
            ],
            assumptions=[
                f"Minimum remaining shelf life on arrival is {config.expiry_and_transfer.min_remaining_shelf_life_on_arrival_days.value} days ({config.expiry_and_transfer.min_remaining_shelf_life_on_arrival_days.status}).",
                "FEFO order is expiry date, received_at, batch_id.",
                "Global MILP enforces batch capacity, source surplus, max_sources_per_transfer, and demand balance simultaneously.",
                "Backend must revalidate inventory before reservation/dispatch.",
                "N4 does not write inventory or execute a transfer.",
            ],
            rejected_alternatives=rejected_by_target[t_id],
        )
        calc = CalculationSummary(
            average_daily_demand=target.average_daily_demand or 0.0,
            days_of_cover=(target.base_available_stock / target.average_daily_demand)
            if target.average_daily_demand
            else None,
            target_stock=target.target_stock,
        )
        recommendations[t_id] = RecommendationContract(
            recommendation_id=f"REC-{t_id}-{target.medicine_id}-{as_of.isoformat()}",
            branch_id=t_id,
            medicine_id=target.medicine_id,
            type=rec_type,
            requested_quantity=req,
            proposed_sources=allocations,
            uncovered_quantity=uncovered,
            calculation=calc,
            snapshot_at=target.snapshot_at,
            algorithm_version=target.algorithm_version,
            requires_manual_review=uncovered > 0,
            calculation_trace=trace,
            reason=f"Requested {req:.2f}; allocated {allocated:.2f}; uncovered {uncovered:.2f} (MILP optimal).",
        )

    return recommendations


def optimize_transfers_for_medicine(
    targets: list[SurplusDeficitResult],
    source_results: list[SurplusDeficitResult],
    repo: InventoryReadRepository,
    config: PolicyConfig,
    as_of: date,
    *,
    demand_by_branch: dict[str, DemandAverageResult] | None = None,
) -> dict[str, RecommendationContract]:
    """Allocate transfers across all targets for one medicine using MILP (default) or greedy fallback."""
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
    if not ordered_targets:
        return {}

    solver_mode = config.expiry_and_transfer.allocation_solver_mode.value
    if solver_mode == "milp":
        milp_recs = _optimize_transfers_milp(
            ordered_targets,
            source_results,
            batches_by_branch,
            pack_size,
            config,
            as_of,
            remaining_batch_qty,
            remaining_source_surplus,
            demand_by_branch,
        )
        if milp_recs is not None:
            return milp_recs

    return _optimize_transfers_greedy(
        ordered_targets,
        source_results,
        batches_by_branch,
        pack_size,
        config,
        as_of,
        remaining_batch_qty,
        remaining_source_surplus,
    )
