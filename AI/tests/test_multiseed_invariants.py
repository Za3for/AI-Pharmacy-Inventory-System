"""Run-level safety invariants of the batch pipeline over several synthetic seeds."""
from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from pathlib import Path

import pytest

from pharmacy_ai import run_inventory_pipeline_batch
from pharmacy_ai.algorithms import calculate_all_demand_metrics, calculate_all_surplus_deficit
from pharmacy_ai.config import load_policy_config
from pharmacy_ai.data_access import CsvDataRepository
from pharmacy_ai.synthetic import generate_synthetic_dataset

AS_OF = date(2026, 12, 1)


@pytest.mark.parametrize("seed", [1, 7, 42, 99])
def test_no_overcommit_whole_units_and_rules(tmp_path: Path, seed: int) -> None:
    data_dir, _ = generate_synthetic_dataset(tmp_path / "d", tmp_path / "e", as_of=AS_OF, seed=seed)
    repo, cfg = CsvDataRepository(data_dir), load_policy_config()
    n2 = calculate_all_demand_metrics(repo, cfg, AS_OF)
    n3 = calculate_all_surplus_deficit(n2, repo, cfg, AS_OF)
    pipes = run_inventory_pipeline_batch(n2, n3, repo, cfg, AS_OF)
    n3k = {(r.branch_id, r.medicine_id): r for r in n3}
    batches = {b.batch_id: b for b in repo.get_batches()}
    statuses = set(cfg.batch_status_rules.transferable_statuses.value)
    min_life = cfg.expiry_and_transfer.min_remaining_shelf_life_on_arrival_days.value
    by_batch: dict[str, float] = defaultdict(float)
    by_source: dict[tuple[str, str], float] = defaultdict(float)
    for p in pipes:
        rec = p.decision.recommendation
        if rec is None:
            continue
        assert rec.requested_quantity == round(rec.requested_quantity)
        assert rec.uncovered_quantity >= 0
        assert sum(s.quantity for s in rec.proposed_sources) <= rec.requested_quantity + 1e-9
        for s in rec.proposed_sources:
            assert s.quantity == round(s.quantity)
            b = batches[s.batch_id]
            assert b.status in statuses and b.expiry_date > AS_OF
            lead = cfg.get_lead_time_days(rec.branch_id, s.branch_id)
            assert (b.expiry_date - (AS_OF + timedelta(days=lead))).days >= min_life
            by_batch[s.batch_id] += s.quantity
            by_source[(s.branch_id, rec.medicine_id)] += s.quantity
    for bid, q in by_batch.items():
        assert q <= batches[bid].unreserved_quantity + 1e-9
    for key, q in by_source.items():
        r = n3k[key]
        assert q <= (r.surplus or 0.0) + 1e-9
        assert r.base_available_stock - q >= (r.retention_stock or 0.0) - 1e-9
