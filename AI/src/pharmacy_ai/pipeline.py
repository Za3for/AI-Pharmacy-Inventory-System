"""N6 integration boundary for deterministic, read-only inventory decisions."""
from __future__ import annotations

from datetime import date

from pharmacy_ai.agents.decision import DecisionResult, decide_inventory_action
from pharmacy_ai.agents.validation import validate_decision, validate_decisions_batch
from pharmacy_ai.algorithms.demand_average import DemandAverageResult
from pharmacy_ai.algorithms.surplus_deficit import SurplusDeficitResult
from pharmacy_ai.algorithms.transfer_optimizer import optimize_transfers_for_medicine
from pharmacy_ai.config import PolicyConfig
from pharmacy_ai.contracts.pipeline import InventoryPipelineResult
from pharmacy_ai.contracts.schemas import partition_data_quality_flags
from pharmacy_ai.data_access.repository import InventoryReadRepository


def run_inventory_pipeline(
    demand: DemandAverageResult,
    target: SurplusDeficitResult,
    sources: list[SurplusDeficitResult],
    repo: InventoryReadRepository,
    config: PolicyConfig,
    as_of: date,
) -> InventoryPipelineResult:
    """Run Agent 2 and Agent 3 for one already-computed N2/N3 snapshot.

    The function only calls repository read methods through the existing agents.
    It does not reserve stock, create purchase orders, or mutate operational data.
    """
    decision = decide_inventory_action(
        demand=demand,
        target=target,
        sources=sources,
        repo=repo,
        config=config,
        as_of=as_of,
    )
    validation = validate_decision(
        decision=decision,
        target=target,
        source_results=sources,
        repo=repo,
        config=config,
        as_of=as_of,
    )
    return InventoryPipelineResult(
        snapshot_at=decision.snapshot_at,
        algorithm_version=decision.algorithm_version,
        demand=demand,
        target=target,
        sources=sources,
        decision=decision,
        validation=validation,
    )


def run_inventory_pipeline_batch(
    demand_results: list[DemandAverageResult],
    n3_results: list[SurplusDeficitResult],
    repo: InventoryReadRepository,
    config: PolicyConfig,
    as_of: date,
) -> list[InventoryPipelineResult]:
    """Run N4/Agent 2/Agent 3 across all (branch, medicine) pairs with shared capacity and batch validation."""
    n3_by_key = {(r.branch_id, r.medicine_id): r for r in n3_results}
    n2_by_med_branch: dict[str, dict[str, DemandAverageResult]] = {}
    n3_by_med: dict[str, list[SurplusDeficitResult]] = {}
    for d in demand_results:
        n2_by_med_branch.setdefault(d.medicine_id, {})[d.branch_id] = d
    for r in n3_results:
        n3_by_med.setdefault(r.medicine_id, []).append(r)

    precomputed_by_key = {}
    for med_id, med_n3_list in sorted(n3_by_med.items()):
        eligible_targets = []
        for t in med_n3_list:
            if not (t.is_valid_for_recommendation and t.deficit is not None and t.deficit > 0):
                continue
            d_obj = n2_by_med_branch.get(med_id, {}).get(t.branch_id)
            combined_flags = (d_obj.data_quality_flags if d_obj else []) + t.data_quality_flags
            blocking_flags, _ = partition_data_quality_flags(combined_flags)
            if not blocking_flags:
                eligible_targets.append(t)
        if eligible_targets:
            med_recs = optimize_transfers_for_medicine(
                eligible_targets,
                med_n3_list,
                repo,
                config,
                as_of,
                demand_by_branch=n2_by_med_branch.get(med_id),
            )
            for branch_id, rec in med_recs.items():
                precomputed_by_key[(branch_id, med_id)] = rec

    ordered_demands = sorted(demand_results, key=lambda r: (r.branch_id, r.medicine_id))
    decisions: list[DecisionResult] = []
    sources_by_key: dict[tuple[str, str], list[SurplusDeficitResult]] = {}
    for demand in ordered_demands:
        key = (demand.branch_id, demand.medicine_id)
        target = n3_by_key[key]
        sources = [s for s in n3_by_med[demand.medicine_id] if s.branch_id != demand.branch_id]
        sources_by_key[key] = sources
        decisions.append(
            decide_inventory_action(
                demand=demand,
                target=target,
                sources=sources,
                repo=repo,
                config=config,
                as_of=as_of,
                precomputed_transfer=precomputed_by_key.get(key),
            )
        )

    validations = validate_decisions_batch(decisions, n3_by_key, repo, config, as_of)
    return [
        InventoryPipelineResult(
            snapshot_at=decision.snapshot_at,
            algorithm_version=decision.algorithm_version,
            demand=demand,
            target=n3_by_key[(demand.branch_id, demand.medicine_id)],
            sources=sources_by_key[(demand.branch_id, demand.medicine_id)],
            decision=decision,
            validation=validation,
        )
        for demand, decision, validation in zip(ordered_demands, decisions, validations, strict=True)
    ]
